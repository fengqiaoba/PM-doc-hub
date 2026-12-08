import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  computeSiblingReorder,
  createGroupSchema,
  reorderSiblingSchema,
  updateGroupSchema,
  wouldCreateCycle,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { documentGroups, documents } from '../db/schema.js';
import { requireAuth } from '../security/guards.js';

export function registerDocumentGroupRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/document-groups`;

  app.get(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const rows = db
      .select()
      .from(documentGroups)
      .where(eq(documentGroups.userId, ctx.user.id))
      .all();

    const countRows = db
      .select({
        groupId: documents.groupId,
        count: sql<number>`COUNT(*)`,
      })
      .from(documents)
      .where(eq(documents.ownerId, ctx.user.id))
      .groupBy(documents.groupId)
      .all();

    const countMap = new Map<string, number>();
    let ungroupedCount = 0;
    let totalCount = 0;
    for (const c of countRows) {
      const num = Number(c.count);
      totalCount += num;
      if (c.groupId) countMap.set(c.groupId, num);
      else ungroupedCount += num;
    }

    const items = rows
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'))
      .map((g) => ({
        id: g.id,
        userId: g.userId,
        name: g.name,
        parentId: g.parentId,
        color: g.color,
        sortOrder: g.sortOrder,
        documentCount: countMap.get(g.id) ?? 0,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      }));

    return { items, totalCount, ungroupedCount };
  });

  app.post(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const parsed = createGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const parentId = parsed.data.parentId || null;
    if (parentId) {
      const parent = db
        .select()
        .from(documentGroups)
        .where(and(eq(documentGroups.id, parentId), eq(documentGroups.userId, ctx.user.id)))
        .get();
      if (!parent) {
        return reply.code(404).send({ error: '父分组不存在' });
      }
    }

    const siblings = db
      .select()
      .from(documentGroups)
      .where(
        and(
          eq(documentGroups.userId, ctx.user.id),
          parentId ? eq(documentGroups.parentId, parentId) : isNull(documentGroups.parentId),
        ),
      )
      .all();

    const maxSort = siblings.reduce((m, s) => Math.max(m, s.sortOrder), -1);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.insert(documentGroups)
      .values({
        id,
        userId: ctx.user.id,
        name: parsed.data.name,
        parentId,
        color: parsed.data.color,
        sortOrder: maxSort + 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return reply.code(201).send({
      item: {
        id,
        userId: ctx.user.id,
        name: parsed.data.name,
        parentId,
        color: parsed.data.color,
        sortOrder: maxSort + 1,
        documentCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    });
  });

  app.patch(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = updateGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const allGroups = db
      .select()
      .from(documentGroups)
      .where(eq(documentGroups.userId, ctx.user.id))
      .all();

    const existing = allGroups.find((g) => g.id === id);
    if (!existing) {
      return reply.code(404).send({ error: '分组不存在' });
    }

    const nextParentId =
      parsed.data.parentId !== undefined ? parsed.data.parentId : existing.parentId;
    if (nextParentId && !allGroups.some((g) => g.id === nextParentId)) {
      return reply.code(404).send({ error: '目标父分组不存在' });
    }
    if (wouldCreateCycle(allGroups, id, nextParentId)) {
      return reply.code(400).send({ error: '不能将分组移动到自身或其子分组下' });
    }

    const now = new Date().toISOString();
    db.update(documentGroups)
      .set({
        name: parsed.data.name ?? existing.name,
        parentId: nextParentId,
        color: parsed.data.color ?? existing.color,
        updatedAt: now,
      })
      .where(eq(documentGroups.id, id))
      .run();

    const updated = db.select().from(documentGroups).where(eq(documentGroups.id, id)).get()!;
    return { item: { ...updated, documentCount: 0 } };
  });

  app.post(`${prefix}/:id/reorder`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const parsed = reorderSiblingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '排序方向无效' });
    }

    const existing = db
      .select()
      .from(documentGroups)
      .where(and(eq(documentGroups.id, id), eq(documentGroups.userId, ctx.user.id)))
      .get();
    if (!existing) {
      return reply.code(404).send({ error: '分组不存在' });
    }

    const siblings = db
      .select()
      .from(documentGroups)
      .where(
        and(
          eq(documentGroups.userId, ctx.user.id),
          existing.parentId
            ? eq(documentGroups.parentId, existing.parentId)
            : isNull(documentGroups.parentId),
        ),
      )
      .all();

    const updates = computeSiblingReorder(siblings, id, parsed.data.direction);
    if (!updates) {
      return { ok: true, moved: false };
    }

    const now = new Date().toISOString();
    for (const u of updates) {
      db.update(documentGroups)
        .set({ sortOrder: u.sortOrder, updatedAt: now })
        .where(eq(documentGroups.id, u.id))
        .run();
    }

    return { ok: true, moved: true };
  });

  app.delete(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db
      .select()
      .from(documentGroups)
      .where(and(eq(documentGroups.id, id), eq(documentGroups.userId, ctx.user.id)))
      .get();
    if (!existing) {
      return reply.code(404).send({ error: '分组不存在' });
    }

    const now = new Date().toISOString();
    db.update(documentGroups)
      .set({ parentId: existing.parentId, updatedAt: now })
      .where(and(eq(documentGroups.userId, ctx.user.id), eq(documentGroups.parentId, id)))
      .run();

    db.update(documents)
      .set({ groupId: null, updatedAt: now })
      .where(and(eq(documents.ownerId, ctx.user.id), eq(documents.groupId, id)))
      .run();

    db.delete(documentGroups).where(eq(documentGroups.id, id)).run();

    return { ok: true };
  });
}
