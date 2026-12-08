import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  SYNC_TOKEN_PREFIX,
  collectDescendantIds,
  type UserRole,
  type UserSummary,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  departments,
  documents,
  projects,
  syncTokens,
  userDepartmentScopes,
  users,
} from '../db/schema.js';
import { sha256Hex } from './crypto.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from './jwt.js';

export interface AuthenticatedContext {
  user: UserSummary;
  authMethod: 'cookie' | 'sync_token';
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthenticatedContext;
  }
}

export function loadUserSummary(db: AppDatabase, userId: string): UserSummary | null {
  const row = db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      email: users.email,
      role: users.role,
      status: users.status,
      departmentId: users.departmentId,
      departmentName: departments.name,
      quotaBytes: users.quotaBytes,
      mustChangePassword: users.mustChangePassword,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .leftJoin(departments, eq(users.departmentId, departments.id))
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .get();

  if (!row) return null;

  const scopes = db
    .select({ departmentId: userDepartmentScopes.departmentId })
    .from(userDepartmentScopes)
    .where(eq(userDepartmentScopes.userId, userId))
    .all();

  const usageRow = db
    .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
    .from(projects)
    .where(eq(projects.ownerId, userId))
    .get();

  const docUsageRow = db
    .select({ total: sql<number>`COALESCE(SUM(${documents.sizeBytes}), 0)` })
    .from(documents)
    .where(eq(documents.ownerId, userId))
    .get();

  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    email: row.email,
    role: row.role as UserRole,
    status: row.status as 'active' | 'disabled',
    departmentId: row.departmentId,
    departmentName: row.departmentName ?? null,
    quotaBytes: row.quotaBytes,
    usedBytes: Number(usageRow?.total ?? 0) + Number(docUsageRow?.total ?? 0),
    mustChangePassword: Boolean(row.mustChangePassword),
    managedDepartmentIds: scopes.map((s) => s.departmentId),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastLoginAt: row.lastLoginAt,
  };
}

export async function resolveAuthFromRequest(
  request: FastifyRequest,
  db: AppDatabase,
  config: AppConfig,
): Promise<AuthenticatedContext | null> {
  if (request.auth) return request.auth;

  // 1. Check Bearer sync token
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const raw = authHeader.slice(7).trim();
    if (raw.startsWith(SYNC_TOKEN_PREFIX)) {
      const hash = sha256Hex(raw);
      const tokenRow = db
        .select()
        .from(syncTokens)
        .where(and(eq(syncTokens.tokenHash, hash), isNull(syncTokens.revokedAt)))
        .get();

      if (tokenRow) {
        const user = loadUserSummary(db, tokenRow.userId);
        if (user && user.status === 'active') {
          db.update(syncTokens)
            .set({ lastUsedAt: new Date().toISOString() })
            .where(eq(syncTokens.id, tokenRow.id))
            .run();
          const ctx: AuthenticatedContext = { user, authMethod: 'sync_token' };
          request.auth = ctx;
          return ctx;
        }
      }
    }
  }

  // 2. Check HttpOnly session cookie
  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const payload = await verifySessionToken(cookieToken, config.jwtSecret);
    if (payload) {
      const user = loadUserSummary(db, payload.sub);
      if (user && user.status === 'active') {
        const ctx: AuthenticatedContext = { user, authMethod: 'cookie' };
        request.auth = ctx;
        return ctx;
      }
    }
  }

  return null;
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
  db: AppDatabase,
  config: AppConfig,
  options?: { allowMustChangePassword?: boolean },
): Promise<AuthenticatedContext | null> {
  const ctx = await resolveAuthFromRequest(request, db, config);
  if (!ctx) {
    reply.code(401).send({ error: '未登录或会话已过期，请重新登录' });
    return null;
  }
  if (!options?.allowMustChangePassword && ctx.user.mustChangePassword && ctx.authMethod === 'cookie') {
    reply.code(403).send({ error: '首次登录或密码被重置，请先修改密码', code: 'MUST_CHANGE_PASSWORD' });
    return null;
  }
  return ctx;
}

export function requireRoles(
  ctx: AuthenticatedContext,
  reply: FastifyReply,
  roles: UserRole[],
): boolean {
  if (!roles.includes(ctx.user.role)) {
    reply.code(403).send({ error: '权限不足，无法执行此操作' });
    return false;
  }
  return true;
}

export function getManageableDepartmentIds(db: AppDatabase, user: UserSummary): Set<string> | 'all' {
  if (user.role === 'super_admin') return 'all';
  if (user.role !== 'dept_admin') return new Set<string>();

  const allDepts = db
    .select({ id: departments.id, parentId: departments.parentId })
    .from(departments)
    .all();

  const seeds = new Set<string>(user.managedDepartmentIds);
  if (user.departmentId) seeds.add(user.departmentId);

  const expanded = new Set<string>();
  for (const deptId of seeds) {
    for (const id of collectDescendantIds(allDepts, deptId, true)) {
      expanded.add(id);
    }
  }
  return expanded;
}

export function canManageProject(
  db: AppDatabase,
  user: UserSummary,
  project: { ownerId: string; departmentId: string | null },
): boolean {
  if (project.ownerId === user.id) return true;
  if (user.role === 'super_admin') return true;
  if (user.role === 'dept_admin' && project.departmentId) {
    const scope = getManageableDepartmentIds(db, user);
    return scope === 'all' || scope.has(project.departmentId);
  }
  return false;
}

export function canViewProject(
  db: AppDatabase,
  user: UserSummary | null,
  project: { ownerId: string; departmentId: string | null; visibility: string },
): boolean {
  if (project.visibility === 'public') return true;
  if (!user) return false;
  if (canManageProject(db, user, project)) return true;
  // Members in the same department tree can view department projects in /department
  if (user.departmentId && project.departmentId) {
    const allDepts = db
      .select({ id: departments.id, parentId: departments.parentId })
      .from(departments)
      .all();
    const myTree = new Set(collectDescendantIds(allDepts, user.departmentId, true));
    if (myTree.has(project.departmentId)) return true;
  }
  return false;
}

export function canManageDocument(
  db: AppDatabase,
  user: UserSummary,
  doc: { ownerId: string; departmentId: string | null },
): boolean {
  return canManageProject(db, user, doc);
}

export function canViewDocument(
  db: AppDatabase,
  user: UserSummary | null,
  doc: { ownerId: string; departmentId: string | null },
): boolean {
  if (!user) return false;
  if (canManageDocument(db, user, doc)) return true;
  if (user.departmentId && doc.departmentId) {
    const allDepts = db
      .select({ id: departments.id, parentId: departments.parentId })
      .from(departments)
      .all();
    const myTree = new Set(collectDescendantIds(allDepts, user.departmentId, true));
    if (myTree.has(doc.departmentId)) return true;
  }
  return false;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  config: AppConfig,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction && process.env.COOKIE_SECURE !== 'false',
    path: config.basePath || '/',
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    path: config.basePath || '/',
  });
}
