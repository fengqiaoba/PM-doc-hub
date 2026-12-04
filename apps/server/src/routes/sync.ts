import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  DEFAULT_FOLDER_COLOR,
  syncEnsureGroupsSchema,
  type ProjectVisibility,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { projects, prototypeGroups } from '../db/schema.js';
import type { PreviewCaptureQueue } from '../preview/queue.js';
import { requireAuth } from '../security/guards.js';
import {
  createProjectWithInitialRevision,
  parseProjectMultipart,
  resolveVirtualPrototypeFiles,
  updateProjectWithNewRevision,
} from '../services/project-service.js';

export function registerSyncRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
  previewQueue: PreviewCaptureQueue,
): void {
  const prefix = `${config.basePath}/api/sync`;

  // Ensure a chain of nested groups exists for the authenticated user
  app.post(`${prefix}/groups/ensure`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const parsed = syncEnsureGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '分组路径无效' });
    }

    let parentId: string | null = null;
    let lastGroup: typeof prototypeGroups.$inferSelect | null = null;
    const chain: Array<{ id: string; name: string; parentId: string | null }> = [];

    for (const seg of parsed.data.pathSegments) {
      const existing = db
        .select()
        .from(prototypeGroups)
        .where(
          and(
            eq(prototypeGroups.userId, ctx.user.id),
            eq(prototypeGroups.name, seg),
            parentId ? eq(prototypeGroups.parentId, parentId) : isNull(prototypeGroups.parentId),
          ),
        )
        .get();

      if (existing) {
        parentId = existing.id;
        lastGroup = existing;
        chain.push({ id: existing.id, name: existing.name, parentId: existing.parentId });
      } else {
        const siblings = db
          .select()
          .from(prototypeGroups)
          .where(
            and(
              eq(prototypeGroups.userId, ctx.user.id),
              parentId ? eq(prototypeGroups.parentId, parentId) : isNull(prototypeGroups.parentId),
            ),
          )
          .all();
        const maxSort = siblings.reduce((m, s) => Math.max(m, s.sortOrder), -1);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const color = parsed.data.color || DEFAULT_FOLDER_COLOR;

        db.insert(prototypeGroups)
          .values({
            id,
            userId: ctx.user.id,
            name: seg,
            parentId,
            color,
            sortOrder: maxSort + 1,
            createdAt: now,
            updatedAt: now,
          })
          .run();

        const created = db.select().from(prototypeGroups).where(eq(prototypeGroups.id, id)).get()!;
        parentId = id;
        lastGroup = created;
        chain.push({ id, name: seg, parentId: created.parentId });
      }
    }

    return {
      groupId: lastGroup?.id ?? null,
      group: lastGroup,
      chain,
    };
  });

  // Upsert a project by syncKey (or create if not bound yet)
  app.post(`${prefix}/projects/upsert`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    try {
      const upload = await parseProjectMultipart(request);
      const syncKey = (upload.fields.syncKey || '').trim();
      const name = (upload.fields.name || '').trim();
      if (!syncKey) {
        return reply.code(400).send({ error: '缺少 syncKey 参数' });
      }
      if (!name) {
        return reply.code(400).send({ error: '缺少项目名称 name' });
      }

      const virtualFiles = await resolveVirtualPrototypeFiles(upload);
      const existing = db
        .select()
        .from(projects)
        .where(and(eq(projects.ownerId, ctx.user.id), eq(projects.syncKey, syncKey)))
        .get();

      const visibility: ProjectVisibility =
        upload.fields.visibility === 'public' ? 'public' : 'private';
      const groupId = upload.fields.groupId?.trim() || null;

      if (existing) {
        const item = updateProjectWithNewRevision(db, config, previewQueue, {
          projectId: existing.id,
          operator: ctx.user,
          name,
          description:
            upload.fields.description !== undefined
              ? upload.fields.description.trim()
              : existing.description,
          visibility: upload.fields.visibility ? visibility : (existing.visibility as ProjectVisibility),
          groupId: upload.fields.groupId !== undefined ? groupId : existing.groupId,
          prototypeFileName: upload.prototypeFileName,
          prdFileName: upload.prdFileName,
          changelogFileName: upload.changelogFileName,
          prototypeVersion:
            upload.fields.prototypeVersion?.trim() || existing.prototypeVersion,
          prdVersion: upload.fields.prdVersion?.trim() ?? existing.prdVersion,
          changelogVersion:
            upload.fields.changelogVersion?.trim() ?? existing.changelogVersion,
          prdContent: upload.prdMarkdown,
          changelogContent: upload.changelogMarkdown,
          virtualFiles,
          note: upload.fields.note?.trim() || '通过 pm-sync CLI 自动同步更新',
        });
        return { action: 'updated', item };
      }

      if (!virtualFiles || virtualFiles.length === 0) {
        return reply.code(400).send({ error: '首次同步创建项目必须包含原型文件' });
      }

      const item = createProjectWithInitialRevision(db, config, previewQueue, {
        owner: ctx.user,
        name,
        description: (upload.fields.description || '').trim(),
        visibility,
        groupId,
        categoryId: upload.fields.categoryId?.trim() || null,
        prototypeFileName: upload.prototypeFileName,
        prdFileName: upload.prdFileName,
        changelogFileName: upload.changelogFileName,
        prototypeVersion: (upload.fields.prototypeVersion || 'v1.0').trim(),
        prdVersion: (upload.fields.prdVersion || '').trim(),
        changelogVersion: (upload.fields.changelogVersion || '').trim(),
        prdContent: upload.prdMarkdown ?? '',
        changelogContent: upload.changelogMarkdown ?? '',
        virtualFiles,
        note: upload.fields.note?.trim() || '通过 pm-sync CLI 首次同步创建',
        syncKey,
      });

      return reply.code(201).send({ action: 'created', item });
    } catch (err) {
      const message = err instanceof Error ? err.message : '同步项目失败';
      return reply.code(400).send({ error: message });
    }
  });

  // Query sync status for the current user's synced projects
  app.get(`${prefix}/status`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const rows = db
      .select({
        id: projects.id,
        name: projects.name,
        syncKey: projects.syncKey,
        prototypeVersion: projects.prototypeVersion,
        prdVersion: projects.prdVersion,
        changelogVersion: projects.changelogVersion,
        currentRevisionNumber: projects.currentRevisionNumber,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(eq(projects.ownerId, ctx.user.id))
      .orderBy(desc(projects.updatedAt))
      .all();

    return {
      user: {
        id: ctx.user.id,
        username: ctx.user.username,
        displayName: ctx.user.displayName,
        usedBytes: ctx.user.usedBytes,
        quotaBytes: ctx.user.quotaBytes,
      },
      projects: rows.filter((r) => r.syncKey !== null),
    };
  });
}
