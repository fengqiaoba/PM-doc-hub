import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyRequest } from 'fastify';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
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
  stagePrototypeFilesToDir,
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
  safeJoinWithin,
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

function computeDocBytes(prdContent: string, changelogContent: string): number {
  return Buffer.byteLength(prdContent, 'utf8') + Buffer.byteLength(changelogContent, 'utf8');
}

function getProjectRevisionDocsBytes(db: AppDatabase, projectId: string): number {
  const row = db
    .select({
      total: sql<number>`COALESCE(SUM(LENGTH(CAST(${projectRevisions.prdContent} AS BLOB)) + LENGTH(CAST(${projectRevisions.changelogContent} AS BLOB))), 0)`,
    })
    .from(projectRevisions)
    .where(eq(projectRevisions.projectId, projectId))
    .get();
  return Number(row?.total ?? 0);
}

function getProjectCanonicalDiskBytes(dataDir: string, projectId: string): number {
  const currentBytes = getDirectorySizeBytes(getProjectCurrentDir(dataDir, projectId));
  const revisionsBytes = getDirectorySizeBytes(
    path.join(getProjectRootDir(dataDir, projectId), 'revisions'),
  );
  return currentBytes + revisionsBytes;
}

function assertPrototypeSnapshotValid(
  dirPath: string,
  entryFile: string,
  missingMessage: string,
): void {
  const entryFull = safeJoinWithin(dirPath, entryFile);
  if (
    !fs.existsSync(dirPath) ||
    !fs.statSync(dirPath).isDirectory() ||
    !entryFull ||
    !fs.existsSync(entryFull) ||
    !fs.statSync(entryFull).isFile()
  ) {
    throw new Error(missingMessage);
  }
}

export function getUserUsedBytes(db: AppDatabase, userId: string): number {
  const row = db
    .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
    .from(projects)
    .where(eq(projects.ownerId, userId))
    .get();
  return Number(row?.total ?? 0);
}

export function assertQuotaForProjectSize(
  db: AppDatabase,
  ownerId: string,
  excludeProjectId: string | null,
  projectedProjectSize: number,
): void {
  const userRow = db
    .select({ quotaBytes: users.quotaBytes })
    .from(users)
    .where(eq(users.id, ownerId))
    .get();
  if (!userRow) return;

  const otherUsedRow = excludeProjectId
    ? db
        .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), ne(projects.id, excludeProjectId)))
        .get()
    : db
        .select({ total: sql<number>`COALESCE(SUM(${projects.sizeBytes}), 0)` })
        .from(projects)
        .where(eq(projects.ownerId, ownerId))
        .get();

  const otherUsed = Number(otherUsedRow?.total ?? 0);
  if (otherUsed + projectedProjectSize > userRow.quotaBytes) {
    const quotaMb = Math.max(1, Math.round(userRow.quotaBytes / (1024 * 1024)));
    throw new Error(`超出个人存储配额限制（上限 ${quotaMb} MB），请清理旧项目或联系管理员扩容`);
  }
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
    const quotaMb = Math.max(1, Math.round(userRow.quotaBytes / (1024 * 1024)));
    throw new Error(`超出个人存储配额限制（上限 ${quotaMb} MB），请清理旧项目或联系管理员扩容`);
  }
}

type DbExecutor = Pick<AppDatabase, 'insert'>;

