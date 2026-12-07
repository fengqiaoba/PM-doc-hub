import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import {
  collectDescendantIds,
  computeLineDiff,
  restoreRevisionSchema,
  sanitizeDownloadFilename,
  updateProjectMetaSchema,
  updateShareSchema,
  type DocumentKind,
  type ProjectVisibility,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  categories,
  departments,
  projectRevisions,
  projects,
  prototypeGroups,
  users,
} from '../db/schema.js';
import type { PreviewCaptureQueue } from '../preview/queue.js';
import { decryptSecret, encryptSecret, generateShareCode } from '../security/crypto.js';
import { canManageProject, canViewProject, requireAuth } from '../security/guards.js';
import {
  createProjectWithInitialRevision,
  deleteProjectCompletely,
  listProjectRevisions,
  loadProjectItemById,
  mapProjectRow,
  parseProjectMultipart,
  resolveVirtualPrototypeFiles,
  restoreProjectRevision,
  updateProjectWithNewRevision,
} from '../services/project-service.js';
import { createZipBufferFromDir } from '../storage/archive.js';
import { getProjectCurrentDir, getProjectRevisionDir, safeJoinWithin } from '../storage/paths.js';

export function registerProjectRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
  previewQueue: PreviewCaptureQueue,
): void {
  const prefix = `${config.basePath}/api/projects`;

  // List my workspace projects with full filters, sorting, and pagination
  app.get(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const q = request.query as Record<string, string | undefined>;
    const groupId = q.groupId || '';
    const search = (q.search || '').trim();
    const visibility = q.visibility || 'all';
    const shareStatus = q.shareStatus || 'all';
    const docStatus = q.docStatus || 'all';
    const sortBy = q.sortBy || 'updatedAt';
    const sortOrder = q.sortOrder === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(q.page || 1) || 1);
    const pageSize = Math.min(60, Math.max(6, Number(q.pageSize || 12) || 12));

    const conditions = [eq(projects.ownerId, ctx.user.id)];

    if (groupId === 'ungrouped') {
      conditions.push(isNull(projects.groupId));
    } else if (groupId && groupId !== 'all') {
      const userGroups = db
        .select({ id: prototypeGroups.id, parentId: prototypeGroups.parentId })
        .from(prototypeGroups)
        .where(eq(prototypeGroups.userId, ctx.user.id))
        .all();
      const ids = collectDescendantIds(userGroups, groupId, true);
      if (ids.length > 0) {
        conditions.push(inArray(projects.groupId, ids));
      } else {
        conditions.push(eq(projects.groupId, groupId));
      }
    }

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          like(projects.name, pattern),
          like(projects.description, pattern),
          like(projects.prototypeVersion, pattern),
        )!,
      );
    }

    if (visibility === 'public' || visibility === 'private') {
      conditions.push(eq(projects.visibility, visibility));
    }

    if (shareStatus === 'enabled') {
      conditions.push(eq(projects.shareEnabled, true));
    } else if (shareStatus === 'disabled') {
      conditions.push(eq(projects.shareEnabled, false));
    } else if (shareStatus === 'password') {
      conditions.push(and(eq(projects.shareEnabled, true), sql`${projects.sharePasswordEnc} IS NOT NULL`)!);
    }

    if (docStatus === 'has_prd') {
      conditions.push(sql`LENGTH(TRIM(${projects.prdContent})) > 0`);
    } else if (docStatus === 'has_changelog') {
      conditions.push(sql`LENGTH(TRIM(${projects.changelogContent})) > 0`);
    } else if (docStatus === 'has_any') {
      conditions.push(
        sql`(LENGTH(TRIM(${projects.prdContent})) > 0 OR LENGTH(TRIM(${projects.changelogContent})) > 0)`,
      );
    } else if (docStatus === 'no_docs') {
      conditions.push(
        sql`(LENGTH(TRIM(${projects.prdContent})) = 0 AND LENGTH(TRIM(${projects.changelogContent})) = 0)`,
      );
    }

    const whereClause = and(...conditions);

    const countRow = db
      .select({ count: sql<number>`COUNT(*)` })
      .from(projects)
      .where(whereClause)
      .get();
    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);

    const orderColumn =
      sortBy === 'pv'
        ? projects.pv
        : sortBy === 'createdAt'
          ? projects.createdAt
          : projects.updatedAt;
    const orderExpr = sortOrder === 'asc' ? asc(orderColumn) : desc(orderColumn);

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
      .orderBy(orderExpr)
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

  // Create project (multipart upload)
  app.post(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    try {
      const upload = await parseProjectMultipart(request);
      const name = (upload.fields.name || '').trim();
      if (!name) {
        return reply.code(400).send({ error: '请输入项目名称' });
      }

      const virtualFiles = await resolveVirtualPrototypeFiles(upload);
      if (!virtualFiles || virtualFiles.length === 0) {
        return reply.code(400).send({ error: '请上传 HTML、ZIP、RAR 或原型文件夹' });
      }

      const visibility: ProjectVisibility =
        upload.fields.visibility === 'public' ? 'public' : 'private';
      const groupId = upload.fields.groupId?.trim() || null;
      const categoryId = upload.fields.categoryId?.trim() || null;

      if (groupId) {
        const g = db
          .select({ id: prototypeGroups.id })
          .from(prototypeGroups)
          .where(and(eq(prototypeGroups.id, groupId), eq(prototypeGroups.userId, ctx.user.id)))
          .get();
        if (!g) return reply.code(400).send({ error: '所选分组不存在' });
      }

      const item = createProjectWithInitialRevision(db, config, previewQueue, {
        owner: ctx.user,
        name,
        description: (upload.fields.description || '').trim(),
        visibility,
        groupId,
        categoryId,
        prototypeFileName: upload.prototypeFileName,
        prdFileName: upload.prdFileName,
        changelogFileName: upload.changelogFileName,
        prototypeVersion: (upload.fields.prototypeVersion || 'v1.0').trim(),
        prdVersion: (upload.fields.prdVersion || '').trim(),
        changelogVersion: (upload.fields.changelogVersion || '').trim(),
        prdContent: upload.prdMarkdown ?? '',
        changelogContent: upload.changelogMarkdown ?? '',
        virtualFiles,
        note: (upload.fields.note || '首次上传创建').trim(),
      });

      return reply.code(201).send({ item });
    } catch (err) {
      const message = err instanceof Error ? err.message : '创建项目失败';
      return reply.code(400).send({ error: message });
    }
  });

  // Get project details
  app.get(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const item = loadProjectItemById(db, id);
    if (!item) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, item)) {
      return reply.code(403).send({ error: '无权查看该项目' });
    }
    return { item };
  });

  // Update project metadata only (JSON)
  app.patch(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权修改该项目' });
    }

    const parsed = updateProjectMetaSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    db.update(projects)
      .set({
        name: parsed.data.name ?? existing.name,
        description: parsed.data.description ?? existing.description,
        visibility: parsed.data.visibility ?? existing.visibility,
        groupId: parsed.data.groupId !== undefined ? parsed.data.groupId : existing.groupId,
        categoryId:
          parsed.data.categoryId !== undefined ? parsed.data.categoryId : existing.categoryId,
        prototypeVersion: parsed.data.prototypeVersion ?? existing.prototypeVersion,
        prdVersion: parsed.data.prdVersion ?? existing.prdVersion,
        changelogVersion: parsed.data.changelogVersion ?? existing.changelogVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(projects.id, id))
      .run();

    return { item: loadProjectItemById(db, id)! };
  });

  // Upload replacement prototype / PRD / Changelog -> creates a new revision
  app.post(`${prefix}/:id/update`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权更新该项目' });
    }

    try {
      const upload = await parseProjectMultipart(request);
      const virtualFiles = await resolveVirtualPrototypeFiles(upload);

      const item = updateProjectWithNewRevision(db, config, previewQueue, {
        projectId: id,
        operator: ctx.user,
        name: upload.fields.name?.trim() || undefined,
        description:
          upload.fields.description !== undefined ? upload.fields.description.trim() : undefined,
        visibility:
          upload.fields.visibility === 'public' || upload.fields.visibility === 'private'
            ? upload.fields.visibility
            : undefined,
        groupId:
          upload.fields.groupId !== undefined ? upload.fields.groupId.trim() || null : undefined,
        categoryId:
          upload.fields.categoryId !== undefined
            ? upload.fields.categoryId.trim() || null
            : undefined,
        prototypeFileName: upload.prototypeFileName,
        prdFileName: upload.prdFileName,
        changelogFileName: upload.changelogFileName,
        prototypeVersion:
          upload.fields.prototypeVersion !== undefined
            ? upload.fields.prototypeVersion.trim()
            : undefined,
        prdVersion:
          upload.fields.prdVersion !== undefined ? upload.fields.prdVersion.trim() : undefined,
        changelogVersion:
          upload.fields.changelogVersion !== undefined
            ? upload.fields.changelogVersion.trim()
            : undefined,
        prdContent: upload.prdMarkdown,
        changelogContent: upload.changelogMarkdown,
        removePrd: upload.fields.removePrd === 'true',
        removeChangelog: upload.fields.removeChangelog === 'true',
        virtualFiles,
        note: upload.fields.note?.trim() || '更新发布',
      });

      return { item };
    } catch (err) {
      const message = err instanceof Error ? err.message : '更新项目失败';
      return reply.code(400).send({ error: message });
    }
  });

  // Download current project (single HTML directly if no docs; ZIP package with prototype + PRD + Changelog otherwise)
  app.get(`${prefix}/:id/download`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权下载该项目' });
    }

    const currentDir = getProjectCurrentDir(config.dataDir, id);
    if (!fs.existsSync(currentDir)) {
      return reply.code(404).send({ error: '原型文件不存在' });
    }

    const hasPrd = project.prdContent.trim().length > 0;
    const hasChangelog = project.changelogContent.trim().length > 0;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    const isSingleHtmlOnly =
      !hasPrd &&
      !hasChangelog &&
      entries.length === 1 &&
      entries[0]!.isFile() &&
      /\.html?$/i.test(entries[0]!.name);

    if (isSingleHtmlOnly) {
      const singlePath = `${currentDir}/${entries[0]!.name}`;
      const rawName = project.prototypeFileName && /\.html?$/i.test(project.prototypeFileName)
        ? project.prototypeFileName
        : `${project.name}.html`;
      const filename = sanitizeDownloadFilename(rawName);
      reply.header('Content-Type', 'text/html; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      return reply.send(fs.readFileSync(singlePath));
    }

    const extraFiles: Array<{ name: string; content: string }> = [];
    if (hasPrd) {
      extraFiles.push({
        name: sanitizeDownloadFilename(project.prdFileName || '需求说明书.md'),
        content: project.prdContent,
      });
    }
    if (hasChangelog) {
      extraFiles.push({
        name: sanitizeDownloadFilename(project.changelogFileName || '迭代记录.md'),
        content: project.changelogContent,
      });
    }

    const zipBuffer = createZipBufferFromDir(currentDir, extraFiles);
    const filename = sanitizeDownloadFilename(`${project.name}.zip`);
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    return reply.send(zipBuffer);
  });

  // Delete project
  app.delete(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权删除该项目' });
    }

    deleteProjectCompletely(db, config, id, ctx.user);
    return { ok: true };
  });

  // Manually trigger preview recapture
  app.post(`${prefix}/:id/preview/refresh`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权刷新预览图' });
    }

    previewQueue.enqueue(existing.id, existing.entryFile);
    return { ok: true, previewStatus: 'queued' };
  });

  // Read project document (PRD or Changelog), optionally at a specific revision
  app.get(`${prefix}/:id/documents/:kind`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, kind } = request.params as { id: string; kind: string };
    if (kind !== 'prd' && kind !== 'changelog') {
      return reply.code(400).send({ error: '文档类型仅支持 prd 或 changelog' });
    }
    const docKind = kind as DocumentKind;

    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权阅读该项目文档' });
    }

    const q = request.query as { revisionId?: string };
    const allRevs = db
      .select({
        id: projectRevisions.id,
        revisionNumber: projectRevisions.revisionNumber,
        action: projectRevisions.action,
        prdVersion: projectRevisions.prdVersion,
        changelogVersion: projectRevisions.changelogVersion,
        prdContent: projectRevisions.prdContent,
        changelogContent: projectRevisions.changelogContent,
        createdAt: projectRevisions.createdAt,
      })
      .from(projectRevisions)
      .where(eq(projectRevisions.projectId, id))
      .orderBy(desc(projectRevisions.revisionNumber))
      .all();

    let content = docKind === 'prd' ? project.prdContent : project.changelogContent;
    let version = docKind === 'prd' ? project.prdVersion : project.changelogVersion;
    let revisionId: string | null = allRevs[0]?.id ?? null;
    let revisionNumber = project.currentRevisionNumber;
    let updatedAt = project.updatedAt;

    if (q.revisionId) {
      const targetRev = allRevs.find((r) => r.id === q.revisionId);
      if (!targetRev) return reply.code(404).send({ error: '指定历史版本不存在' });
      content = docKind === 'prd' ? targetRev.prdContent : targetRev.changelogContent;
      version = docKind === 'prd' ? targetRev.prdVersion : targetRev.changelogVersion;
      revisionId = targetRev.id;
      revisionNumber = targetRev.revisionNumber;
      updatedAt = targetRev.createdAt;
    }

    return {
      projectId: project.id,
      projectName: project.name,
      entryFile: project.entryFile,
      kind: docKind,
      revisionId,
      revisionNumber,
      version,
      content,
      updatedAt,
      hasPrd: project.prdContent.trim().length > 0,
      hasChangelog: project.changelogContent.trim().length > 0,
      revisions: allRevs.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        action: r.action,
        prdVersion: r.prdVersion,
        changelogVersion: r.changelogVersion,
        hasPrd: r.prdContent.trim().length > 0,
        hasChangelog: r.changelogContent.trim().length > 0,
        createdAt: r.createdAt,
      })),
    };
  });

  // Download current or historical markdown document
  app.get(`${prefix}/:id/documents/:kind/download`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, kind } = request.params as { id: string; kind: string };
    if (kind !== 'prd' && kind !== 'changelog') {
      return reply.code(400).send({ error: '文档类型无效' });
    }
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权下载该项目文档' });
    }

    const q = request.query as { revisionId?: string };
    let content = kind === 'prd' ? project.prdContent : project.changelogContent;
    let revLabel = `v.${project.currentRevisionNumber}`;

    if (q.revisionId) {
      const rev = db
        .select()
        .from(projectRevisions)
        .where(and(eq(projectRevisions.id, q.revisionId), eq(projectRevisions.projectId, id)))
        .get();
      if (!rev) return reply.code(404).send({ error: '修订记录不存在' });
      content = kind === 'prd' ? rev.prdContent : rev.changelogContent;
      revLabel = `v.${rev.revisionNumber}`;
    }

    const label = kind === 'prd' ? '需求说明书' : '迭代记录';
    const filename = sanitizeDownloadFilename(`${project.name}-${label}-${revLabel}.md`);
    reply.header('Content-Type', 'text/markdown; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    return reply.send(content);
  });

  // List revisions
  app.get(`${prefix}/:id/revisions`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权查看历史版本' });
    }

    return { items: listProjectRevisions(db, id) };
  });

  // Side-by-side diff between two revisions
  app.get(`${prefix}/:id/revisions/diff`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const { from, to } = request.query as { from?: string; to?: string };
    if (!from || !to) {
      return reply.code(400).send({ error: '请指定两个需要对比的修订 ID（from 和 to）' });
    }

    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权查看历史版本对比' });
    }

    const leftRev = db
      .select()
      .from(projectRevisions)
      .where(and(eq(projectRevisions.id, from), eq(projectRevisions.projectId, id)))
      .get();
    const rightRev = db
      .select()
      .from(projectRevisions)
      .where(and(eq(projectRevisions.id, to), eq(projectRevisions.projectId, id)))
      .get();

    if (!leftRev || !rightRev) {
      return reply.code(404).send({ error: '指定的对比版本不存在' });
    }

    const metadataChanges: Array<{ field: string; label: string; before: string; after: string }> =
      [];
    const checkMeta = (field: string, label: string, before: string, after: string) => {
      if (before !== after) metadataChanges.push({ field, label, before, after });
    };
    checkMeta('prototypeVersion', '原型版本', leftRev.prototypeVersion, rightRev.prototypeVersion);
    checkMeta('prdVersion', 'PRD 版本', leftRev.prdVersion, rightRev.prdVersion);
    checkMeta('changelogVersion', '迭代记录版本', leftRev.changelogVersion, rightRev.changelogVersion);
    checkMeta('entryFile', '入口文件', leftRev.entryFile, rightRev.entryFile);

    return {
      from: {
        id: leftRev.id,
        revisionNumber: leftRev.revisionNumber,
        action: leftRev.action,
        operatorName: leftRev.operatorName,
        note: leftRev.note,
        entryFile: leftRev.entryFile,
        prototypeFileName: leftRev.prototypeFileName || leftRev.entryFile,
        prdFileName: leftRev.prdContent.trim() ? leftRev.prdFileName || '需求说明书.md' : '',
        changelogFileName: leftRev.changelogContent.trim()
          ? leftRev.changelogFileName || '迭代记录.md'
          : '',
        prototypeVersion: leftRev.prototypeVersion,
        prdVersion: leftRev.prdVersion,
        changelogVersion: leftRev.changelogVersion,
        createdAt: leftRev.createdAt,
      },
      to: {
        id: rightRev.id,
        revisionNumber: rightRev.revisionNumber,
        action: rightRev.action,
        operatorName: rightRev.operatorName,
        note: rightRev.note,
        entryFile: rightRev.entryFile,
        prototypeFileName: rightRev.prototypeFileName || rightRev.entryFile,
        prdFileName: rightRev.prdContent.trim() ? rightRev.prdFileName || '需求说明书.md' : '',
        changelogFileName: rightRev.changelogContent.trim()
          ? rightRev.changelogFileName || '迭代记录.md'
          : '',
        prototypeVersion: rightRev.prototypeVersion,
        prdVersion: rightRev.prdVersion,
        changelogVersion: rightRev.changelogVersion,
        createdAt: rightRev.createdAt,
      },
      metadataChanges,
      prdDiff: computeLineDiff(leftRev.prdContent, rightRev.prdContent),
      changelogDiff: computeLineDiff(leftRev.changelogContent, rightRev.changelogContent),
    };
  });

  // Non-destructive restore of a historical revision
  app.post(`${prefix}/:id/revisions/:revisionId/restore`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, revisionId } = request.params as { id: string; revisionId: string };
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权恢复该项目版本' });
    }

    const parsed = restoreRevisionSchema.safeParse(request.body ?? {});
    const note = parsed.success ? parsed.data.note : undefined;

    try {
      const item = restoreProjectRevision(db, config, previewQueue, id, revisionId, ctx.user, note);
      return { item };
    } catch (err) {
      const message = err instanceof Error ? err.message : '恢复版本失败';
      return reply.code(400).send({ error: message });
    }
  });

  // Download historical revision prototype ZIP or markdown
  app.get(`${prefix}/:id/revisions/:revisionId/download`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, revisionId } = request.params as { id: string; revisionId: string };
    const { type } = request.query as { type?: string };
    const downloadType = type || 'prototype';

    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canViewProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权下载历史版本' });
    }

    const rev = db
      .select()
      .from(projectRevisions)
      .where(and(eq(projectRevisions.id, revisionId), eq(projectRevisions.projectId, id)))
      .get();
    if (!rev) return reply.code(404).send({ error: '修订记录不存在' });

    if (downloadType === 'prd') {
      const filename = sanitizeDownloadFilename(
        rev.prdFileName || `${project.name}-需求说明书-v.${rev.revisionNumber}.md`,
      );
      reply.header('Content-Type', 'text/markdown; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      return reply.send(rev.prdContent);
    }

    if (downloadType === 'changelog') {
      const filename = sanitizeDownloadFilename(
        rev.changelogFileName || `${project.name}-迭代记录-v.${rev.revisionNumber}.md`,
      );
      reply.header('Content-Type', 'text/markdown; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      return reply.send(rev.changelogContent);
    }

    const revDir = getProjectRevisionDir(config.dataDir, id, revisionId);
    const entryPath = safeJoinWithin(revDir, rev.entryFile);
    if (
      !rev.hasPrototypeSnapshot ||
      !fs.existsSync(revDir) ||
      !fs.statSync(revDir).isDirectory() ||
      !entryPath ||
      !fs.existsSync(entryPath) ||
      !fs.statSync(entryPath).isFile()
    ) {
      return reply.code(404).send({ error: '该历史版本的原型快照文件已缺失，无法下载' });
    }
    const sourceDir = revDir;

    const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
    if (entries.length === 1 && entries[0]!.isFile() && /\.html?$/i.test(entries[0]!.name)) {
      const singlePath = `${sourceDir}/${entries[0]!.name}`;
      const rawName = rev.prototypeFileName && /\.html?$/i.test(rev.prototypeFileName)
        ? rev.prototypeFileName
        : `${project.name}-v.${rev.revisionNumber}.html`;
      const filename = sanitizeDownloadFilename(rawName);
      reply.header('Content-Type', 'text/html; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
      return reply.send(fs.readFileSync(singlePath));
    }

    const zipBuffer = createZipBufferFromDir(sourceDir);
    const filename = sanitizeDownloadFilename(`${project.name}-原型-v.${rev.revisionNumber}.zip`);
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    return reply.send(zipBuffer);
  });

  // Get share settings (owner/manager can reveal decrypted password)
  app.get(`${prefix}/:id/share`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权管理该项目分享设置' });
    }

    const decrypted = project.sharePasswordEnc
      ? decryptSecret(project.sharePasswordEnc, config.encryptionKey)
      : null;

    return {
      share: {
        projectId: project.id,
        shareEnabled: Boolean(project.shareEnabled),
        shareCode: project.shareCode,
        sharePath: `${config.basePath}/s/${project.shareCode}/`,
        shareHasPassword: Boolean(project.sharePasswordEnc),
        sharePassword: decrypted,
        shareExpiresAt: project.shareExpiresAt,
        shareVersion: project.shareVersion,
      },
    };
  });

  // Update share settings (invalidates old visitor cookies by incrementing share_version)
  app.patch(`${prefix}/:id/share`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });
    if (!canManageProject(db, ctx.user, project)) {
      return reply.code(403).send({ error: '无权管理该项目分享设置' });
    }

    const parsed = updateShareSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const data = parsed.data;
    const nextShareEnabled =
      data.shareEnabled !== undefined ? data.shareEnabled : Boolean(project.shareEnabled);
    let nextShareCode = project.shareCode;
    let nextSharePasswordEnc = project.sharePasswordEnc;
    const nextShareExpiresAt =
      data.shareExpiresAt !== undefined ? data.shareExpiresAt : project.shareExpiresAt;
    let shouldBumpVersion = false;

    if (data.shareEnabled === false && project.shareEnabled) {
      shouldBumpVersion = true;
    }

    if (data.resetCode) {
      nextShareCode = generateShareCode();
      shouldBumpVersion = true;
    }

    if (data.clearPassword) {
      nextSharePasswordEnc = null;
      shouldBumpVersion = true;
    } else if (data.sharePassword !== undefined) {
      if (!data.sharePassword || data.sharePassword.trim() === '') {
        nextSharePasswordEnc = null;
      } else {
        nextSharePasswordEnc = encryptSecret(data.sharePassword.trim(), config.encryptionKey);
      }
      shouldBumpVersion = true;
    }

    const nextShareVersion = shouldBumpVersion ? project.shareVersion + 1 : project.shareVersion;

    db.update(projects)
      .set({
        shareEnabled: nextShareEnabled,
        shareCode: nextShareCode,
        sharePasswordEnc: nextSharePasswordEnc,
        shareExpiresAt: nextShareExpiresAt,
        shareVersion: nextShareVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(projects.id, id))
      .run();

    const decrypted = nextSharePasswordEnc
      ? decryptSecret(nextSharePasswordEnc, config.encryptionKey)
      : null;

    return {
      share: {
        projectId: id,
        shareEnabled: nextShareEnabled,
        shareCode: nextShareCode,
        sharePath: `${config.basePath}/s/${nextShareCode}/`,
        shareHasPassword: Boolean(nextSharePasswordEnc),
        sharePassword: decrypted,
        shareExpiresAt: nextShareExpiresAt,
        shareVersion: nextShareVersion,
      },
    };
  });
}
