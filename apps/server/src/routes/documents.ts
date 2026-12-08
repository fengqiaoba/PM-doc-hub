import fs from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import {
  DOCUMENT_FILE_FORMATS,
  collectDescendantIds,
  computeLineDiff,
  restoreRevisionSchema,
  sanitizeDownloadFilename,
  updateDocumentMetaSchema,
  updateShareSchema,
  verifySharePasswordSchema,
  type DocumentDetailResponse,
  type DocumentFileFormat,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  departments,
  documentGroups,
  documentRevisions,
  documents,
  users,
} from '../db/schema.js';
import { decryptSecret, encryptSecret, generateShareCode, sha256Hex } from '../security/crypto.js';
import {
  canManageDocument,
  canViewDocument,
  getManageableDepartmentIds,
  requireAuth,
} from '../security/guards.js';
import {
  DOC_SHARE_COOKIE_PREFIX,
  signDocShareUnlockToken,
  verifyDocShareUnlockToken,
} from '../security/jwt.js';
import { isLibreOfficeAvailable } from '../services/document-parser.js';
import {
  createDocumentWithInitialRevision,
  deleteDocumentCompletely,
  getDocumentPdfFilePath,
  getDocumentSourceFilePath,
  listDocumentRevisions,
  loadDocumentItemById,
  mapDocumentRow,
  parseDocumentMultipart,
  recordDocumentVisit,
  restoreDocumentRevision,
  updateDocumentWithNewRevision,
} from '../services/document-service.js';

function getVisitorKey(request: FastifyRequest, userId: string | null): string {
  if (userId) return `u:${userId}`;
  const ip = request.ip || 'unknown';
  const ua = request.headers['user-agent'] || '';
  return `g:${sha256Hex(`${ip}|${ua}`).slice(0, 24)}`;
}

function isShareExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() < Date.now();
}

