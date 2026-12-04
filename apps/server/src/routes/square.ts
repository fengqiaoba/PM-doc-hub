import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { buildTree, collectDescendantIds, computeSubtreeCounts } from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  categories,
  departments,
  projects,
  prototypeGroups,
  users,
} from '../db/schema.js';
import { requireAuth } from '../security/guards.js';
import { mapProjectRow } from '../services/project-service.js';

export function registerSquareRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/square`;

  app.get(`${prefix}/categories`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const allCats = db.select().from(categories).all();
    const countRows = db
      .select({
        categoryId: projects.categoryId,
        count: sql<number>`COUNT(*)`,
      })
      .from(projects)
      .where(eq(projects.visibility, 'public'))
      .groupBy(projects.categoryId)
      .all();

    const selfCounts = new Map<string, number>();
    let totalPublic = 0;
    for (const row of countRows) {
      const c = Number(row.count);
      totalPublic += c;
      if (row.categoryId) selfCounts.set(row.categoryId, c);
    }

    const roots = buildTree(allCats);
    const aggregated = computeSubtreeCounts(roots, (node) => selfCounts.get(node.id) ?? 0);

    const items = allCats
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
      .map((c) => {
        const counts = aggregated.get(c.id) ?? { selfCount: 0, totalCount: 0 };
        return {
          ...c,
          selfCount: counts.selfCount,
          totalCount: counts.totalCount,
        };
      });

    return { items, totalPublic };
  });

  app.get(`${prefix}/projects`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const q = request.query as Record<string, string | undefined>;
    const categoryId = q.categoryId || '';
    const search = (q.search || '').trim();
    const sortBy = q.sortBy === 'pv' ? 'pv' : 'updatedAt';
    const page = Math.max(1, Number(q.page || 1) || 1);
    const pageSize = Math.min(60, Math.max(6, Number(q.pageSize || 12) || 12));

    const conditions = [eq(projects.visibility, 'public')];

    if (categoryId && categoryId !== 'all') {
      const allCats = db
        .select({ id: categories.id, parentId: categories.parentId })
        .from(categories)
        .all();
      const ids = collectDescendantIds(allCats, categoryId, true);
      if (ids.length > 0) {
        conditions.push(inArray(projects.categoryId, ids));
      } else {
        conditions.push(eq(projects.categoryId, categoryId));
      }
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

    const whereClause = and(...conditions);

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

    return {
      items: rows.map(mapProjectRow),
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  });
}
