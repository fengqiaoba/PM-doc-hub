import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyRequest } from 'fastify';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import mime from 'mime-types';
import {
  MAX_DOCUMENT_UPLOAD_BYTES,
  resolveDocumentFormat,
  type ActivityType,
  type DocumentFileFormat,
  type DocumentItem,
  type DocumentPreviewMeta,
  type DocumentRevisionItem,
  type RevisionAction,
  type UserSummary,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  activityEvents,
  departments,
  documentGroups,
  documentRevisions,
  documentVisits,
  documents,
  projects,
  users,
} from '../db/schema.js';
import { generateShareCode } from '../security/crypto.js';
import { removeDirectorySafe } from '../storage/disk.js';
import {
  getDocumentCurrentDir,
  getDocumentRevisionDir,
  getDocumentRootDir,
} from '../storage/paths.js';
import { parseAndPrepareDocumentPreview } from './document-parser.js';
import { todayDateString } from './project-service.js';

function parsePreviewMeta(raw: string | null | undefined): DocumentPreviewMeta | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DocumentPreviewMeta;
  } catch {
    return null;
  }
}

export function mapDocumentRow(row: {
  id: string;
  ownerId: string;
  ownerName: string | null;
  ownerUsername: string | null;
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  name: string;
  description: string;
  fileName: string;
  format: string;
  mimeType: string;
  version: string;
  sizeBytes: number;
  currentRevisionNumber: number;
  previewExcerpt: string;
  previewMetaJson: string;
  hasPdfPreview: boolean;
  shareEnabled: boolean;
  shareCode: string;
  sharePasswordEnc: string | null;
  shareExpiresAt: string | null;
  shareVersion: number;
  syncKey: string | null;
  pv: number;
  uv: number;
  createdAt: string;
  updatedAt: string;
}): DocumentItem {
  return {
    id: row.id,
    ownerId: row.ownerId,
    ownerName: row.ownerName ?? '未知用户',
    ownerUsername: row.ownerUsername ?? '',
    departmentId: row.departmentId,
    departmentName: row.departmentName ?? null,
    groupId: row.groupId,
    groupName: row.groupName ?? null,
    name: row.name,
    description: row.description,
    fileName: row.fileName,
    format: row.format as DocumentFileFormat,
    mimeType: row.mimeType,
    version: row.version,
    sizeBytes: row.sizeBytes,
    currentRevisionNumber: row.currentRevisionNumber,
    previewExcerpt: row.previewExcerpt,
    previewMeta: parsePreviewMeta(row.previewMetaJson),
    hasPdfPreview: Boolean(row.hasPdfPreview),
    shareEnabled: Boolean(row.shareEnabled),
    shareCode: row.shareCode,
    shareHasPassword: Boolean(row.sharePasswordEnc),
    shareExpiresAt: row.shareExpiresAt,
    shareVersion: row.shareVersion,
    syncKey: row.syncKey ?? null,
    pv: row.pv,
    uv: row.uv,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function loadDocumentItemById(db: AppDatabase, documentId: string): DocumentItem | null {
  const row = db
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
    .where(eq(documents.id, documentId))
    .get();

  if (!row) return null;
  return mapDocumentRow(row);
}

export function listDocumentRevisions(
  db: AppDatabase,
  documentId: string,
): DocumentRevisionItem[] {
  const rows = db
    .select()
    .from(documentRevisions)
    .where(eq(documentRevisions.documentId, documentId))
    .orderBy(desc(documentRevisions.revisionNumber))
    .all();

  return rows.map((r) => ({
    id: r.id,
    documentId: r.documentId,
    revisionNumber: r.revisionNumber,
    action: r.action as RevisionAction,
    restoredFromRevisionId: r.restoredFromRevisionId,
    restoredFromRevisionNumber: r.restoredFromRevisionNumber,
    operatorId: r.operatorId,
    operatorName: r.operatorName,
    note: r.note,
    fileName: r.fileName,
    format: r.format as DocumentFileFormat,
    version: r.version,
    sizeBytes: r.sizeBytes,
    hasPdfPreview: Boolean(r.hasPdfPreview),
    createdAt: r.createdAt,
  }));
}

export interface ParsedDocumentMultipart {
  fields: Record<string, string>;
  file: {
    fileName: string;
    format: DocumentFileFormat;
    mimeType: string;
    buffer: Buffer;
  } | null;
}

export async function parseDocumentMultipart(
  request: FastifyRequest,
): Promise<ParsedDocumentMultipart> {
  const fields: Record<string, string> = {};
  let uploadedFile: ParsedDocumentMultipart['file'] = null;

  const parts = request.parts();
  for await (const part of parts) {
    if (part.type === 'field') {
      fields[part.fieldname] = typeof part.value === 'string' ? part.value : String(part.value ?? '');
    } else if (part.type === 'file') {
      const buffer = await part.toBuffer();
      if (part.fieldname === 'file') {
        if (buffer.length > MAX_DOCUMENT_UPLOAD_BYTES) {
          throw new Error(
            `文档文件超出大小限制（最大 ${Math.round(MAX_DOCUMENT_UPLOAD_BYTES / 1024 / 1024)} MB）`,
          );
        }
        const rawName = path.basename(part.filename || 'document');
        const format = resolveDocumentFormat(rawName);
        if (!format) {
          throw new Error(
            '不支持的文档格式，仅支持 .md、.markdown、.txt、.doc、.docx、.ppt、.pptx、.xls、.xlsx',
          );
        }
        const detectedMime =
          mime.lookup(rawName) || part.mimetype || 'application/octet-stream';
        uploadedFile = {
          fileName: rawName,
          format,
          mimeType: typeof detectedMime === 'string' ? detectedMime : 'application/octet-stream',
          buffer,
        };
      }
    }
  }

  return { fields, file: uploadedFile };
}

function checkUserStorageQuota(
  db: AppDatabase,
  ownerId: string,
  additionalBytes: number,
  excludeDocumentId?: string,
): void {
  const userRow = db
    .select({ quotaBytes: users.quotaBytes })
    .from(users)
    .where(eq(users.id, ownerId))
    .get();
  const quotaBytes = userRow?.quotaBytes ?? 500 * 1024 * 1024;

  const projectUsage = db
    .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
    .from(projects)
    .where(eq(projects.ownerId, ownerId))
    .get();

  const docUsage = db
    .select({ total: sql<number>`COALESCE(SUM(${documents.sizeBytes}), 0)` })
    .from(documents)
    .where(
      excludeDocumentId
        ? and(eq(documents.ownerId, ownerId), ne(documents.id, excludeDocumentId))
        : eq(documents.ownerId, ownerId),
    )
    .get();

  const usedBytes = Number(projectUsage?.total ?? 0) + Number(docUsage?.total ?? 0);
  if (usedBytes + additionalBytes > quotaBytes) {
    throw new Error('已超出个人存储空间配额，请清理旧文件或联系管理员调整配额');
  }
}

function recordDocumentActivity(
  db: AppDatabase,
  type: ActivityType,
  documentId: string,
  documentName: string,
  actor: { id: string; displayName: string },
): void {
  db.insert(activityEvents)
    .values({
      id: crypto.randomUUID(),
      type,
      projectId: documentId,
      projectName: documentName,
      actorId: actor.id,
      actorName: actor.displayName,
      eventDate: todayDateString(),
      createdAt: new Date().toISOString(),
    })
    .run();
}

export function getDocumentSourceFilePath(
  dataDir: string,
  documentId: string,
  format: DocumentFileFormat,
  revisionId?: string | null,
): string {
  const dir = revisionId
    ? getDocumentRevisionDir(dataDir, documentId, revisionId)
    : getDocumentCurrentDir(dataDir, documentId);
  return path.join(dir, `source.${format}`);
}

export function getDocumentPdfFilePath(
  dataDir: string,
  documentId: string,
  revisionId?: string | null,
): string {
  const dir = revisionId
    ? getDocumentRevisionDir(dataDir, documentId, revisionId)
    : getDocumentCurrentDir(dataDir, documentId);
  return path.join(dir, 'preview.pdf');
}

function clearDirectoryFiles(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  }
}

function deriveDefaultDocumentName(fileName: string): string {
  const ext = path.extname(fileName);
  const base = ext ? fileName.slice(0, -ext.length) : fileName;
  return base.trim() || fileName;
}

export async function createDocumentWithInitialRevision(
  db: AppDatabase,
  config: AppConfig,
  user: UserSummary,
  input: {
    name?: string;
    description?: string;
    groupId?: string | null;
    version?: string;
    note?: string;
    syncKey?: string | null;
    file: NonNullable<ParsedDocumentMultipart['file']>;
  },
): Promise<DocumentItem> {
  const sizeBytes = input.file.buffer.length;
  checkUserStorageQuota(db, user.id, sizeBytes);

  const name = (input.name || '').trim() || deriveDefaultDocumentName(input.file.fileName);
  const description = (input.description || '').trim().slice(0, 1000);
  const version = (input.version || '').trim().slice(0, 32) || 'v1.0';
  const note = (input.note || '').trim().slice(0, 200) || '首次上传文档';

  let validGroupId: string | null = null;
  if (input.groupId) {
    const grp = db
      .select({ id: documentGroups.id })
      .from(documentGroups)
      .where(and(eq(documentGroups.id, input.groupId), eq(documentGroups.userId, user.id)))
      .get();
    if (!grp) {
      throw new Error('指定的文档分组不存在');
    }
    validGroupId = grp.id;
  }

  const documentId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();

  const currentDir = getDocumentCurrentDir(config.dataDir, documentId);
  const revisionDir = getDocumentRevisionDir(config.dataDir, documentId, revisionId);
  fs.mkdirSync(currentDir, { recursive: true });
  fs.mkdirSync(revisionDir, { recursive: true });

  const currentSourcePath = path.join(currentDir, `source.${input.file.format}`);
  const revisionSourcePath = path.join(revisionDir, `source.${input.file.format}`);

  try {
    fs.writeFileSync(currentSourcePath, input.file.buffer);
    fs.writeFileSync(revisionSourcePath, input.file.buffer);

    const parsed = await parseAndPrepareDocumentPreview({
      format: input.file.format,
      buffer: input.file.buffer,
      sourceFilePath: currentSourcePath,
      outputDir: currentDir,
    });

    const currentPdf = path.join(currentDir, 'preview.pdf');
    if (parsed.hasPdfPreview && fs.existsSync(currentPdf)) {
      fs.copyFileSync(currentPdf, path.join(revisionDir, 'preview.pdf'));
    }

    const previewMetaJson = JSON.stringify(parsed.previewMeta);

    db.insert(documents)
      .values({
        id: documentId,
        ownerId: user.id,
        departmentId: user.departmentId,
        groupId: validGroupId,
        name,
        description,
        fileName: input.file.fileName,
        format: input.file.format,
        mimeType: input.file.mimeType,
        version,
        sizeBytes,
        currentRevisionNumber: 1,
        previewExcerpt: parsed.previewExcerpt,
        previewMetaJson,
        textContent: parsed.textContent,
        hasPdfPreview: parsed.hasPdfPreview,
        shareEnabled: false,
        shareCode: generateShareCode(),
        sharePasswordEnc: null,
        shareExpiresAt: null,
        shareVersion: 1,
        syncKey: input.syncKey ?? null,
        pv: 0,
        uv: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(documentRevisions)
      .values({
        id: revisionId,
        documentId,
        revisionNumber: 1,
        action: 'create',
        restoredFromRevisionId: null,
        restoredFromRevisionNumber: null,
        operatorId: user.id,
        operatorName: user.displayName,
        note,
        fileName: input.file.fileName,
        format: input.file.format,
        mimeType: input.file.mimeType,
        version,
        sizeBytes,
        previewExcerpt: parsed.previewExcerpt,
        previewMetaJson,
        textContent: parsed.textContent,
        hasPdfPreview: parsed.hasPdfPreview,
        createdAt: now,
      })
      .run();

    recordDocumentActivity(db, 'document_create', documentId, name, {
      id: user.id,
      displayName: user.displayName,
    });

    return loadDocumentItemById(db, documentId)!;
  } catch (err) {
    removeDirectorySafe(getDocumentRootDir(config.dataDir, documentId));
    throw err;
  }
}

export async function updateDocumentWithNewRevision(
  db: AppDatabase,
  config: AppConfig,
  operator: UserSummary,
  documentId: string,
  input: {
    name?: string;
    description?: string;
    groupId?: string | null;
    version?: string;
    note?: string;
    syncKey?: string | null;
    file: NonNullable<ParsedDocumentMultipart['file']>;
  },
): Promise<DocumentItem> {
  const existing = db.select().from(documents).where(eq(documents.id, documentId)).get();
  if (!existing) {
    throw new Error('文档不存在');
  }

  const sizeBytes = input.file.buffer.length;
  checkUserStorageQuota(db, existing.ownerId, sizeBytes, existing.id);

  let nextGroupId = existing.groupId;
  if (input.groupId !== undefined) {
    if (!input.groupId) {
      nextGroupId = null;
    } else {
      const grp = db
        .select({ id: documentGroups.id })
        .from(documentGroups)
        .where(and(eq(documentGroups.id, input.groupId), eq(documentGroups.userId, existing.ownerId)))
        .get();
      if (!grp) {
        throw new Error('指定的文档分组不存在');
      }
      nextGroupId = grp.id;
    }
  }

  const nextName = (input.name ?? '').trim() || existing.name;
  const nextDescription =
    input.description !== undefined ? input.description.trim().slice(0, 1000) : existing.description;
  const nextRevNumber = existing.currentRevisionNumber + 1;
  const nextVersion = (input.version || '').trim().slice(0, 32) || `v1.${nextRevNumber - 1}`;
  const note = (input.note || '').trim().slice(0, 200) || `更新文档（R${nextRevNumber}）`;

  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();

  const currentDir = getDocumentCurrentDir(config.dataDir, documentId);
  const revisionDir = getDocumentRevisionDir(config.dataDir, documentId, revisionId);
  fs.mkdirSync(revisionDir, { recursive: true });
  fs.mkdirSync(currentDir, { recursive: true });

  const revisionSourcePath = path.join(revisionDir, `source.${input.file.format}`);
  fs.writeFileSync(revisionSourcePath, input.file.buffer);

  const parsed = await parseAndPrepareDocumentPreview({
    format: input.file.format,
    buffer: input.file.buffer,
    sourceFilePath: revisionSourcePath,
    outputDir: revisionDir,
  });

  // Atomically replace current/ files
  clearDirectoryFiles(currentDir);
  fs.copyFileSync(revisionSourcePath, path.join(currentDir, `source.${input.file.format}`));
  const revPdf = path.join(revisionDir, 'preview.pdf');
  if (parsed.hasPdfPreview && fs.existsSync(revPdf)) {
    fs.copyFileSync(revPdf, path.join(currentDir, 'preview.pdf'));
  }

  const previewMetaJson = JSON.stringify(parsed.previewMeta);

  db.update(documents)
    .set({
      name: nextName,
      description: nextDescription,
      groupId: nextGroupId,
      fileName: input.file.fileName,
      format: input.file.format,
      mimeType: input.file.mimeType,
      version: nextVersion,
      sizeBytes,
      currentRevisionNumber: nextRevNumber,
      previewExcerpt: parsed.previewExcerpt,
      previewMetaJson,
      textContent: parsed.textContent,
      hasPdfPreview: parsed.hasPdfPreview,
      updatedAt: now,
    })
    .where(eq(documents.id, documentId))
    .run();

  db.insert(documentRevisions)
    .values({
      id: revisionId,
      documentId,
      revisionNumber: nextRevNumber,
      action: 'update',
      restoredFromRevisionId: null,
      restoredFromRevisionNumber: null,
      operatorId: operator.id,
      operatorName: operator.displayName,
      note,
      fileName: input.file.fileName,
      format: input.file.format,
      mimeType: input.file.mimeType,
      version: nextVersion,
      sizeBytes,
      previewExcerpt: parsed.previewExcerpt,
      previewMetaJson,
      textContent: parsed.textContent,
      hasPdfPreview: parsed.hasPdfPreview,
      createdAt: now,
    })
    .run();

  recordDocumentActivity(db, 'document_update', documentId, nextName, {
    id: operator.id,
    displayName: operator.displayName,
  });

  return loadDocumentItemById(db, documentId)!;
}

export function restoreDocumentRevision(
  db: AppDatabase,
  config: AppConfig,
  operator: UserSummary,
  documentId: string,
  targetRevisionId: string,
  note?: string,
): DocumentItem {
  const existing = db.select().from(documents).where(eq(documents.id, documentId)).get();
  if (!existing) throw new Error('文档不存在');

  const targetRev = db
    .select()
    .from(documentRevisions)
    .where(and(eq(documentRevisions.id, targetRevisionId), eq(documentRevisions.documentId, documentId)))
    .get();
  if (!targetRev) throw new Error('目标历史版本不存在');

  const targetSourcePath = getDocumentSourceFilePath(
    config.dataDir,
    documentId,
    targetRev.format as DocumentFileFormat,
    targetRev.id,
  );
  if (!fs.existsSync(targetSourcePath)) {
    throw new Error('历史版本文件已缺失，无法恢复');
  }

  checkUserStorageQuota(db, existing.ownerId, targetRev.sizeBytes, existing.id);

  const nextRevNumber = existing.currentRevisionNumber + 1;
  const newRevisionId = crypto.randomUUID();
  const now = new Date().toISOString();

  const currentDir = getDocumentCurrentDir(config.dataDir, documentId);
  const newRevisionDir = getDocumentRevisionDir(config.dataDir, documentId, newRevisionId);
  fs.mkdirSync(currentDir, { recursive: true });
  fs.mkdirSync(newRevisionDir, { recursive: true });

  const newRevSource = path.join(newRevisionDir, `source.${targetRev.format}`);
  fs.copyFileSync(targetSourcePath, newRevSource);

  clearDirectoryFiles(currentDir);
  fs.copyFileSync(targetSourcePath, path.join(currentDir, `source.${targetRev.format}`));

  const targetPdf = getDocumentPdfFilePath(config.dataDir, documentId, targetRev.id);
  const hasPdfPreview = Boolean(targetRev.hasPdfPreview) && fs.existsSync(targetPdf);
  if (hasPdfPreview) {
    fs.copyFileSync(targetPdf, path.join(newRevisionDir, 'preview.pdf'));
    fs.copyFileSync(targetPdf, path.join(currentDir, 'preview.pdf'));
  }

  const restoreNote =
    (note || '').trim().slice(0, 200) || `恢复至历史版本 R${targetRev.revisionNumber}`;

  db.update(documents)
    .set({
      fileName: targetRev.fileName,
      format: targetRev.format,
      mimeType: targetRev.mimeType,
      version: targetRev.version || existing.version,
      sizeBytes: targetRev.sizeBytes,
      currentRevisionNumber: nextRevNumber,
      previewExcerpt: targetRev.previewExcerpt,
      previewMetaJson: targetRev.previewMetaJson,
      textContent: targetRev.textContent,
      hasPdfPreview,
      updatedAt: now,
    })
    .where(eq(documents.id, documentId))
    .run();

  db.insert(documentRevisions)
    .values({
      id: newRevisionId,
      documentId,
      revisionNumber: nextRevNumber,
      action: 'restore',
      restoredFromRevisionId: targetRev.id,
      restoredFromRevisionNumber: targetRev.revisionNumber,
      operatorId: operator.id,
      operatorName: operator.displayName,
      note: restoreNote,
      fileName: targetRev.fileName,
      format: targetRev.format,
      mimeType: targetRev.mimeType,
      version: targetRev.version,
      sizeBytes: targetRev.sizeBytes,
      previewExcerpt: targetRev.previewExcerpt,
      previewMetaJson: targetRev.previewMetaJson,
      textContent: targetRev.textContent,
      hasPdfPreview,
      createdAt: now,
    })
    .run();

  recordDocumentActivity(db, 'document_restore', documentId, existing.name, {
    id: operator.id,
    displayName: operator.displayName,
  });

  return loadDocumentItemById(db, documentId)!;
}

export function deleteDocumentCompletely(
  db: AppDatabase,
  config: AppConfig,
  operator: UserSummary,
  documentId: string,
): void {
  const existing = db.select().from(documents).where(eq(documents.id, documentId)).get();
  if (!existing) throw new Error('文档不存在');

  db.delete(documents).where(eq(documents.id, documentId)).run();
  removeDirectorySafe(getDocumentRootDir(config.dataDir, documentId));

  recordDocumentActivity(db, 'document_delete', documentId, existing.name, {
    id: operator.id,
    displayName: operator.displayName,
  });
}

export function recordDocumentVisit(
  db: AppDatabase,
  params: {
    documentId: string;
    visitorKey: string;
    userId: string | null;
    source: 'workspace' | 'share' | 'revision';
  },
): void {
  const visitDate = todayDateString();
  const existed = db
    .select({ id: documentVisits.id })
    .from(documentVisits)
    .where(
      and(
        eq(documentVisits.documentId, params.documentId),
        eq(documentVisits.visitorKey, params.visitorKey),
      ),
    )
    .limit(1)
    .get();

  db.insert(documentVisits)
    .values({
      id: crypto.randomUUID(),
      documentId: params.documentId,
      visitorKey: params.visitorKey,
      userId: params.userId,
      source: params.source,
      visitDate,
      createdAt: new Date().toISOString(),
    })
    .run();

  if (existed) {
    db.update(documents)
      .set({ pv: sql`${documents.pv} + 1` })
      .where(eq(documents.id, params.documentId))
      .run();
  } else {
    db.update(documents)
      .set({
        pv: sql`${documents.pv} + 1`,
        uv: sql`${documents.uv} + 1`,
      })
      .where(eq(documents.id, params.documentId))
      .run();
  }
}
