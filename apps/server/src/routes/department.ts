import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { collectDescendantIds } from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  categories,
  departments,
  projects,
  prototypeGroups,
  users,
} from '../db/schema.js';
import { getManageableDepartmentIds, requireAuth } from '../security/guards.js';
import { mapProjectRow } from '../services/project-service.js';

export function registerDepartmentRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/department`;

  app.get(`${prefix}/tree`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const allDepts = db.select().from(departments).all();
    const projectCounts = db
      .select({
        departmentId: projects.departmentId,
        count: sql<number>`COUNT(*)`,
      })
      .from(projects)
      .groupBy(projects.departmentId)
      .all();

    const countMap = new Map<string, number>();
    for (const row of projectCounts) {
      if (row.departmentId) countMap.set(row.departmentId, Number(row.count));
    }

    const manageable = getManageableDepartmentIds(db, ctx.user);

    // Filter visible departments based on role
    let allowedIds: Set<string> | null = null;
    if (ctx.user.role === 'super_admin') {
      allowedIds = null; // all
    } else if (ctx.user.role === 'dept_admin') {
      allowedIds = manageable === 'all' ? null : manageable;
    } else if (ctx.user.departmentId) {
      allowedIds = new Set(collectDescendantIds(allDepts, ctx.user.departmentId, true));
    } else {
      allowedIds = new Set<string>();
    }

    const visible = allDepts
      .filter((d) => allowedIds === null || allowedIds.has(d.id))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
      .map((d) => ({
        ...d,
        projectCount: countMap.get(d.id) ?? 0,
        canManage: manageable === 'all' || manageable.has(d.id),
      }));

    return { items: visible };
  });

  app.get(`${prefix}/projects`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const q = request.query as Record<string, string | undefined>;
    const departmentId = q.departmentId || '';
    const search = (q.search || '').trim();
    const visibility = q.visibility || 'all';
    const sortBy = q.sortBy === 'pv' ? 'pv' : 'updatedAt';
    const page = Math.max(1, Number(q.page || 1) || 1);
    const pageSize = Math.min(60, Math.max(6, Number(q.pageSize || 12) || 12));

    const allDepts = db
      .select({ id: departments.id, parentId: departments.parentId })
      .from(departments)
      .all();

    let scopeIds: Set<string> | null = null;
    if (ctx.user.role === 'super_admin') {
      scopeIds = null;
    } else if (ctx.user.role === 'dept_admin') {
      const m = getManageableDepartmentIds(db, ctx.user);
      scopeIds = m === 'all' ? null : m;
    } else if (ctx.user.departmentId) {
      scopeIds = new Set(collectDescendantIds(allDepts, ctx.user.departmentId, true));
    } else {
      scopeIds = new Set<string>();
    }

    let targetDeptIds: string[] | null = null;
    if (departmentId && departmentId !== 'all') {
      const branch = collectDescendantIds(allDepts, departmentId, true);
      targetDeptIds =
        scopeIds === null ? branch : branch.filter((id) => scopeIds!.has(id));
    } else if (scopeIds !== null) {
      targetDeptIds = [...scopeIds];
    }

    if (targetDeptIds !== null && targetDeptIds.length === 0) {
      return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
    }

    const conditions = [];
    if (targetDeptIds !== null) {
      conditions.push(inArray(projects.departmentId, targetDeptIds));
    }
    if (visibility === 'public' || visibility === 'private') {
      conditions.push(eq(projects.visibility, visibility));
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          like(projects.name, pattern),
          like(projects.description, pattern),
          like(users.displayName, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRow = db
      .select({ count: sql<number>`COUNT(*)` })
      .from(projects)
      .leftJoin(users, eq(projects.ownerId, users.id))
      .where(whereClause)
      .get();

    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);

    const rows = db
      .select({
        id: projects.id,
        ownerId: projects.ownerId,
        ownerName: users.displayName,
        ownerUsername: users.username,
        departmentId: projects.departmentId,
        departmentName: departments.name,
        groupId: projects.groupId,
        groupName: prototypeGroups.name,
        categoryId: projects.categoryId,
        categoryName: categories.name,
        name: projects.name,
        description: projects.description,
        visibility: projects.visibility,
        entryFile: projects.entryFile,
        prototypeFileName: projects.prototypeFileName,
        prdFileName: projects.prdFileName,
        changelogFileName: projects.changelogFileName,
        prototypeVersion: projects.prototypeVersion,
        prdVersion: projects.prdVersion,
        changelogVersion: projects.changelogVersion,
        prdContent: projects.prdContent,
        changelogContent: projects.changelogContent,
        sizeBytes: projects.sizeBytes,
        currentRevisionNumber: projects.currentRevisionNumber,
        previewStatus: projects.previewStatus,
        previewUpdatedAt: projects.previewUpdatedAt,
        shareEnabled: projects.shareEnabled,
        shareCode: projects.shareCode,
        sharePasswordEnc: projects.sharePasswordEnc,
        shareExpiresAt: projects.shareExpiresAt,
        shareVersion: projects.shareVersion,
        syncKey: projects.syncKey,
        pv: projects.pv,
        uv: projects.uv,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .leftJoin(users, eq(projects.ownerId, users.id))
      .leftJoin(departments, eq(projects.departmentId, departments.id))
      .leftJoin(prototypeGroups, eq(projects.groupId, prototypeGroups.id))
      .leftJoin(categories, eq(projects.categoryId, categories.id))
      .where(whereClause)
      .orderBy(sortBy === 'pv' ? desc(projects.pv) : desc(projects.updatedAt))
      .limit(pageSize)
      .offset((safePage - 1) * pageSize)
      .all();

    const manageable = getManageableDepartmentIds(db, ctx.user);

    return {
      items: rows.map((r) => ({
        ...mapProjectRow(r),
        canManage:
          r.ownerId === ctx.user.id ||
          manageable === 'all' ||
          (r.departmentId !== null && manageable.has(r.departmentId)),
      })),
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  });
}