function sendFileStream(
  reply: FastifyReply,
  filePath: string,
  mimeType: string,
  fileName: string,
  asDownload: boolean,
) {
  const safeName = sanitizeDownloadFilename(fileName, 'document');
  const asciiFallback =
    safeName
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '')
      .trim() || 'document';
  const encodedName = encodeURIComponent(safeName);
  reply.header('Content-Type', mimeType || 'application/octet-stream');
  reply.header(
    'Content-Disposition',
    `${asDownload ? 'attachment' : 'inline'}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
  );
  reply.header('Cache-Control', 'private, no-store');
  reply.header('X-Content-Type-Options', 'nosniff');
  return reply.send(fs.createReadStream(filePath));
}

async function isDocShareUnlocked(
  request: FastifyRequest,
  doc: { id: string; sharePasswordEnc: string | null; shareVersion: number },
  config: AppConfig,
): Promise<boolean> {
  if (!doc.sharePasswordEnc) return true;
  const cookieToken = request.cookies?.[`${DOC_SHARE_COOKIE_PREFIX}${doc.id}`];
  if (!cookieToken) return false;
  const payload = await verifyDocShareUnlockToken(cookieToken, config.jwtSecret);
  return Boolean(payload && payload.documentId === doc.id && payload.shareVersion === doc.shareVersion);
}

export function registerDocumentRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const bp = config.basePath;
  const prefix = `${bp}/api/documents`;

  // ==================== My Documents List ====================
  app.get(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const q = request.query as Record<string, string | undefined>;
    const groupId = q.groupId || '';
    const search = (q.search || '').trim();
    const format = q.format || 'all';
    const shareStatus = q.shareStatus || 'all';
    const sortBy = q.sortBy || 'updatedAt';
    const sortOrder = q.sortOrder === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(q.page || 1) || 1);
    const pageSize = Math.min(60, Math.max(6, Number(q.pageSize || 12) || 12));

    const conditions = [eq(documents.ownerId, ctx.user.id)];

    if (groupId === 'ungrouped') {
      conditions.push(isNull(documents.groupId));
    } else if (groupId && groupId !== 'all') {
      const userGroups = db
        .select({ id: documentGroups.id, parentId: documentGroups.parentId })
        .from(documentGroups)
        .where(eq(documentGroups.userId, ctx.user.id))
        .all();
      const ids = collectDescendantIds(userGroups, groupId, true);
      if (ids.length > 0) {
        conditions.push(inArray(documents.groupId, ids));
      } else {
        conditions.push(eq(documents.groupId, groupId));
      }
    }

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          like(documents.name, pattern),
          like(documents.description, pattern),
          like(documents.fileName, pattern),
          like(documents.previewExcerpt, pattern),
        )!,
      );
    }

    if (format !== 'all') {
      if (format === 'office') {
        conditions.push(inArray(documents.format, ['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx']));
      } else if ((DOCUMENT_FILE_FORMATS as readonly string[]).includes(format)) {
        conditions.push(eq(documents.format, format));
      }
    }

    if (shareStatus === 'enabled') {
      conditions.push(eq(documents.shareEnabled, true));
    } else if (shareStatus === 'disabled') {
      conditions.push(eq(documents.shareEnabled, false));
    } else if (shareStatus === 'password') {
      conditions.push(
        and(eq(documents.shareEnabled, true), sql`${documents.sharePasswordEnc} IS NOT NULL`)!,
      );
    }

    const whereClause = and(...conditions);

    const countRow = db
      .select({ count: sql<number>`COUNT(*)` })
      .from(documents)
      .where(whereClause)
      .get();
    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);

    const orderColumn =
      sortBy === 'pv'
        ? documents.pv
        : sortBy === 'createdAt'
          ? documents.createdAt
          : documents.updatedAt;
    const orderExpr = sortOrder === 'asc' ? asc(orderColumn) : desc(orderColumn);

    const rows = db
      .select({
        id: documents.id,
        ownerId: documents.ownerId,
        ownerName: users.displayName,
        ownerUsername: users.username,
        departmentId: documents.departmentId,
        departmentName: departments.name,
        groupId: documents.groupId,
        groupName: documentGroups.name,
        name: documents.name,
        description: documents.description,
        fileName: documents.fileName,
        format: documents.format,
        mimeType: documents.mimeType,
        version: documents.version,
        sizeBytes: documents.sizeBytes,
        currentRevisionNumber: documents.currentRevisionNumber,
        previewExcerpt: documents.previewExcerpt,
        previewMetaJson: documents.previewMetaJson,
        hasPdfPreview: documents.hasPdfPreview,
        shareEnabled: documents.shareEnabled,
        shareCode: documents.shareCode,
        sharePasswordEnc: documents.sharePasswordEnc,
        shareExpiresAt: documents.shareExpiresAt,
        shareVersion: documents.shareVersion,
        syncKey: documents.syncKey,
        pv: documents.pv,
        uv: documents.uv,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .leftJoin(users, eq(documents.ownerId, users.id))
      .leftJoin(departments, eq(documents.departmentId, departments.id))
      .leftJoin(documentGroups, eq(documents.groupId, documentGroups.id))
      .where(whereClause)
      .orderBy(orderExpr)
      .limit(pageSize)
      .offset((safePage - 1) * pageSize)
      .all();

    return {
      items: rows.map(mapDocumentRow),
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  });

  // ==================== Upload New Document ====================
  app.post(prefix, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    try {
      const { fields, file } = await parseDocumentMultipart(request);
      if (!file) {
        return reply.code(400).send({ error: '请先选择要上传的文档文件' });
      }
      const item = await createDocumentWithInitialRevision(db, config, ctx.user, {
        name: fields.name,
        description: fields.description,
        groupId: fields.groupId || null,
        version: fields.version,
        note: fields.note,
        file,
      });
      return reply.code(201).send({ item });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : '上传文档失败' });
    }
  });

  // ==================== Document Detail (Preview Page) ====================
  app.get(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const q = request.query as Record<string, string | undefined>;
    const requestedRevId = q.revisionId || '';
    const shouldTrack = q.track === '1';

    const rawRow = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!rawRow) {
      return reply.code(404).send({ error: '文档不存在' });
    }
    if (!canViewDocument(db, ctx.user, rawRow)) {
      return reply.code(403).send({ error: '您无权查看该文档' });
    }

    if (shouldTrack) {
      recordDocumentVisit(db, {
        documentId: id,
        visitorKey: getVisitorKey(request, ctx.user.id),
        userId: ctx.user.id,
        source: requestedRevId ? 'revision' : 'workspace',
      });
    }

    const docItem = loadDocumentItemById(db, id)!;
    const revisions = listDocumentRevisions(db, id);
    const canManage = canManageDocument(db, ctx.user, rawRow);

    let activeRevisionId: string | null = null;
    let activeRevisionNumber = rawRow.currentRevisionNumber;
    let activeFileName = rawRow.fileName;
    let activeFormat = rawRow.format as DocumentFileFormat;
    let activeVersion = rawRow.version;
    let activeSizeBytes = rawRow.sizeBytes;
    let activeUpdatedAt = rawRow.updatedAt;
    let activeHasPdf = Boolean(rawRow.hasPdfPreview);
    let textContent = rawRow.textContent;

    if (requestedRevId) {
      const targetRev = db
        .select()
        .from(documentRevisions)
        .where(and(eq(documentRevisions.id, requestedRevId), eq(documentRevisions.documentId, id)))
        .get();
      if (!targetRev) {
        return reply.code(404).send({ error: '指定的历史版本不存在' });
      }
      activeRevisionId = targetRev.id;
      activeRevisionNumber = targetRev.revisionNumber;
      activeFileName = targetRev.fileName;
      activeFormat = targetRev.format as DocumentFileFormat;
      activeVersion = targetRev.version || `R${targetRev.revisionNumber}`;
      activeSizeBytes = targetRev.sizeBytes;
      activeUpdatedAt = targetRev.createdAt;
      activeHasPdf = Boolean(targetRev.hasPdfPreview);
      textContent = targetRev.textContent;
    }

    const revQuery = activeRevisionId ? `?revisionId=${encodeURIComponent(activeRevisionId)}` : '';
    const downloadQuery = activeRevisionId
      ? `?revisionId=${encodeURIComponent(activeRevisionId)}&download=1`
      : '?download=1';

    const detail: DocumentDetailResponse = {
      document: docItem,
      canManage,
      revisions,
      activeRevisionId,
      activeRevisionNumber,
      activeFileName,
      activeFormat,
      activeVersion,
      activeSizeBytes,
      activeUpdatedAt,
      hasPdfPreview: activeHasPdf,
      textContent,
      rawFileUrl: `${bp}/api/documents/${id}/file${revQuery}`,
      pdfPreviewUrl: activeHasPdf ? `${bp}/api/documents/${id}/pdf${revQuery}` : null,
      downloadUrl: `${bp}/api/documents/${id}/file${downloadQuery}`,
      libreOfficeAvailable: isLibreOfficeAvailable(),
    };

    return detail;
  });

  // ==================== Stream Raw / Download File ====================
  app.get(`${prefix}/:id/file`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const q = request.query as Record<string, string | undefined>;
    const revisionId = q.revisionId || '';
    const asDownload = q.download === '1';

    const doc = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!doc) return reply.code(404).send({ error: '文档不存在' });
    if (!canViewDocument(db, ctx.user, doc)) {
      return reply.code(403).send({ error: '您无权访问该文档' });
    }

    let format = doc.format as DocumentFileFormat;
    let fileName = doc.fileName;
    let mimeType = doc.mimeType;

    if (revisionId) {
      const rev = db
        .select()
        .from(documentRevisions)
        .where(and(eq(documentRevisions.id, revisionId), eq(documentRevisions.documentId, id)))
        .get();
      if (!rev) return reply.code(404).send({ error: '历史版本不存在' });
      format = rev.format as DocumentFileFormat;
      fileName = rev.fileName;
      mimeType = rev.mimeType;
    }

    const filePath = getDocumentSourceFilePath(config.dataDir, id, format, revisionId || null);
    if (!fs.existsSync(filePath)) {
      return reply.code(404).send({ error: '文档源文件不存在' });
    }

    return sendFileStream(reply, filePath, mimeType, fileName, asDownload);
  });

  // ==================== Stream Converted PDF Preview ====================
  app.get(`${prefix}/:id/pdf`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const q = request.query as Record<string, string | undefined>;
    const revisionId = q.revisionId || '';

    const doc = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!doc) return reply.code(404).send({ error: '文档不存在' });
    if (!canViewDocument(db, ctx.user, doc)) {
      return reply.code(403).send({ error: '您无权访问该文档' });
    }

    const pdfPath = getDocumentPdfFilePath(config.dataDir, id, revisionId || null);
    if (!fs.existsSync(pdfPath)) {
      return reply.code(404).send({ error: '该版本暂无 PDF 预览文件' });
    }

    return sendFileStream(reply, pdfPath, 'application/pdf', `${doc.name}.pdf`, false);
  });

  // ==================== Edit Metadata ====================
  app.patch(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权编辑此文档' });
    }

    const parsed = updateDocumentMetaSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    let nextGroupId = existing.groupId;
    if (parsed.data.groupId !== undefined) {
      if (!parsed.data.groupId) {
        nextGroupId = null;
      } else {
        const grp = db
          .select({ id: documentGroups.id })
          .from(documentGroups)
          .where(
            and(eq(documentGroups.id, parsed.data.groupId), eq(documentGroups.userId, existing.ownerId)),
          )
          .get();
        if (!grp) return reply.code(404).send({ error: '目标文档分组不存在' });
        nextGroupId = grp.id;
      }
    }

    db.update(documents)
      .set({
        name: parsed.data.name ?? existing.name,
        description: parsed.data.description ?? existing.description,
        groupId: nextGroupId,
        version: parsed.data.version ?? existing.version,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(documents.id, id))
      .run();

    return { item: loadDocumentItemById(db, id)! };
  });

  // ==================== Upload New Revision ====================
  app.post(`${prefix}/:id/update`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权更新此文档' });
    }

    try {
      const { fields, file } = await parseDocumentMultipart(request);
      if (!file) {
        return reply.code(400).send({ error: '请选择新的文档文件' });
      }
      const item = await updateDocumentWithNewRevision(db, config, ctx.user, id, {
        name: fields.name,
        description: fields.description,
        groupId: fields.groupId !== undefined ? fields.groupId || null : undefined,
        version: fields.version,
        note: fields.note,
        file,
      });
      return { item };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : '更新文档失败' });
    }
  });

  // ==================== Delete Document ====================
  app.delete(`${prefix}/:id`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权删除此文档' });
    }

    deleteDocumentCompletely(db, config, ctx.user, id);
    return { ok: true };
  });

  // ==================== Revisions & Diff & Restore ====================
  app.get(`${prefix}/:id/revisions`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canViewDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权查看历史版本' });
    }

    return { items: listDocumentRevisions(db, id) };
  });

  app.get(`${prefix}/:id/revisions/:revId/diff`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, revId } = request.params as { id: string; revId: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canViewDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权查看版本对比' });
    }

    const targetRev = db
      .select()
      .from(documentRevisions)
      .where(and(eq(documentRevisions.id, revId), eq(documentRevisions.documentId, id)))
      .get();
    if (!targetRev) return reply.code(404).send({ error: '历史版本不存在' });

    const prevRev = db
      .select()
      .from(documentRevisions)
      .where(
        and(
          eq(documentRevisions.documentId, id),
          sql`${documentRevisions.revisionNumber} < ${targetRev.revisionNumber}`,
        ),
      )
      .orderBy(desc(documentRevisions.revisionNumber))
      .limit(1)
      .get();

    const diff = computeLineDiff(prevRev?.textContent || '', targetRev.textContent || '');
    return {
      fromRevisionNumber: prevRev?.revisionNumber ?? null,
      toRevisionNumber: targetRev.revisionNumber,
      format: targetRev.format,
      hasTextDiff: Boolean(targetRev.textContent || prevRev?.textContent),
      diff,
    };
  });

  app.post(`${prefix}/:id/revisions/:revId/restore`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id, revId } = request.params as { id: string; revId: string };
    const existing = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, existing)) {
      return reply.code(403).send({ error: '无权恢复历史版本' });
    }

    const parsed = restoreRevisionSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    try {
      const item = restoreDocumentRevision(db, config, ctx.user, id, revId, parsed.data.note);
      return { item };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : '恢复失败' });
    }
  });

  // ==================== Share Configuration ====================
  app.get(`${prefix}/:id/share`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const doc = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!doc) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, doc)) {
      return reply.code(403).send({ error: '无权管理分享配置' });
    }

    const sharePassword = doc.sharePasswordEnc
      ? decryptSecret(doc.sharePasswordEnc, config.jwtSecret)
      : null;

    return {
      share: {
        documentId: doc.id,
        shareEnabled: Boolean(doc.shareEnabled),
        shareCode: doc.shareCode,
        sharePath: `${bp}/d/${doc.shareCode}`,
        shareHasPassword: Boolean(doc.sharePasswordEnc),
        sharePassword,
        shareExpiresAt: doc.shareExpiresAt,
        shareVersion: doc.shareVersion,
      },
    };
  });

  app.patch(`${prefix}/:id/share`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const { id } = request.params as { id: string };
    const doc = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!doc) return reply.code(404).send({ error: '文档不存在' });
    if (!canManageDocument(db, ctx.user, doc)) {
      return reply.code(403).send({ error: '无权修改分享配置' });
    }

    const parsed = updateShareSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    let nextPasswordEnc = doc.sharePasswordEnc;
    let nextShareVersion = doc.shareVersion;
    let nextShareCode = doc.shareCode;

    if (parsed.data.clearPassword) {
      nextPasswordEnc = null;
      nextShareVersion += 1;
    } else if (parsed.data.sharePassword !== undefined) {
      const trimmed = (parsed.data.sharePassword || '').trim();
      nextPasswordEnc = trimmed ? encryptSecret(trimmed, config.jwtSecret) : null;
      nextShareVersion += 1;
    }

    if (parsed.data.resetCode) {
      nextShareCode = generateShareCode();
      nextShareVersion += 1;
    }

    const nextEnabled = parsed.data.shareEnabled ?? Boolean(doc.shareEnabled);
    const nextExpiresAt =
      parsed.data.shareExpiresAt !== undefined ? parsed.data.shareExpiresAt : doc.shareExpiresAt;

    db.update(documents)
      .set({
        shareEnabled: nextEnabled,
        shareCode: nextShareCode,
        sharePasswordEnc: nextPasswordEnc,
        shareExpiresAt: nextExpiresAt,
        shareVersion: nextShareVersion,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(documents.id, id))
      .run();

    const updated = db.select().from(documents).where(eq(documents.id, id)).get()!;
    const sharePassword = updated.sharePasswordEnc
      ? decryptSecret(updated.sharePasswordEnc, config.jwtSecret)
      : null;

    return {
      share: {
        documentId: updated.id,
        shareEnabled: Boolean(updated.shareEnabled),
        shareCode: updated.shareCode,
        sharePath: `${bp}/d/${updated.shareCode}`,
        shareHasPassword: Boolean(updated.sharePasswordEnc),
        sharePassword,
        shareExpiresAt: updated.shareExpiresAt,
        shareVersion: updated.shareVersion,
      },
    };
  });

  // ==================== Department Documents Tree & List ====================
  app.get(`${bp}/api/department/documents/tree`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const allDepts = db.select().from(departments).all();
    const docCounts = db
      .select({
        departmentId: documents.departmentId,
        count: sql<number>`COUNT(*)`,
      })
      .from(documents)
      .groupBy(documents.departmentId)
      .all();

    const countMap = new Map<string, number>();
    for (const row of docCounts) {
      if (row.departmentId) countMap.set(row.departmentId, Number(row.count));
    }

    const manageable = getManageableDepartmentIds(db, ctx.user);

    let allowedIds: Set<string> | null = null;
    if (ctx.user.role === 'super_admin') {
      allowedIds = null;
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
        documentCount: countMap.get(d.id) ?? 0,
        canManage: manageable === 'all' || manageable.has(d.id),
      }));

    return { items: visible };
  });

  app.get(`${bp}/api/department/documents`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config);
    if (!ctx) return;

    const q = request.query as Record<string, string | undefined>;
    const departmentId = q.departmentId || '';
    const search = (q.search || '').trim();
    const format = q.format || 'all';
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
      targetDeptIds = scopeIds === null ? branch : branch.filter((id) => scopeIds!.has(id));
    } else if (scopeIds !== null) {
      targetDeptIds = [...scopeIds];
    }

    if (targetDeptIds !== null && targetDeptIds.length === 0) {
      return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
    }

    const conditions = [];
    if (targetDeptIds !== null) {
      conditions.push(inArray(documents.departmentId, targetDeptIds));
    }
    if (format !== 'all') {
      if (format === 'office') {
        conditions.push(inArray(documents.format, ['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx']));
      } else if ((DOCUMENT_FILE_FORMATS as readonly string[]).includes(format)) {
        conditions.push(eq(documents.format, format));
      }
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          like(documents.name, pattern),
          like(documents.description, pattern),
          like(documents.fileName, pattern),
          like(users.displayName, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countRow = db
      .select({ count: sql<number>`COUNT(*)` })
      .from(documents)
      .leftJoin(users, eq(documents.ownerId, users.id))
      .where(whereClause)
      .get();

    const total = Number(countRow?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);

    const rows = db
      .select({
        id: documents.id,
        ownerId: documents.ownerId,
        ownerName: users.displayName,
        ownerUsername: users.username,
        departmentId: documents.departmentId,
        departmentName: departments.name,
        groupId: documents.groupId,
        groupName: documentGroups.name,
        name: documents.name,
        description: documents.description,
        fileName: documents.fileName,
        format: documents.format,
        mimeType: documents.mimeType,
        version: documents.version,
        sizeBytes: documents.sizeBytes,
        currentRevisionNumber: documents.currentRevisionNumber,
        previewExcerpt: documents.previewExcerpt,
        previewMetaJson: documents.previewMetaJson,
        hasPdfPreview: documents.hasPdfPreview,
        shareEnabled: documents.shareEnabled,
        shareCode: documents.shareCode,
        sharePasswordEnc: documents.sharePasswordEnc,
        shareExpiresAt: documents.shareExpiresAt,
        shareVersion: documents.shareVersion,
        syncKey: documents.syncKey,
        pv: documents.pv,
        uv: documents.uv,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .leftJoin(users, eq(documents.ownerId, users.id))
      .leftJoin(departments, eq(documents.departmentId, departments.id))
      .leftJoin(documentGroups, eq(documents.groupId, documentGroups.id))
      .where(whereClause)
      .orderBy(sortBy === 'pv' ? desc(documents.pv) : desc(documents.updatedAt))
      .limit(pageSize)
      .offset((safePage - 1) * pageSize)
      .all();

    const manageable = getManageableDepartmentIds(db, ctx.user);

    return {
      items: rows.map((r) => ({
        ...mapDocumentRow(r),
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

  // ==================== External Document Share Public APIs ====================
  app.get(`${bp}/api/doc-share/:shareCode/info`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const doc = db.select().from(documents).where(eq(documents.shareCode, shareCode)).get();
    if (!doc) {
      return reply.code(404).send({ error: '分享链接不存在或已失效', status: 'not_found' });
    }
    if (!doc.shareEnabled) {
      return {
        status: 'disabled',
        documentName: doc.name,
        version: doc.version,
        format: doc.format,
        requiresPassword: false,
        unlocked: false,
        shareExpiresAt: doc.shareExpiresAt,
      };
    }
    if (isShareExpired(doc.shareExpiresAt)) {
      return {
        status: 'expired',
        documentName: doc.name,
        version: doc.version,
        format: doc.format,
        requiresPassword: false,
        unlocked: false,
        shareExpiresAt: doc.shareExpiresAt,
      };
    }

    const unlocked = await isDocShareUnlocked(request, doc, config);
    return {
      status: 'active',
      documentName: doc.name,
      version: doc.version,
      format: doc.format,
      requiresPassword: Boolean(doc.sharePasswordEnc),
      unlocked,
      shareExpiresAt: doc.shareExpiresAt,
    };
  });

  app.post(`${bp}/api/doc-share/:shareCode/verify`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const parsed = verifySharePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '请输入访问密码' });
    }

    const doc = db.select().from(documents).where(eq(documents.shareCode, shareCode)).get();
    if (!doc || !doc.shareEnabled) {
      return reply.code(404).send({ error: '分享链接不存在或已关闭' });
    }
    if (isShareExpired(doc.shareExpiresAt)) {
      return reply.code(410).send({ error: '分享链接已过期' });
    }

    if (doc.sharePasswordEnc) {
      const expected = decryptSecret(doc.sharePasswordEnc, config.jwtSecret);
      if (!expected || parsed.data.password !== expected) {
        return reply.code(401).send({ error: '访问密码不正确' });
      }
    }

    const unlockToken = await signDocShareUnlockToken(
      { documentId: doc.id, shareVersion: doc.shareVersion },
      config.jwtSecret,
    );
    reply.setCookie(`${DOC_SHARE_COOKIE_PREFIX}${doc.id}`, unlockToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction && process.env.COOKIE_SECURE !== 'false',
      path: bp || '/',
      maxAge: 24 * 60 * 60,
    });

    return { ok: true };
  });

  app.get(`${bp}/api/doc-share/:shareCode/detail`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const doc = db.select().from(documents).where(eq(documents.shareCode, shareCode)).get();
    if (!doc || !doc.shareEnabled) {
      return reply.code(404).send({ error: '分享链接不存在或已关闭' });
    }
    if (isShareExpired(doc.shareExpiresAt)) {
      return reply.code(410).send({ error: '分享链接已过期' });
    }
    if (!(await isDocShareUnlocked(request, doc, config))) {
      return reply.code(401).send({ error: '需要密码验证后才能查看该文档' });
    }

    recordDocumentVisit(db, {
      documentId: doc.id,
      visitorKey: getVisitorKey(request, null),
      userId: null,
      source: 'share',
    });

    const docItem = loadDocumentItemById(db, doc.id)!;
    const detail: DocumentDetailResponse = {
      document: docItem,
      canManage: false,
      revisions: [],
      activeRevisionId: null,
      activeRevisionNumber: doc.currentRevisionNumber,
      activeFileName: doc.fileName,
      activeFormat: doc.format as DocumentFileFormat,
      activeVersion: doc.version,
      activeSizeBytes: doc.sizeBytes,
      activeUpdatedAt: doc.updatedAt,
      hasPdfPreview: Boolean(doc.hasPdfPreview),
      textContent: doc.textContent,
      rawFileUrl: `${bp}/api/doc-share/${shareCode}/file`,
      pdfPreviewUrl: doc.hasPdfPreview ? `${bp}/api/doc-share/${shareCode}/pdf` : null,
      downloadUrl: `${bp}/api/doc-share/${shareCode}/file?download=1`,
      libreOfficeAvailable: isLibreOfficeAvailable(),
    };
    return detail;
  });

  app.get(`${bp}/api/doc-share/:shareCode/file`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const q = request.query as Record<string, string | undefined>;
    const doc = db.select().from(documents).where(eq(documents.shareCode, shareCode)).get();
    if (!doc || !doc.shareEnabled || isShareExpired(doc.shareExpiresAt)) {
      return reply.code(404).send({ error: '分享链接无效或已过期' });
    }
    if (!(await isDocShareUnlocked(request, doc, config))) {
      return reply.code(401).send({ error: '未通过访问验证' });
    }

    const filePath = getDocumentSourceFilePath(
      config.dataDir,
      doc.id,
      doc.format as DocumentFileFormat,
      null,
    );
    if (!fs.existsSync(filePath)) {
      return reply.code(404).send({ error: '文档源文件不存在' });
    }
    return sendFileStream(reply, filePath, doc.mimeType, doc.fileName, q.download === '1');
  });

  app.get(`${bp}/api/doc-share/:shareCode/pdf`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const doc = db.select().from(documents).where(eq(documents.shareCode, shareCode)).get();
    if (!doc || !doc.shareEnabled || isShareExpired(doc.shareExpiresAt)) {
      return reply.code(404).send({ error: '分享链接无效或已过期' });
    }
    if (!(await isDocShareUnlocked(request, doc, config))) {
      return reply.code(401).send({ error: '未通过访问验证' });
    }

    const pdfPath = getDocumentPdfFilePath(config.dataDir, doc.id, null);
    if (!fs.existsSync(pdfPath)) {
      return reply.code(404).send({ error: '暂无 PDF 预览' });
    }
    return sendFileStream(reply, pdfPath, 'application/pdf', `${doc.name}.pdf`, false);
  });
}