export function recordActivity(
  db: DbExecutor,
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
  const docBytes = computeDocBytes(opts.prdContent, opts.changelogContent);
  const estimatedBytes =
    opts.virtualFiles.reduce((sum, f) => sum + f.data.length, 0) * 2 + docBytes;

  assertQuotaForProjectSize(db, opts.owner.id, null, estimatedBytes);

  const projectId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const currentDir = getProjectCurrentDir(config.dataDir, projectId);
  const revisionDir = getProjectRevisionDir(config.dataDir, projectId, revisionId);

  try {
    const extracted = stagePrototypeFilesToDir(opts.virtualFiles, currentDir);
    copyDirectoryRecursive(currentDir, revisionDir);
    assertPrototypeSnapshotValid(revisionDir, extracted.entryFile, '初始版本快照写入校验失败');

    const projectRootSize =
      getProjectCanonicalDiskBytes(config.dataDir, projectId) + docBytes;
    assertQuotaForProjectSize(db, opts.owner.id, null, projectRootSize);

    const shareCode = generateShareCode();

    db.transaction((tx) => {
      tx.insert(projects)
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
          changelogFileName: opts.changelogContent
            ? (opts.changelogFileName || '迭代记录.md')
            : '',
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

      tx.insert(projectRevisions)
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
          changelogFileName: opts.changelogContent
            ? (opts.changelogFileName || '迭代记录.md')
            : '',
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

      recordActivity(tx, 'project_create', projectId, opts.name, opts.owner);
    });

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

  const hasNewProto = Boolean(opts.virtualFiles && opts.virtualFiles.length > 0);
  const projectRootDir = getProjectRootDir(config.dataDir, existing.id);
  const currentDir = getProjectCurrentDir(config.dataDir, existing.id);
  const revisionsRoot = path.join(projectRootDir, 'revisions');

  if (!hasNewProto) {
    assertPrototypeSnapshotValid(
      currentDir,
      existing.entryFile,
      '当前原型目录或入口文件已缺失，请重新上传原型文件后再更新',
    );
  }

  // Unified pre-write quota check covering new prototype snapshot + current delta + new revision docs
  const existingDiskBytes = getProjectCanonicalDiskBytes(config.dataDir, existing.id);
  const oldCurrentBytes = getDirectorySizeBytes(currentDir);
  const existingRevDocsBytes = getProjectRevisionDocsBytes(db, existing.id);
  const newRevDocsBytes = computeDocBytes(nextPrdContent, nextChangelogContent);

  const estimatedNewProtoBytes = hasNewProto
    ? opts.virtualFiles!.reduce((sum, f) => sum + f.data.length, 0)
    : 0;
  const projectedProjectSize = hasNewProto
    ? Math.max(0, existingDiskBytes - oldCurrentBytes) +
      estimatedNewProtoBytes * 2 +
      existingRevDocsBytes +
      newRevDocsBytes
    : existingDiskBytes + oldCurrentBytes + existingRevDocsBytes + newRevDocsBytes;

  assertQuotaForProjectSize(db, existing.ownerId, existing.id, projectedProjectSize);

  const nextRevisionNumber = existing.currentRevisionNumber + 1;
  const revisionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const revisionDir = getProjectRevisionDir(config.dataDir, existing.id, revisionId);
  const token = crypto.randomBytes(6).toString('hex');
  const stagedCurrentDir = path.join(projectRootDir, `.current.staging-${token}`);
  const backupCurrentDir = path.join(projectRootDir, `.current.backup-${token}`);
  const stagedRevisionDir = path.join(revisionsRoot, `.${revisionId}.staging-${token}`);

  let nextEntryFile = existing.entryFile;
  let snapshotBytes = 0;
  let revisionMoved = false;
  let oldCurrentBackedUp = false;
  let currentSwapped = false;

  try {
    // 1. Stage all files into temporary sibling directories first (never touch live currentDir yet)
    if (hasNewProto) {
      const extracted = stagePrototypeFilesToDir(opts.virtualFiles!, stagedCurrentDir);
      nextEntryFile = extracted.entryFile;
      snapshotBytes = extracted.totalBytes;
      copyDirectoryRecursive(stagedCurrentDir, stagedRevisionDir);
      assertPrototypeSnapshotValid(stagedRevisionDir, nextEntryFile, '新版本原型快照校验失败');
    } else {
      copyDirectoryRecursive(currentDir, stagedRevisionDir);
      assertPrototypeSnapshotValid(stagedRevisionDir, nextEntryFile, '历史快照生成校验失败');
      snapshotBytes = getDirectorySizeBytes(stagedRevisionDir);
    }

    // Re-check exact quota with real staged bytes before swapping live files
    const exactProjectedSize = hasNewProto
      ? Math.max(0, existingDiskBytes - oldCurrentBytes) +
        snapshotBytes * 2 +
        existingRevDocsBytes +
        newRevDocsBytes
      : existingDiskBytes + snapshotBytes + existingRevDocsBytes + newRevDocsBytes;
    assertQuotaForProjectSize(db, existing.ownerId, existing.id, exactProjectedSize);

    const nextPrototypeFileName = hasNewProto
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

    // 2. Atomically move staged revision + swap current directory (keeping backup for rollback)
    fs.mkdirSync(revisionsRoot, { recursive: true });
    fs.renameSync(stagedRevisionDir, revisionDir);
    revisionMoved = true;

    if (hasNewProto) {
      if (fs.existsSync(currentDir)) {
        fs.renameSync(currentDir, backupCurrentDir);
        oldCurrentBackedUp = true;
      }
      fs.renameSync(stagedCurrentDir, currentDir);
      currentSwapped = true;
    }

    const finalTotalSize =
      getProjectCanonicalDiskBytes(config.dataDir, existing.id) +
      existingRevDocsBytes +
      newRevDocsBytes;

    // 3. Commit all metadata & revision rows atomically inside a SQLite transaction
    db.transaction((tx) => {
      tx.update(projects)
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
          sizeBytes: finalTotalSize,
          currentRevisionNumber: nextRevisionNumber,
          updatedAt: now,
        })
        .where(eq(projects.id, existing.id))
        .run();

      tx.insert(projectRevisions)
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
          hasPrototypeSnapshot: true,
          sizeBytes: snapshotBytes,
          createdAt: now,
        })
        .run();

      recordActivity(tx, 'project_update', existing.id, nextName, opts.operator);
    });
  } catch (err) {
    // Full filesystem rollback on any staging, swap, or DB error
    if (currentSwapped) {
      removeDirectorySafe(currentDir);
    }
    if (oldCurrentBackedUp && fs.existsSync(backupCurrentDir) && !fs.existsSync(currentDir)) {
      try {
        fs.renameSync(backupCurrentDir, currentDir);
      } catch {
        // best-effort rollback
      }
    }
    if (revisionMoved) {
      removeDirectorySafe(revisionDir);
    }
    removeDirectorySafe(stagedCurrentDir);
    removeDirectorySafe(stagedRevisionDir);
    throw err;
  } finally {
    removeDirectorySafe(stagedCurrentDir);
    removeDirectorySafe(stagedRevisionDir);
  }

  if (oldCurrentBackedUp) {
    removeDirectorySafe(backupCurrentDir);
  }

  if (hasNewProto) {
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
  if (!sourceRev.hasPrototypeSnapshot) {
    throw new Error('目标历史版本缺少原型快照，无法恢复');
  }
  assertPrototypeSnapshotValid(
    sourceDir,
    sourceRev.entryFile,
    '目标历史版本的原型快照或入口文件已缺失，无法恢复',
  );

  const projectRootDir = getProjectRootDir(config.dataDir, projectId);
  const currentDir = getProjectCurrentDir(config.dataDir, projectId);
  const revisionsRoot = path.join(projectRootDir, 'revisions');

  // Unified pre-write quota check for restore (replaces currentDir + adds new revision snapshot + docs)
  const sourceBytes = getDirectorySizeBytes(sourceDir);
  const oldCurrentBytes = getDirectorySizeBytes(currentDir);
  const existingDiskBytes = getProjectCanonicalDiskBytes(config.dataDir, projectId);
  const existingRevDocsBytes = getProjectRevisionDocsBytes(db, projectId);
  const restoredDocsBytes = computeDocBytes(sourceRev.prdContent, sourceRev.changelogContent);
  const projectedSize =
    Math.max(0, existingDiskBytes - oldCurrentBytes) +
    sourceBytes * 2 +
    existingRevDocsBytes +
    restoredDocsBytes;

  assertQuotaForProjectSize(db, project.ownerId, project.id, projectedSize);

  const nextRevisionId = crypto.randomUUID();
  const nextRevisionDir = getProjectRevisionDir(config.dataDir, projectId, nextRevisionId);
  const token = crypto.randomBytes(6).toString('hex');
  const stagedCurrentDir = path.join(projectRootDir, `.current.staging-${token}`);
  const backupCurrentDir = path.join(projectRootDir, `.current.backup-${token}`);
  const stagedRevisionDir = path.join(revisionsRoot, `.${nextRevisionId}.staging-${token}`);

  const nextRevisionNumber = project.currentRevisionNumber + 1;
  const now = new Date().toISOString();

  const restoredProtoFileName = sourceRev.prototypeFileName || sourceRev.entryFile;
  const restoredPrdFileName = sourceRev.prdContent.trim()
    ? sourceRev.prdFileName || '需求说明书.md'
    : '';
  const restoredChangelogFileName = sourceRev.changelogContent.trim()
    ? sourceRev.changelogFileName || '迭代记录.md'
    : '';

  let revisionMoved = false;
  let oldCurrentBackedUp = false;
  let currentSwapped = false;

  try {
    // 1. Stage both restored current copy and immutable revision snapshot before touching live files
    copyDirectoryRecursive(sourceDir, stagedCurrentDir);
    assertPrototypeSnapshotValid(
      stagedCurrentDir,
      sourceRev.entryFile,
      '恢复目标原型文件暂存校验失败',
    );
    copyDirectoryRecursive(sourceDir, stagedRevisionDir);
    assertPrototypeSnapshotValid(
      stagedRevisionDir,
      sourceRev.entryFile,
      '恢复版本快照暂存校验失败',
    );
    const snapshotBytes = getDirectorySizeBytes(stagedRevisionDir);

    // 2. Atomic swap with backup
    fs.mkdirSync(revisionsRoot, { recursive: true });
    fs.renameSync(stagedRevisionDir, nextRevisionDir);
    revisionMoved = true;

    if (fs.existsSync(currentDir)) {
      fs.renameSync(currentDir, backupCurrentDir);
      oldCurrentBackedUp = true;
    }
    fs.renameSync(stagedCurrentDir, currentDir);
    currentSwapped = true;

    const totalSize =
      getProjectCanonicalDiskBytes(config.dataDir, projectId) +
      existingRevDocsBytes +
      restoredDocsBytes;

    // 3. Atomic DB commit
    db.transaction((tx) => {
      tx.update(projects)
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

      tx.insert(projectRevisions)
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
          hasPrototypeSnapshot: true,
          sizeBytes: snapshotBytes,
          createdAt: now,
        })
        .run();

      recordActivity(tx, 'project_restore', projectId, project.name, operator);
    });
  } catch (err) {
    if (currentSwapped) {
      removeDirectorySafe(currentDir);
    }
    if (oldCurrentBackedUp && fs.existsSync(backupCurrentDir) && !fs.existsSync(currentDir)) {
      try {
        fs.renameSync(backupCurrentDir, currentDir);
      } catch {
        // best-effort rollback
      }
    }
    if (revisionMoved) {
      removeDirectorySafe(nextRevisionDir);
    }
    removeDirectorySafe(stagedCurrentDir);
    removeDirectorySafe(stagedRevisionDir);
    throw err;
  } finally {
    removeDirectorySafe(stagedCurrentDir);
    removeDirectorySafe(stagedRevisionDir);
  }

  if (oldCurrentBackedUp) {
    removeDirectorySafe(backupCurrentDir);
  }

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
