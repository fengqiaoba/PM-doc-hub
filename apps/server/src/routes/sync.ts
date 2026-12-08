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
import { documentGroups, documents, projects, prototypeGroups } from '../db/schema.js';
import type { PreviewCaptureQueue } from '../preview/queue.js';
import { requireAuth } from '../security/guards.js';
import {
  createDocumentWithInitialRevision,
  loadDocumentItemById,
  parseDocumentMultipart,
  updateDocumentWithNewRevision,
} from '../services/document-service.js';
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

  // Ensure a chain of nested document groups exists for the authenticated user
  app.post(`${prefix}/document-groups/ensure`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const parsed = syncEnsureGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '文档分组路径无效' });
    }

    let parentId: string | null = null;
    let lastGroup: typeof documentGroups.$inferSelect | null = null;
    const chain: Array<{ id: string; name: string; parentId: string | null }> = [];

    for (let idx = 0; idx < parsed.data.pathSegments.length; idx += 1) {
      const seg = parsed.data.pathSegments[idx]!;
      const segColorRaw = parsed.data.colors?.[idx] || parsed.data.color || DEFAULT_FOLDER_COLOR;
      const segColor = segColorRaw ? segColorRaw.toUpperCase() : DEFAULT_FOLDER_COLOR;

      const existing = db
        .select()
        .from(documentGroups)
        .where(
          and(
            eq(documentGroups.userId, ctx.user.id),
            eq(documentGroups.name, seg),
            parentId ? eq(documentGroups.parentId, parentId) : isNull(documentGroups.parentId),
          ),
        )
        .get();

      if (existing) {
        if (!existing.color && segColor) {
          db.update(documentGroups)
            .set({ color: segColor, updatedAt: new Date().toISOString() })
            .where(eq(documentGroups.id, existing.id))
            .run();
        }
        parentId = existing.id;
        lastGroup = existing;
        chain.push({ id: existing.id, name: existing.name, parentId: existing.parentId });
      } else {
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
            name: seg,
            parentId,
            color: segColor,
            sortOrder: maxSort + 1,
            createdAt: now,
            updatedAt: now,
          })
          .run();

        const created = db.select().from(documentGroups).where(eq(documentGroups.id, id)).get()!;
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

  // Upsert a standalone document by syncKey (create, new revision, or meta-only update)
  app.post(`${prefix}/documents/upsert`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    try {
      const upload = await parseDocumentMultipart(request);
      const syncKey = (upload.fields.syncKey || '').trim();
      const name = (upload.fields.name || '').trim();
      if (!syncKey) {
        return reply.code(400).send({ error: '缺少 syncKey 参数' });
      }
      if (!name) {
        return reply.code(400).send({ error: '缺少文档名称 name' });
      }

      const groupId = upload.fields.groupId?.trim() || null;
      const adopt = upload.fields.adoptByNameAndGroup === '1';

      let existing = db
        .select()
        .from(documents)
        .where(and(eq(documents.ownerId, ctx.user.id), eq(documents.syncKey, syncKey)))
        .get();

      let adopted = false;
      if (!existing && adopt) {
        existing = db
          .select()
          .from(documents)
          .where(
            and(
              eq(documents.ownerId, ctx.user.id),
              isNull(documents.syncKey),
              eq(documents.name, name),
              groupId ? eq(documents.groupId, groupId) : isNull(documents.groupId),
            ),
          )
          .get();
        if (existing) {
          db.update(documents)
            .set({ syncKey, updatedAt: new Date().toISOString() })
            .where(eq(documents.id, existing.id))
            .run();
          adopted = true;
        }
      }

      if (existing) {
        if (!upload.file) {
          // Meta-only update (or syncKey adoption without changing content)
          let nextGroupId = existing.groupId;
          if (upload.fields.groupId !== undefined) {
            if (!groupId) {
              nextGroupId = null;
            } else {
              const grp = db
                .select({ id: documentGroups.id })
                .from(documentGroups)
                .where(
                  and(eq(documentGroups.id, groupId), eq(documentGroups.userId, ctx.user.id)),
                )
                .get();
              if (!grp) return reply.code(404).send({ error: '目标文档分组不存在' });
              nextGroupId = grp.id;
            }
          }
          db.update(documents)
            .set({
              name,
              description:
                upload.fields.description !== undefined
                  ? upload.fields.description.trim().slice(0, 1000)
                  : existing.description,
              groupId: nextGroupId,
              version: upload.fields.version?.trim() || existing.version,
              updatedAt: adopted ? existing.updatedAt : new Date().toISOString(),
            })
            .where(eq(documents.id, existing.id))
            .run();
          return {
            action: adopted ? 'adopted' : 'meta_updated',
            item: loadDocumentItemById(db, existing.id)!,
          };
        }

        const item = await updateDocumentWithNewRevision(db, config, ctx.user, existing.id, {
          name,
          description:
            upload.fields.description !== undefined
              ? upload.fields.description.trim()
              : existing.description,
          groupId: upload.fields.groupId !== undefined ? groupId : existing.groupId,
          version: upload.fields.version?.trim() || undefined,
          note: upload.fields.note?.trim() || '通过 pm-sync CLI 自动同步更新',
          file: upload.file,
        });
        return { action: 'updated', item };
      }

      if (!upload.file) {
        return reply.code(400).send({ error: '首次同步创建文档必须包含文档文件' });
      }

      const item = await createDocumentWithInitialRevision(db, config, ctx.user, {
        name,
        description: (upload.fields.description || '').trim(),
        groupId,
        version: (upload.fields.version || 'v1.0').trim(),
        note: upload.fields.note?.trim() || '通过 pm-sync CLI 首次同步创建',
        syncKey,
        file: upload.file,
      });
      return reply.code(201).send({ action: 'created', item });
    } catch (err) {
      const message = err instanceof Error ? err.message : '同步文档失败';
      return reply.code(400).send({ error: message });
    }
  });

  // Query sync status for the current user's synced projects & documents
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

    const docRows = db
      .select({
        id: documents.id,
        name: documents.name,
        syncKey: documents.syncKey,
        fileName: documents.fileName,
        format: documents.format,
        version: documents.version,
        groupId: documents.groupId,
        currentRevisionNumber: documents.currentRevisionNumber,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(eq(documents.ownerId, ctx.user.id))
      .orderBy(desc(documents.updatedAt))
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
      documents: docRows.filter((r) => r.syncKey !== null),
    };
  });
}
