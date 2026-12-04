import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { createSyncTokenSchema, updateProfileSchema } from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { syncTokens, users } from '../db/schema.js';
import { generateSyncToken } from '../security/crypto.js';
import { loadUserSummary, requireAuth } from '../security/guards.js';

export function registerProfileRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/profile`;

  app.get(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;
    return { user: ctx.user };
  });

  app.patch(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const parsed = updateProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    db.update(users)
      .set({
        displayName: parsed.data.displayName,
        email: parsed.data.email || null,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, ctx.user.id))
      .run();

    return { user: loadUserSummary(db, ctx.user.id)! };
  });

  app.get(`${prefix}/sync-tokens`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const items = db
      .select({
        id: syncTokens.id,
        name: syncTokens.name,
        tokenPrefix: syncTokens.tokenPrefix,
        lastUsedAt: syncTokens.lastUsedAt,
        revokedAt: syncTokens.revokedAt,
        createdAt: syncTokens.createdAt,
      })
      .from(syncTokens)
      .where(eq(syncTokens.userId, ctx.user.id))
      .orderBy(desc(syncTokens.createdAt))
      .all();

    return { items };
  });

  app.post(`${prefix}/sync-tokens`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const parsed = createSyncTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const { rawToken, prefix: tokenPrefix, hash } = generateSyncToken();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.insert(syncTokens)
      .values({
        id,
        userId: ctx.user.id,
        name: parsed.data.name,
        tokenPrefix,
        tokenHash: hash,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
      })
      .run();

    return reply.code(201).send({
      token: rawToken,
      item: {
        id,
        name: parsed.data.name,
        tokenPrefix,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
      },
    });
  });

  app.delete(`${prefix}/sync-tokens/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db
      .select()
      .from(syncTokens)
      .where(and(eq(syncTokens.id, id), eq(syncTokens.userId, ctx.user.id)))
      .get();

    if (!existing) {
      return reply.code(404).send({ error: '同步令牌不存在' });
    }

    db.update(syncTokens)
      .set({ revokedAt: new Date().toISOString() })
      .where(eq(syncTokens.id, id))
      .run();

    return { ok: true };
  });
}
