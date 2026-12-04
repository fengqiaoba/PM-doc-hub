import crypto from 'node:crypto';
import fs from 'node:fs';
import type { FastifyRequest } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  MAX_MARKDOWN_BYTES,
  MAX_PROTOTYPE_UPLOAD_BYTES,
  type ActivityType,
  type PreviewStatus,
  type ProjectItem,
  type ProjectVisibility,
  type RevisionAction,
  type UserSummary,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import {
  activityEvents,
  categories,
  departments,
  projectRevisions,
  projectVisits,
  projects,
  prototypeGroups,
  users,
} from '../db/schema.js';
import type { PreviewCaptureQueue } from '../preview/queue.js';
import { generateShareCode } from '../security/crypto.js';
import {
  extractFilesFromArchiveBuffer,
  prepareVirtualFilesFromFolderUpload,
  writePrototypeFilesToDir,
  type VirtualFile,
} from '../storage/archive.js';
import {
  copyDirectoryRecursive,
  getDirectorySizeBytes,
  removeDirectorySafe,
} from '../storage/disk.js';
import {
  getPreviewFilePath,
  getProjectCurrentDir,
  getProjectRevisionDir,
  getProjectRootDir,
} from '../storage/paths.js';

export function todayDateString(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function mapProjectRow(row: {
  id: string;
  ownerId: string;
  ownerName: string | null;
  ownerUsername: string | null;
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string;
  visibility: string;
  entryFile: string;
  prototypeFileName: string;
  prdFileName: string;
  changelogFileName: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  prdContent: string;
  changelogContent: string;
  sizeBytes: number;
  currentRevisionNumber: number;
  previewStatus: string;
  previewUpdatedAt: string | null;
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
}): ProjectItem {
  return {
    id: row.id,
    ownerId: row.ownerId,
    ownerName: row.ownerName ?? '未知用户',
    ownerUsername: row.ownerUsername ?? '',
    departmentId: row.departmentId,
    departmentName: row.departmentName ?? null,
    groupId: row.groupId,
    groupName: row.groupName ?? null,
    categoryId: row.categoryId,
    categoryName: row.categoryName ?? null,
    name: row.name,
    description: row.description,
    visibility: row.visibility as ProjectVisibility,
    entryFile: row.entryFile,
    prototypeFileName: row.prototypeFileName || row.entryFile,
    prdFileName: row.prdFileName || (row.prdContent.trim().length > 0 ? '需求说明书.md' : ''),
    changelogFileName:
      row.changelogFileName || (row.changelogContent.trim().length > 0 ? '迭代记录.md' : ''),
    prototypeVersion: row.prototypeVersion,
    prdVersion: row.prdVersion,
    changelogVersion: row.changelogVersion,
    hasPrd: row.prdContent.trim().length > 0,
    hasChangelog: row.changelogContent.trim().length > 0,
    sizeBytes: row.sizeBytes,
    currentRevisionNumber: row.currentRevisionNumber,
    previewStatus: row.previewStatus as PreviewStatus,
    previewUpdatedAt: row.previewUpdatedAt,
    shareEnabled: Boolean(row.shareEnabled),
    shareCode: row.shareCode,
    shareHasPassword: Boolean(row.sharePasswordEnc),
    shareExpiresAt: row.shareExpiresAt,
    shareVersion: row.shareVersion,
    syncKey: row.syncKey,
    pv: row.pv,
    uv: row.uv,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function loadProjectItemById(db: AppDatabase, projectId: string): ProjectItem | null {
  const row = db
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
    .where(eq(projects.id, projectId))
    .get();

  if (!row) return null;
  return mapProjectRow(row);
}

export interface ParsedProjectUpload {
  fields: Record<string, string>;
  prototypeArchive?: { fileName: string; buffer: Buffer };
  prototypeFolderFiles: Array<{ relativePath: string; buffer: Buffer }>;
  prototypeFileName?: string;
  prdMarkdown?: string;
  prdFileName?: string;
  changelogMarkdown?: string;
  changelogFileName?: string;
}

export async function parseProjectMultipart(request: FastifyRequest): Promise<ParsedProjectUpload> {
  const fields: Record<string, string> = {};
  let prototypeArchive: { fileName: string; buffer: Buffer } | undefined;
  const folderBuffers: Array<{ fileName: string; buffer: Buffer }> = [];
  let prdMarkdown: string | undefined;
  let prdFileName: string | undefined;
  let changelogMarkdown: string | undefined;
  let changelogFileName: string | undefined;
  let totalProtoBytes = 0;

  for await (const part of request.parts()) {
    if (part.type === 'field') {
      fields[part.fieldname] = typeof part.value === 'string' ? part.value : String(part.value ?? '');
      continue;
    }

    const buf = await part.toBuffer();

    if (part.fieldname === 'prototype') {
      totalProtoBytes += buf.length;
      if (totalProtoBytes > MAX_PROTOTYPE_UPLOAD_BYTES) {
        throw new Error('原型文件体积超出 200 MB 上限');
      }
      prototypeArchive = { fileName: part.filename || 'index.html', buffer: buf };
    } else if (part.fieldname === 'prototypeFiles') {
      totalProtoBytes += buf.length;
      if (totalProtoBytes > MAX_PROTOTYPE_UPLOAD_BYTES) {
        throw new Error('原型文件夹体积超出 200 MB 上限');
      }
      folderBuffers.push({ fileName: part.filename || 'file', buffer: buf });
    } else if (part.fieldname === 'prdFile') {
      if (buf.length > MAX_MARKDOWN_BYTES) {
        throw new Error('需求说明书文件超出 5 MB 上限');
      }
      if (!/\.(md|markdown)$/i.test(part.filename || '')) {
        throw new Error('需求说明书仅支持 UTF-8 格式的 .md 或 .markdown 文件');
      }
      prdMarkdown = buf.toString('utf8');
      prdFileName = part.filename || '需求说明书.md';
    } else if (part.fieldname === 'changelogFile') {
      if (buf.length > MAX_MARKDOWN_BYTES) {
        throw new Error('迭代记录文件超出 5 MB 上限');
      }
      if (!/\.(md|markdown)$/i.test(part.filename || '')) {
        throw new Error('迭代记录仅支持 UTF-8 格式的 .md 或 .markdown 文件');
      }
      changelogMarkdown = buf.toString('utf8');
      changelogFileName = part.filename || '迭代记录.md';
    }
  }

  // Inline markdown fields also supported (e.g. from CLI or JSON-assisted forms)
  if (prdMarkdown === undefined && typeof fields.prdContent === 'string' && fields.prdContent.length > 0) {
    if (Buffer.byteLength(fields.prdContent, 'utf8') > MAX_MARKDOWN_BYTES) {
      throw new Error('需求说明书内容超出 5 MB 上限');
    }
    prdMarkdown = fields.prdContent;
    prdFileName = fields.prdFileName?.trim() || '需求说明书.md';
  }
  if (
    changelogMarkdown === undefined &&
    typeof fields.changelogContent === 'string' &&
    fields.changelogContent.length > 0
  ) {
    if (Buffer.byteLength(fields.changelogContent, 'utf8') > MAX_MARKDOWN_BYTES) {
      throw new Error('迭代记录内容超出 5 MB 上限');
    }
    changelogMarkdown = fields.changelogContent;
    changelogFileName = fields.changelogFileName?.trim() || '迭代记录.md';
  }

  let relativePaths: string[] = [];
  if (fields.prototypePaths) {
    try {
      const parsed = JSON.parse(fields.prototypePaths);
      if (Array.isArray(parsed)) {
        relativePaths = parsed.map((p) => String(p));
      }
    } catch {
      // ignore malformed manifest
    }
  }

  const prototypeFolderFiles = folderBuffers.map((item, idx) => ({
    relativePath: relativePaths[idx] || item.fileName,
    buffer: item.buffer,
  }));

  let prototypeFileName: string | undefined;
  if (prototypeArchive) {
    prototypeFileName = prototypeArchive.fileName;
  } else if (prototypeFolderFiles.length > 0) {
    const firstPath = prototypeFolderFiles[0]?.relativePath || '';
    prototypeFileName = firstPath.includes('/') ? firstPath.split('/')[0]! : firstPath;
  }

  return {
    fields,
    prototypeArchive,
    prototypeFolderFiles,
    prototypeFileName,
    prdMarkdown,
    prdFileName,
    changelogMarkdown,
    changelogFileName,
  };
}

export async function resolveVirtualPrototypeFiles(
  upload: ParsedProjectUpload,
): Promise<VirtualFile[] | null> {
  if (upload.prototypeFolderFiles.length > 0) {
    return prepareVirtualFilesFromFolderUpload(upload.prototypeFolderFiles);
  }
  if (upload.prototypeArchive) {
    return extractFilesFromArchiveBuffer(
      upload.prototypeArchive.fileName,
      upload.prototypeArchive.buffer,
    );
  }
  return null;
}

export function getUserUsedBytes(db: AppDatabase, userId: string): number {
  const row = db
    .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
    .from(projects)
    .where(eq(projects.ownerId, userId))
    .get();
  return Number(row?.total ?? 0);
}

export function assertQuotaAvailable(
  db: AppDatabase,
  ownerId: string,
  additionalBytes: number,
): void {
  const userRow = db
    .select({ quotaBytes: users.quotaBytes })
    .from(users)
    .where(eq(users.id, ownerId))
    .get();
  if (!userRow) return;
  const used = getUserUsedBytes(db, ownerId);
  if (used + additionalBytes > userRow.quotaBytes) {
    const quotaMb = Math.round(userRow.quotaBytes / (1024 * 1024));
    throw new Error(`超出个人存储配额限制（上限 ${quotaMb} MB），请清理旧项目或联系管理员扩容`);
  }
}

export function recordActivity(
  db: AppDatabase,
  type: ActivityType,
  projectId: string | null,
  projectName: string,
  actor: Pick<UserSummary, 'id' | 'displayName'>,
): void {
  db.insert(activityEvents)
    .values({
      id: crypto.randomUUID(),
      type,
      projectId,
      projectName,
      actorId: actor.id,
      actorName: actor.displayName,
      eventDate: todayDateString(),
      createdAt: new Date().toISOString(),
    })
    .run();
}

export function recordProjectVisit(
  db: AppDatabase,
  projectId: string,
  visitorKey: string,
  userId: string | null,
  source: 'workspace' | 'share' | 'revision',
): void {
  const now = new Date().toISOString();
  const visitDate = todayDateString();

  const existingVisitor = db
    .select({ id: projectVisits.id })
    .from(projectVisits)
    .where(and(eq(projectVisits.projectId, projectId), eq(projectVisits.visitorKey, visitorKey)))
    .limit(1)
    .get();

  db.insert(projectVisits)
    .values({
      id: crypto.randomUUID(),
      projectId,
      visitorKey,
      userId,
      source,
      visitDate,
      createdAt: now,
    })
    .run();

  if (existingVisitor) {
    db.update(projects)
      .set({ pv: sql`${projects.pv} + 1` })
      .where(eq(projects.id, projectId))
      .run();
  } else {
    db.update(projects)
      .set({
        pv: sql`${projects.pv} + 1`,
        uv: sql`${projects.uv} + 1`,
      })
      .where(eq(projects.id, projectId))
      .run();
  }
}

export interface CreateProjectOptions {
  owner: UserSummary;
  name: string;
  description: string;
  visibility: ProjectVisibility;
  groupId: string | null;
  categoryId: string | null;
  prototypeFileName?: string;
  prdFileName?: string;
  changelogFileName?: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  prdContent: string;
  changelogContent: string;
  virtualFiles: VirtualFile[];
  note: string;
  syncKey?: string | null;
}

export function createProjectWithInitialRevision(
  db: AppDatabase,
  config: AppConfig,
  previewQueue: PreviewCaptureQueue,
  opts: CreateProjectOptions,
): ProjectItem {
  const estimatedBytes =
    opts.virtualFiles.reduce((sum, f) => sum + f.data.length, 0) * 2 +
    Buffer.byteLength(opts.prdContent, 'utf8') +
    Buffer.byteLength(opts.changelogContent, 'utf8');

  assertQuotaAvailable(db, opts.owner.id, estimatedBytes);

  const projectId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const currentDir = getProjectCurrentDir(config.dataDir, projectId);
  const revisionDir = getProjectRevisionDir(config.dataDir, projectId, revisionId);

  try {
    const extracted = writePrototypeFilesToDir(opts.virtualFiles, currentDir);
    copyDirectoryRecursive(currentDir, revisionDir);

    const projectRootSize =
      getDirectorySizeBytes(getProjectRootDir(config.dataDir, projectId)) +
      Buffer.byteLength(opts.prdContent, 'utf8') +
      Buffer.byteLength(opts.changelogContent, 'utf8');

    const shareCode = generateShareCode();

    db.insert(projects)
      .values({
        id: projectId,
        ownerId: opts.owner.id,
        departmentId: opts.owner.departmentId,
        groupId: opts.groupId,
        categoryId: opts.categoryId,
        name: opts.name,
        description: opts.description,
        visibility: opts.visibility,
        entryFile: extracted.entryFile,
        prototypeFileName: opts.prototypeFileName || extracted.entryFile,
        prdFileName: opts.prdContent ? (opts.prdFileName || '需求说明书.md') : '',
        changelogFileName: opts.changelogContent ? (opts.changelogFileName || '迭代记录.md') : '',
        prototypeVersion: opts.prototypeVersion || 'v1.0',
        prdVersion: opts.prdVersion || (opts.prdContent ? 'v1.0' : ''),
        changelogVersion: opts.changelogVersion || (opts.changelogContent ? 'v1.0' : ''),
        prdContent: opts.prdContent,
        changelogContent: opts.changelogContent,
        sizeBytes: projectRootSize,
        currentRevisionNumber: 1,
        previewStatus: 'queued',
        previewUpdatedAt: null,
        shareEnabled: false,
        shareCode,
        sharePasswordEnc: null,
        shareExpiresAt: null,
        shareVersion: 1,
        syncKey: opts.syncKey ?? null,
        pv: 0,
        uv: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(projectRevisions)
      .values({
        id: revisionId,
        projectId,
        revisionNumber: 1,
        action: 'create' satisfies RevisionAction,
        restoredFromRevisionId: null,
        restoredFromRevisionNumber: null,
        operatorId: opts.owner.id,
        operatorName: opts.owner.displayName,
        note: opts.note || '首次上传创建',
        entryFile: extracted.entryFile,
        prototypeFileName: opts.prototypeFileName || extracted.entryFile,
        prdFileName: opts.prdContent ? (opts.prdFileName || '需求说明书.md') : '',
        changelogFileName: opts.changelogContent ? (opts.changelogFileName || '迭代记录.md') : '',
        prototypeVersion: opts.prototypeVersion || 'v1.0',
        prdVersion: opts.prdVersion || (opts.prdContent ? 'v1.0' : ''),
        changelogVersion: opts.changelogVersion || (opts.changelogContent ? 'v1.0' : ''),
        prdContent: opts.prdContent,
        changelogContent: opts.changelogContent,
        hasPrototypeSnapshot: true,
        sizeBytes: extracted.totalBytes,
        createdAt: now,
      })
      .run();

    recordActivity(db, 'project_create', projectId, opts.name, opts.owner);
    previewQueue.enqueue(projectId, extracted.entryFile);

    return loadProjectItemById(db, projectId)!;
  } catch (err) {
    removeDirectorySafe(getProjectRootDir(config.dataDir, projectId));
    throw err;
  }
}

export interface UpdateProjectRevisionOptions {
  projectId: string;
  operator: UserSummary;
  name?: string;
  description?: string;
  visibility?: ProjectVisibility;
  groupId?: string | null;
  categoryId?: string | null;
  prototypeFileName?: string;
  prdFileName?: string;
  changelogFileName?: string;
  prototypeVersion?: string;
  prdVersion?: string;
  changelogVersion?: string;
  prdContent?: string;
  changelogContent?: string;
  removePrd?: boolean;
  removeChangelog?: boolean;
  virtualFiles?: VirtualFile[] | null;
  note?: string;
}

export function updateProjectWithNewRevision(
  db: AppDatabase,
  config: AppConfig,
  previewQueue: PreviewCaptureQueue,
  opts: UpdateProjectRevisionOptions,
): ProjectItem {
  const existing = db.select().from(projects).where(eq(projects.id, opts.projectId)).get();
  if (!existing) {
    throw new Error('项目不存在');
  }

  const extraProtoBytes = opts.virtualFiles
    ? opts.virtualFiles.reduce((sum, f) => sum + f.data.length, 0)
    : 0;
  if (extraProtoBytes > 0) {
    assertQuotaAvailable(db, existing.ownerId, extraProtoBytes);
  }

  const nextRevisionNumber = existing.currentRevisionNumber + 1;
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();

  const currentDir = getProjectCurrentDir(config.dataDir, existing.id);
  const revisionDir = getProjectRevisionDir(config.dataDir, existing.id, revisionId);

  let nextEntryFile = existing.entryFile;
  let snapshotBytes = 0;

  if (opts.virtualFiles && opts.virtualFiles.length > 0) {
    const extracted = writePrototypeFilesToDir(opts.virtualFiles, currentDir);
    nextEntryFile = extracted.entryFile;
    snapshotBytes = extracted.totalBytes;
    copyDirectoryRecursive(currentDir, revisionDir);
  } else if (fs.existsSync(currentDir)) {
    // Keep immutable snapshot of current prototype for this revision
    copyDirectoryRecursive(currentDir, revisionDir);
    snapshotBytes = getDirectorySizeBytes(revisionDir);
  }

  const nextName = opts.name !== undefined ? opts.name : existing.name;
  const nextDescription = opts.description !== undefined ? opts.description : existing.description;
  const nextVisibility = opts.visibility !== undefined ? opts.visibility : existing.visibility;
  const nextGroupId = opts.groupId !== undefined ? opts.groupId : existing.groupId;
  const nextCategoryId = opts.categoryId !== undefined ? opts.categoryId : existing.categoryId;
  const nextPrototypeVersion =
    opts.prototypeVersion !== undefined ? opts.prototypeVersion : existing.prototypeVersion;

  const isRemovingPrd = Boolean(opts.removePrd) && opts.prdContent === undefined;
  const isRemovingChangelog = Boolean(opts.removeChangelog) && opts.changelogContent === undefined;

  const nextPrdContent = isRemovingPrd
    ? ''
    : opts.prdContent !== undefined
      ? opts.prdContent
      : existing.prdContent;
  const nextChangelogContent = isRemovingChangelog
    ? ''
    : opts.changelogContent !== undefined
      ? opts.changelogContent
      : existing.changelogContent;
  const nextPrdVersion = isRemovingPrd
    ? ''
    : opts.prdVersion !== undefined
      ? opts.prdVersion
      : existing.prdVersion;
  const nextChangelogVersion = isRemovingChangelog
    ? ''
    : opts.changelogVersion !== undefined
      ? opts.changelogVersion
      : existing.changelogVersion;

  const nextPrototypeFileName =
    opts.virtualFiles && opts.virtualFiles.length > 0
      ? (opts.prototypeFileName || nextEntryFile)
      : existing.prototypeFileName || existing.entryFile;
  const nextPrdFileName = isRemovingPrd
    ? ''
    : opts.prdContent !== undefined
      ? (opts.prdFileName || existing.prdFileName || '需求说明书.md')
      : existing.prdFileName;
  const nextChangelogFileName = isRemovingChangelog
    ? ''
    : opts.changelogContent !== undefined
      ? (opts.changelogFileName || existing.changelogFileName || '迭代记录.md')
      : existing.changelogFileName;

  const totalSize =
    getDirectorySizeBytes(getProjectRootDir(config.dataDir, existing.id)) +
    Buffer.byteLength(nextPrdContent, 'utf8') +
    Buffer.byteLength(nextChangelogContent, 'utf8');

  db.update(projects)
    .set({
      name: nextName,
      description: nextDescription,
      visibility: nextVisibility,
      groupId: nextGroupId,
      categoryId: nextCategoryId,
      entryFile: nextEntryFile,
      prototypeFileName: nextPrototypeFileName,
      prdFileName: nextPrdFileName,
      changelogFileName: nextChangelogFileName,
      prototypeVersion: nextPrototypeVersion,
      prdVersion: nextPrdVersion,
      changelogVersion: nextChangelogVersion,
      prdContent: nextPrdContent,
      changelogContent: nextChangelogContent,
      sizeBytes: totalSize,
      currentRevisionNumber: nextRevisionNumber,
      updatedAt: now,
    })
    .where(eq(projects.id, existing.id))
    .run();

  db.insert(projectRevisions)
    .values({
      id: revisionId,
      projectId: existing.id,
      revisionNumber: nextRevisionNumber,
      action: 'update' satisfies RevisionAction,
      restoredFromRevisionId: null,
      restoredFromRevisionNumber: null,
      operatorId: opts.operator.id,
      operatorName: opts.operator.displayName,
      note: opts.note || '更新发布',
      entryFile: nextEntryFile,
      prototypeFileName: nextPrototypeFileName,
      prdFileName: nextPrdContent.trim() ? nextPrdFileName : '',
      changelogFileName: nextChangelogContent.trim() ? nextChangelogFileName : '',
      prototypeVersion: nextPrototypeVersion,
      prdVersion: nextPrdVersion,
      changelogVersion: nextChangelogVersion,
      prdContent: nextPrdContent,
      changelogContent: nextChangelogContent,
      hasPrototypeSnapshot: fs.existsSync(revisionDir),
      sizeBytes: snapshotBytes,
      createdAt: now,
    })
    .run();

  recordActivity(db, 'project_update', existing.id, nextName, opts.operator);

  if (opts.virtualFiles && opts.virtualFiles.length > 0) {
    previewQueue.enqueue(existing.id, nextEntryFile);
  }

  return loadProjectItemById(db, existing.id)!;
}

export function restoreProjectRevision(
  db: AppDatabase,
  config: AppConfig,
  previewQueue: PreviewCaptureQueue,
  projectId: string,
  targetRevisionId: string,
  operator: UserSummary,
  customNote?: string,
): ProjectItem {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new Error('项目不存在');

  const sourceRev = db
    .select()
    .from(projectRevisions)
    .where(and(eq(projectRevisions.id, targetRevisionId), eq(projectRevisions.projectId, projectId)))
    .get();
  if (!sourceRev) throw new Error('目标历史修订不存在');

  const sourceDir = getProjectRevisionDir(config.dataDir, projectId, sourceRev.id);
  const currentDir = getProjectCurrentDir(config.dataDir, projectId);
  const nextRevisionId = crypto.randomUUID();
  const nextRevisionDir = getProjectRevisionDir(config.dataDir, projectId, nextRevisionId);

  let snapshotBytes = 0;
  if (fs.existsSync(sourceDir)) {
    copyDirectoryRecursive(sourceDir, currentDir);
    copyDirectoryRecursive(sourceDir, nextRevisionDir);
    snapshotBytes = getDirectorySizeBytes(nextRevisionDir);
  }

  const nextRevisionNumber = project.currentRevisionNumber + 1;
  const now = new Date().toISOString();
  const totalSize =
    getDirectorySizeBytes(getProjectRootDir(config.dataDir, projectId)) +
    Buffer.byteLength(sourceRev.prdContent, 'utf8') +
    Buffer.byteLength(sourceRev.changelogContent, 'utf8');

  const restoredProtoFileName = sourceRev.prototypeFileName || sourceRev.entryFile;
  const restoredPrdFileName = sourceRev.prdContent.trim()
    ? sourceRev.prdFileName || '需求说明书.md'
    : '';
  const restoredChangelogFileName = sourceRev.changelogContent.trim()
    ? sourceRev.changelogFileName || '迭代记录.md'
    : '';

  db.update(projects)
    .set({
      entryFile: sourceRev.entryFile,
      prototypeFileName: restoredProtoFileName,
      prdFileName: restoredPrdFileName,
      changelogFileName: restoredChangelogFileName,
      prototypeVersion: sourceRev.prototypeVersion,
      prdVersion: sourceRev.prdVersion,
      changelogVersion: sourceRev.changelogVersion,
      prdContent: sourceRev.prdContent,
      changelogContent: sourceRev.changelogContent,
      sizeBytes: totalSize,
      currentRevisionNumber: nextRevisionNumber,
      updatedAt: now,
    })
    .where(eq(projects.id, projectId))
    .run();

  db.insert(projectRevisions)
    .values({
      id: nextRevisionId,
      projectId,
      revisionNumber: nextRevisionNumber,
      action: 'restore' satisfies RevisionAction,
      restoredFromRevisionId: sourceRev.id,
      restoredFromRevisionNumber: sourceRev.revisionNumber,
      operatorId: operator.id,
      operatorName: operator.displayName,
      note: customNote?.trim() || `从 v.${sourceRev.revisionNumber} 恢复`,
      entryFile: sourceRev.entryFile,
      prototypeFileName: restoredProtoFileName,
      prdFileName: restoredPrdFileName,
      changelogFileName: restoredChangelogFileName,
      prototypeVersion: sourceRev.prototypeVersion,
      prdVersion: sourceRev.prdVersion,
      changelogVersion: sourceRev.changelogVersion,
      prdContent: sourceRev.prdContent,
      changelogContent: sourceRev.changelogContent,
      hasPrototypeSnapshot: fs.existsSync(nextRevisionDir),
      sizeBytes: snapshotBytes,
      createdAt: now,
    })
    .run();

  recordActivity(db, 'project_restore', projectId, project.name, operator);
  previewQueue.enqueue(projectId, sourceRev.entryFile);

  return loadProjectItemById(db, projectId)!;
}

export function deleteProjectCompletely(
  db: AppDatabase,
  config: AppConfig,
  projectId: string,
  operator: UserSummary,
): void {
  const existing = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!existing) throw new Error('项目不存在');

  db.delete(projects).where(eq(projects.id, projectId)).run();
  removeDirectorySafe(getProjectRootDir(config.dataDir, projectId));
  const previewPath = getPreviewFilePath(config.dataDir, projectId);
  if (fs.existsSync(previewPath)) {
    fs.unlinkSync(previewPath);
  }
  recordActivity(db, 'project_delete', null, existing.name, operator);
}

export function listProjectRevisions(db: AppDatabase, projectId: string) {
  const proj = db
    .select({
      prototypeFileName: projects.prototypeFileName,
      prdFileName: projects.prdFileName,
      changelogFileName: projects.changelogFileName,
      currentRevisionNumber: projects.currentRevisionNumber,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();

  return db
    .select()
    .from(projectRevisions)
    .where(eq(projectRevisions.projectId, projectId))
    .orderBy(desc(projectRevisions.revisionNumber))
    .all()
    .map((r) => {
      const isCurrent = proj && r.revisionNumber === proj.currentRevisionNumber;
      const hasPrd = r.prdContent.trim().length > 0;
      const hasChangelog = r.changelogContent.trim().length > 0;
      return {
        id: r.id,
        projectId: r.projectId,
        revisionNumber: r.revisionNumber,
        action: r.action as RevisionAction,
        restoredFromRevisionId: r.restoredFromRevisionId,
        restoredFromRevisionNumber: r.restoredFromRevisionNumber,
        operatorId: r.operatorId,
        operatorName: r.operatorName,
        note: r.note,
        entryFile: r.entryFile,
        prototypeFileName:
          r.prototypeFileName || (isCurrent ? proj.prototypeFileName : '') || r.entryFile,
        prdFileName: hasPrd
          ? r.prdFileName || (isCurrent ? proj.prdFileName : '') || '需求说明书.md'
          : '',
        changelogFileName: hasChangelog
          ? r.changelogFileName || (isCurrent ? proj.changelogFileName : '') || '迭代记录.md'
          : '',
        prototypeVersion: r.prototypeVersion,
        prdVersion: r.prdVersion,
        changelogVersion: r.changelogVersion,
        hasPrototypeSnapshot: Boolean(r.hasPrototypeSnapshot),
        hasPrd,
        hasChangelog,
        sizeBytes: r.sizeBytes,
        createdAt: r.createdAt,
      };
    });
}
