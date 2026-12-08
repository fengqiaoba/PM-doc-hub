import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, inArray, isNull, like, or, sql } from 'drizzle-orm';
import {
  adminCreateUserSchema,
  adminResetPasswordSchema,
  adminUpdateUserSchema,
  collectDescendantIds,
  computeSiblingReorder,
  createCategorySchema,
  createDepartmentSchema,
  createInvitationSchema,
  reorderSiblingSchema,
  updateCategorySchema,
  updateDepartmentSchema,
  updateInvitationSchema,
  wouldCreateCycle,
  type ActivityType,
  type ProjectVisibility,
  type UserRole,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import { readBackupStatus, runOnlineSqliteBackup } from '../db/backup.js';
import type { AppDatabase } from '../db/index.js';
import {
  activityEvents,
  categories,
  departments,
  documents,
  invitations,
  loginLogs,
  projectVisits,
  projects,
  syncTokens,
  userDepartmentScopes,
  users,
} from '../db/schema.js';
import { generateInviteCode } from '../security/crypto.js';
import {
  getManageableDepartmentIds,
  loadUserSummary,
  requireAuth,
  requireRoles,
} from '../security/guards.js';
import { hashPassword } from '../security/password.js';
import { getStorageOverview } from '../storage/disk.js';

function formatDateYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function registerAdminRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  sqlite: Database.Database,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/admin`;

  // ==================== Categories ====================
  app.get(`${prefix}/categories`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const allCats = db.select().from(categories).all();
    const counts = db
      .select({ categoryId: projects.categoryId, count: sql<number>`COUNT(*)` })
      .from(projects)
      .groupBy(projects.categoryId)
      .all();
    const map = new Map<string, number>();
    for (const c of counts) {
      if (c.categoryId) map.set(c.categoryId, Number(c.count));
    }

    return {
      items: allCats
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
        .map((c) => ({ ...c, selfCount: map.get(c.id) ?? 0 })),
    };
  });

  app.post(`${prefix}/categories`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const parsed = createCategorySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const parentId = parsed.data.parentId || null;
    if (parentId) {
      const parent = db.select().from(categories).where(eq(categories.id, parentId)).get();
      if (!parent) return reply.code(404).send({ error: '父分类不存在' });
    }

    const siblings = db
      .select()
      .from(categories)
      .where(parentId ? eq(categories.parentId, parentId) : isNull(categories.parentId))
      .all();
    const maxSort = siblings.reduce((m, s) => Math.max(m, s.sortOrder), -1);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.insert(categories)
      .values({
        id,
        name: parsed.data.name,
        parentId,
        sortOrder: maxSort + 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return reply.code(201).send({
      item: { id, name: parsed.data.name, parentId, sortOrder: maxSort + 1, createdAt: now, updatedAt: now },
    });
  });

  app.patch(`${prefix}/categories/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = updateCategorySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const all = db.select().from(categories).all();
    const existing = all.find((c) => c.id === id);
    if (!existing) return reply.code(404).send({ error: '分类不存在' });

    const nextParentId =
      parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parentId;
    if (wouldCreateCycle(all, id, nextParentId)) {
      return reply.code(400).send({ error: '不能将分类移动到自身或子分类下' });
    }

    db.update(categories)
      .set({
        name: parsed.data.name ?? existing.name,
        parentId: nextParentId,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(categories.id, id))
      .run();

    return { item: db.select().from(categories).where(eq(categories.id, id)).get()! };
  });

  app.post(`${prefix}/categories/:id/reorder`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = reorderSiblingSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: '方向参数无效' });

    const existing = db.select().from(categories).where(eq(categories.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '分类不存在' });

    const siblings = db
      .select()
      .from(categories)
      .where(existing.parentId ? eq(categories.parentId, existing.parentId) : isNull(categories.parentId))
      .all();

    const updates = computeSiblingReorder(siblings, id, parsed.data.direction);
    if (updates) {
      const now = new Date().toISOString();
      for (const u of updates) {
        db.update(categories)
          .set({ sortOrder: u.sortOrder, updatedAt: now })
          .where(eq(categories.id, u.id))
          .run();
      }
    }
    return { ok: true };
  });

  app.delete(`${prefix}/categories/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(categories).where(eq(categories.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '分类不存在' });

    const now = new Date().toISOString();
    db.update(categories)
      .set({ parentId: existing.parentId, updatedAt: now })
      .where(eq(categories.parentId, id))
      .run();
    db.update(projects)
      .set({ categoryId: null, updatedAt: now })
      .where(eq(projects.categoryId, id))
      .run();
    db.delete(categories).where(eq(categories.id, id)).run();

    return { ok: true };
  });

  // ==================== Departments ====================
  app.get(`${prefix}/departments`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const allDepts = db.select().from(departments).all();
    const manageable = getManageableDepartmentIds(db, ctx.user);

    const userCounts = db
      .select({ departmentId: users.departmentId, count: sql<number>`COUNT(*)` })
      .from(users)
      .where(isNull(users.deletedAt))
      .groupBy(users.departmentId)
      .all();
    const projectCounts = db
      .select({ departmentId: projects.departmentId, count: sql<number>`COUNT(*)` })
      .from(projects)
      .groupBy(projects.departmentId)
      .all();

    const uMap = new Map<string, number>();
    const pMap = new Map<string, number>();
    let totalUsers = 0;
    let unassignedUsers = 0;
    for (const r of userCounts) {
      const count = Number(r.count);
      if (r.departmentId) {
        if (manageable === 'all' || manageable.has(r.departmentId)) {
          uMap.set(r.departmentId, count);
          totalUsers += count;
        }
      } else if (manageable === 'all') {
        unassignedUsers += count;
        totalUsers += count;
      }
    }

    let totalProjects = 0;
    let unassignedProjects = 0;
    for (const r of projectCounts) {
      const count = Number(r.count);
      if (r.departmentId) {
        if (manageable === 'all' || manageable.has(r.departmentId)) {
          pMap.set(r.departmentId, count);
          totalProjects += count;
        }
      } else if (manageable === 'all') {
        unassignedProjects += count;
        totalProjects += count;
      }
    }

    const visibleDepts =
      manageable === 'all' ? allDepts : allDepts.filter((d) => manageable.has(d.id));

    return {
      items: visibleDepts
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
        .map((d) => ({
          ...d,
          userCount: uMap.get(d.id) ?? 0,
          projectCount: pMap.get(d.id) ?? 0,
        })),
      totalUsers,
      unassignedUsers,
      totalProjects,
      unassignedProjects,
    };
  });

  app.post(`${prefix}/departments`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const parsed = createDepartmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const parentId = parsed.data.parentId || null;
    if (parentId) {
      const parent = db.select().from(departments).where(eq(departments.id, parentId)).get();
      if (!parent) return reply.code(404).send({ error: '上级部门不存在' });
    }

    const siblings = db
      .select()
      .from(departments)
      .where(parentId ? eq(departments.parentId, parentId) : isNull(departments.parentId))
      .all();
    const maxSort = siblings.reduce((m, s) => Math.max(m, s.sortOrder), -1);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.insert(departments)
      .values({
        id,
        name: parsed.data.name,
        parentId,
        sortOrder: maxSort + 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return reply.code(201).send({
      item: { id, name: parsed.data.name, parentId, sortOrder: maxSort + 1, createdAt: now, updatedAt: now },
    });
  });

  app.patch(`${prefix}/departments/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = updateDepartmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const all = db.select().from(departments).all();
    const existing = all.find((d) => d.id === id);
    if (!existing) return reply.code(404).send({ error: '部门不存在' });

    const nextParentId =
      parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parentId;
    if (wouldCreateCycle(all, id, nextParentId)) {
      return reply.code(400).send({ error: '不能将部门移动到自身或子部门下' });
    }

    db.update(departments)
      .set({
        name: parsed.data.name ?? existing.name,
        parentId: nextParentId,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(departments.id, id))
      .run();

    return { item: db.select().from(departments).where(eq(departments.id, id)).get()! };
  });

  app.post(`${prefix}/departments/:id/reorder`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = reorderSiblingSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: '排序方向无效' });

    const existing = db.select().from(departments).where(eq(departments.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '部门不存在' });

    const siblings = db
      .select()
      .from(departments)
      .where(existing.parentId ? eq(departments.parentId, existing.parentId) : isNull(departments.parentId))
      .all();

    const updates = computeSiblingReorder(siblings, id, parsed.data.direction);
    if (updates) {
      const now = new Date().toISOString();
      for (const u of updates) {
        db.update(departments)
          .set({ sortOrder: u.sortOrder, updatedAt: now })
          .where(eq(departments.id, u.id))
          .run();
      }
    }
    return { ok: true };
  });

  app.delete(`${prefix}/departments/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(departments).where(eq(departments.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '部门不存在' });

    const now = new Date().toISOString();
    db.update(departments)
      .set({ parentId: existing.parentId, updatedAt: now })
      .where(eq(departments.parentId, id))
      .run();
    db.update(users)
      .set({ departmentId: null, updatedAt: now })
      .where(eq(users.departmentId, id))
      .run();
    db.update(projects)
      .set({ departmentId: null, updatedAt: now })
      .where(eq(projects.departmentId, id))
      .run();
    db.update(documents)
      .set({ departmentId: null, updatedAt: now })
      .where(eq(documents.departmentId, id))
      .run();
    db.delete(departments).where(eq(departments.id, id)).run();

    return { ok: true };
  });

  // ==================== Users ====================
  app.get(`${prefix}/users`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const q = request.query as { departmentId?: string; search?: string };
    const manageable = getManageableDepartmentIds(db, ctx.user);
    const conditions = [isNull(users.deletedAt)];

    if (q.departmentId === 'unassigned') {
      if (manageable !== 'all') {
        return { items: [] };
      }
      conditions.push(isNull(users.departmentId));
    } else if (q.departmentId && q.departmentId !== 'all') {
      const allDepts = db
        .select({ id: departments.id, parentId: departments.parentId })
        .from(departments)
        .all();
      const branch = collectDescendantIds(allDepts, q.departmentId, true);
      const allowedBranch =
        manageable === 'all' ? branch : branch.filter((id) => manageable.has(id));
      if (allowedBranch.length === 0) {
        return { items: [] };
      }
      conditions.push(inArray(users.departmentId, allowedBranch));
    } else if (manageable !== 'all') {
      const scopeIds = [...manageable];
      if (scopeIds.length === 0) {
        return { items: [] };
      }
      conditions.push(inArray(users.departmentId, scopeIds));
    }

    if (q.search?.trim()) {
      const pat = `%${q.search.trim()}%`;
      conditions.push(or(like(users.username, pat), like(users.displayName, pat))!);
    }

    const rows = db
      .select({ id: users.id })
      .from(users)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(users.createdAt))
      .all();

    const items = rows.map((r) => loadUserSummary(db, r.id)!).filter(Boolean);
    return { items };
  });

  app.post(`${prefix}/users`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const parsed = adminCreateUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const existing = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, parsed.data.username))
      .get();
    if (existing) {
      return reply.code(409).send({ error: '该账号名已存在' });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(parsed.data.password);

    db.insert(users)
      .values({
        id,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        email: parsed.data.email || null,
        passwordHash,
        role: parsed.data.role,
        status: 'active',
        departmentId: parsed.data.departmentId || null,
        quotaBytes: parsed.data.quotaMb * 1024 * 1024,
        mustChangePassword: parsed.data.mustChangePassword,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    if (parsed.data.role === 'dept_admin' && parsed.data.managedDepartmentIds.length > 0) {
      for (const deptId of new Set(parsed.data.managedDepartmentIds)) {
        db.insert(userDepartmentScopes)
          .values({ userId: id, departmentId: deptId, createdAt: now })
          .onConflictDoNothing()
          .run();
      }
    }

    return reply.code(201).send({ item: loadUserSummary(db, id)! });
  });

  app.patch(`${prefix}/users/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = adminUpdateUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const existing = db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .get();
    if (!existing) return reply.code(404).send({ error: '用户不存在' });

    if (id === ctx.user.id && parsed.data.status === 'disabled') {
      return reply.code(400).send({ error: '不能停用当前登录的管理员账号' });
    }

    const now = new Date().toISOString();
    const nextRole = parsed.data.role ?? (existing.role as UserRole);

    db.update(users)
      .set({
        displayName: parsed.data.displayName ?? existing.displayName,
        email: parsed.data.email !== undefined ? parsed.data.email || null : existing.email,
        role: nextRole,
        status: parsed.data.status ?? existing.status,
        departmentId:
          parsed.data.departmentId !== undefined ? parsed.data.departmentId : existing.departmentId,
        quotaBytes:
          parsed.data.quotaMb !== undefined ? parsed.data.quotaMb * 1024 * 1024 : existing.quotaBytes,
        updatedAt: now,
      })
      .where(eq(users.id, id))
      .run();

    if (parsed.data.managedDepartmentIds !== undefined || nextRole !== 'dept_admin') {
      db.delete(userDepartmentScopes).where(eq(userDepartmentScopes.userId, id)).run();
      if (nextRole === 'dept_admin' && parsed.data.managedDepartmentIds) {
        for (const deptId of new Set(parsed.data.managedDepartmentIds)) {
          db.insert(userDepartmentScopes)
            .values({ userId: id, departmentId: deptId, createdAt: now })
            .onConflictDoNothing()
            .run();
        }
      }
    }

    return { item: loadUserSummary(db, id)! };
  });

  app.post(`${prefix}/users/:id/reset-password`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = adminResetPasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const existing = db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .get();
    if (!existing) return reply.code(404).send({ error: '用户不存在' });

    const passwordHash = await hashPassword(parsed.data.newPassword);
    db.update(users)
      .set({
        passwordHash,
        mustChangePassword: parsed.data.mustChangePassword,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, id))
      .run();

    return { ok: true };
  });

  app.delete(`${prefix}/users/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    const { id } = request.params as { id: string };
    if (id === ctx.user.id) {
      return reply.code(400).send({ error: '不能删除当前登录的管理员账号' });
    }

    const existing = db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .get();
    if (!existing) return reply.code(404).send({ error: '用户不存在' });

    const now = new Date().toISOString();
    const archivedUsername = `${existing.username}__deleted_${id.slice(0, 8)}`;

    db.update(users)
      .set({
        username: archivedUsername,
        status: 'disabled',
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, id))
      .run();

    db.update(syncTokens)
      .set({ revokedAt: now })
      .where(and(eq(syncTokens.userId, id), isNull(syncTokens.revokedAt)))
      .run();

    db.delete(userDepartmentScopes).where(eq(userDepartmentScopes.userId, id)).run();

    return { ok: true };
  });

  // ==================== Invitations ====================
  app.get(`${prefix}/invitations`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const rows = db
      .select({
        id: invitations.id,
        code: invitations.code,
        departmentId: invitations.departmentId,
        departmentName: departments.name,
        role: invitations.role,
        maxUses: invitations.maxUses,
        usedCount: invitations.usedCount,
        expiresAt: invitations.expiresAt,
        note: invitations.note,
        isActive: invitations.isActive,
        createdBy: invitations.createdBy,
        createdByName: users.displayName,
        createdAt: invitations.createdAt,
      })
      .from(invitations)
      .leftJoin(departments, eq(invitations.departmentId, departments.id))
      .leftJoin(users, eq(invitations.createdBy, users.id))
      .orderBy(desc(invitations.createdAt))
      .all();

    return {
      items: rows.map((r) => ({
        ...r,
        departmentName: r.departmentName ?? null,
        createdByName: r.createdByName ?? '系统',
        role: r.role as UserRole,
        isActive: Boolean(r.isActive),
      })),
    };
  });

  app.post(`${prefix}/invitations`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const parsed = createInvitationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    // dept_admin can only invite members
    const targetRole: UserRole =
      ctx.user.role === 'super_admin' ? parsed.data.role : 'member';
    const code = parsed.data.code || generateInviteCode();

    const dup = db.select({ id: invitations.id }).from(invitations).where(eq(invitations.code, code)).get();
    if (dup) return reply.code(409).send({ error: '该邀请码已存在' });

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.insert(invitations)
      .values({
        id,
        code,
        departmentId: parsed.data.departmentId || null,
        role: targetRole,
        maxUses: parsed.data.maxUses,
        usedCount: 0,
        expiresAt: parsed.data.expiresAt || null,
        note: parsed.data.note,
        isActive: true,
        createdBy: ctx.user.id,
        createdAt: now,
      })
      .run();

    const deptName = parsed.data.departmentId
      ? db
          .select({ name: departments.name })
          .from(departments)
          .where(eq(departments.id, parsed.data.departmentId))
          .get()?.name ?? null
      : null;

    return reply.code(201).send({
      item: {
        id,
        code,
        departmentId: parsed.data.departmentId || null,
        departmentName: deptName,
        role: targetRole,
        maxUses: parsed.data.maxUses,
        usedCount: 0,
        expiresAt: parsed.data.expiresAt || null,
        note: parsed.data.note,
        isActive: true,
        createdBy: ctx.user.id,
        createdByName: ctx.user.displayName,
        createdAt: now,
      },
    });
  });

  app.patch(`${prefix}/invitations/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const { id } = request.params as { id: string };
    const parsed = updateInvitationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const existing = db.select().from(invitations).where(eq(invitations.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '邀请码不存在' });

    db.update(invitations)
      .set({
        isActive: parsed.data.isActive ?? existing.isActive,
        maxUses: parsed.data.maxUses ?? existing.maxUses,
        expiresAt: parsed.data.expiresAt !== undefined ? parsed.data.expiresAt : existing.expiresAt,
        note: parsed.data.note ?? existing.note,
      })
      .where(eq(invitations.id, id))
      .run();

    return { ok: true };
  });

  app.delete(`${prefix}/invitations/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const { id } = request.params as { id: string };
    db.delete(invitations).where(eq(invitations.id, id)).run();
    return { ok: true };
  });

  // ==================== Analytics & Ops ====================
  app.get(`${prefix}/analytics/overview`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const projectStats = db
      .select({
        total: sql<number>`COUNT(*)`,
        publicCount: sql<number>`SUM(CASE WHEN ${projects.visibility} = 'public' THEN 1 ELSE 0 END)`,
        totalPv: sql<number>`COALESCE(SUM(${projects.pv}), 0)`,
        totalUv: sql<number>`COALESCE(SUM(${projects.uv}), 0)`,
      })
      .from(projects)
      .get();

    const userStats = db
      .select({
        total: sql<number>`COUNT(*)`,
        activeCount: sql<number>`SUM(CASE WHEN ${users.status} = 'active' THEN 1 ELSE 0 END)`,
      })
      .from(users)
      .where(isNull(users.deletedAt))
      .get();

    const d30 = new Date(Date.now() - 30 * 86400_000);
    const d30Str = formatDateYmd(d30);

    const activity30 = db
      .select({
        uploads: sql<number>`SUM(CASE WHEN ${activityEvents.type} = 'project_create' THEN 1 ELSE 0 END)`,
        updates: sql<number>`SUM(CASE WHEN ${activityEvents.type} IN ('project_update', 'project_restore') THEN 1 ELSE 0 END)`,
      })
      .from(activityEvents)
      .where(gte(activityEvents.eventDate, d30Str))
      .get();

    // 14-day trend
    const dates14: string[] = [];
    for (let i = 13; i >= 0; i -= 1) {
      dates14.push(formatDateYmd(new Date(Date.now() - i * 86400_000)));
    }
    const start14 = dates14[0]!;

    const visitTrendRows = db
      .select({
        date: projectVisits.visitDate,
        pv: sql<number>`COUNT(*)`,
        uv: sql<number>`COUNT(DISTINCT ${projectVisits.visitorKey})`,
      })
      .from(projectVisits)
      .where(gte(projectVisits.visitDate, start14))
      .groupBy(projectVisits.visitDate)
      .all();

    const actTrendRows = db
      .select({
        date: activityEvents.eventDate,
        uploads: sql<number>`SUM(CASE WHEN ${activityEvents.type} = 'project_create' THEN 1 ELSE 0 END)`,
        updates: sql<number>`SUM(CASE WHEN ${activityEvents.type} IN ('project_update', 'project_restore') THEN 1 ELSE 0 END)`,
      })
      .from(activityEvents)
      .where(gte(activityEvents.eventDate, start14))
      .groupBy(activityEvents.eventDate)
      .all();

    const visitMap = new Map(visitTrendRows.map((r) => [r.date, r]));
    const actMap = new Map(actTrendRows.map((r) => [r.date, r]));

    const trend14Days = dates14.map((date) => ({
      date,
      pv: Number(visitMap.get(date)?.pv ?? 0),
      uv: Number(visitMap.get(date)?.uv ?? 0),
      uploads: Number(actMap.get(date)?.uploads ?? 0),
      updates: Number(actMap.get(date)?.updates ?? 0),
    }));

    const topProjects = db
      .select({
        id: projects.id,
        name: projects.name,
        ownerName: users.displayName,
        visibility: projects.visibility,
        pv: projects.pv,
        uv: projects.uv,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .leftJoin(users, eq(projects.ownerId, users.id))
      .orderBy(desc(projects.pv), desc(projects.updatedAt))
      .limit(10)
      .all()
      .map((p) => ({
        ...p,
        ownerName: p.ownerName ?? '未知用户',
        visibility: p.visibility as ProjectVisibility,
      }));

    const recentActivities = db
      .select({
        id: activityEvents.id,
        type: activityEvents.type,
        projectName: activityEvents.projectName,
        actorName: activityEvents.actorName,
        createdAt: activityEvents.createdAt,
      })
      .from(activityEvents)
      .orderBy(desc(activityEvents.createdAt))
      .limit(12)
      .all()
      .map((a) => ({ ...a, type: a.type as ActivityType }));

    const storage = getStorageOverview(config.dataDir, config.diskBudgetBytes, config.diskReserveBytes);
    const backup = readBackupStatus(config.dataDir, config.backupRetentionCount);

    return {
      summary: {
        projectCount: Number(projectStats?.total ?? 0),
        publicProjectCount: Number(projectStats?.publicCount ?? 0),
        userCount: Number(userStats?.total ?? 0),
        activeUserCount: Number(userStats?.activeCount ?? 0),
        totalPv: Number(projectStats?.totalPv ?? 0),
        totalUv: Number(projectStats?.totalUv ?? 0),
        uploadsLast30Days: Number(activity30?.uploads ?? 0),
        updatesLast30Days: Number(activity30?.updates ?? 0),
      },
      trend14Days,
      topProjects,
      storage,
      backup,
      recentActivities,
    };
  });

  app.post(`${prefix}/analytics/backup`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin'])) return;

    try {
      const backup = runOnlineSqliteBackup(sqlite, config.dataDir, config.backupRetentionCount);
      return { ok: true, backup };
    } catch (err) {
      const message = err instanceof Error ? err.message : '备份失败';
      return reply.code(500).send({ error: message });
    }
  });

  app.get(`${prefix}/analytics/login-logs`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx || !requireRoles(ctx, reply, ['super_admin', 'dept_admin'])) return;

    const q = request.query as { page?: string; pageSize?: string; username?: string; status?: string };
    const page = Math.max(1, Number(q.page || 1) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(q.pageSize || 15) || 15));

    const conditions = [];
    if (q.username?.trim()) {
      conditions.push(like(loginLogs.username, `%${q.username.trim()}%`));
    }
    if (q.status === 'success') {
      conditions.push(eq(loginLogs.success, true));
    } else if (q.status === 'failed') {
      conditions.push(eq(loginLogs.success, false));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const countRow = db
      .select({ count: sql<number>`COUNT(*)` })
      .from(loginLogs)
      .where(whereClause)
      .get();
    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);

    const items = db
      .select()
      .from(loginLogs)
      .where(whereClause)
      .orderBy(desc(loginLogs.createdAt))
      .limit(pageSize)
      .offset((safePage - 1) * pageSize)
      .all()
      .map((l) => ({ ...l, success: Boolean(l.success) }));

    return { items, total, page: safePage, pageSize, totalPages };
  });
}
