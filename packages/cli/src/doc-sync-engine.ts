import fs from 'node:fs';
import path from 'node:path';
import { resolveDocumentFormat } from '@pm-doc-hub/shared';
import { sha256Buffer } from './archiver.js';
import {
  PmSyncClient,
  UnsupportedRemoteDocumentsError,
  type SyncStatusResponse,
} from './client.js';
import type {
  DocumentSyncEntry,
  DocumentTargetState,
  SyncState,
  SyncTargetConfig,
} from './config.js';
import { areStringArraysEqual } from './manifest.js';

export interface DocPushOptions {
  force?: boolean;
  dryRun?: boolean;
  note?: string;
  adoptExisting?: boolean;
}

export interface DocTargetPushOutcome {
  targetName: string;
  status: 'created' | 'updated' | 'meta_updated' | 'adopted' | 'skipped' | 'dry_run' | 'unsupported' | 'failed';
  detail: string;
  previewUrl?: string;
  revisionNumber?: number;
}

export interface DocPushSummary {
  syncKey: string;
  name: string;
  filePath: string;
  outcomes: DocTargetPushOutcome[];
}

export interface DocSyncContext {
  state: SyncState;
  targets: Array<[string, SyncTargetConfig]>;
  statusCache?: Map<string, SyncStatusResponse>;
  clientFactory?: (target: SyncTargetConfig) => PmSyncClient;
}

function guessMimeType(fileName: string): string {
  const fmt = resolveDocumentFormat(fileName);
  switch (fmt) {
    case 'md':
      return 'text/markdown';
    case 'txt':
      return 'text/plain';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return 'application/octet-stream';
  }
}

function suggestNextVersion(current: string | undefined, nextRevisionNumber: number): string {
  if (current) {
    const m = current.match(/^(.*?)(\d+)$/);
    if (m && m[1] !== undefined && m[2] !== undefined) {
      return `${m[1]}${Number(m[2]) + 1}`;
    }
  }
  return `v1.${Math.max(0, nextRevisionNumber - 1)}`;
}

function formatGroupLabel(groupPath: string[]): string {
  return groupPath.length > 0 ? groupPath.join(' / ') : '未分组';
}

export async function pushRegisteredDocuments(
  entries: DocumentSyncEntry[],
  ctx: DocSyncContext,
  options: DocPushOptions = {},
): Promise<DocPushSummary[]> {
  if (!ctx.state.documents) {
    ctx.state.documents = {};
  }
  const statusCache = ctx.statusCache ?? new Map<string, SyncStatusResponse>();
  const makeClient = ctx.clientFactory ?? ((target: SyncTargetConfig) => new PmSyncClient(target));
  const unsupportedTargets = new Set<string>();
  const summaries: DocPushSummary[] = [];

  for (const entry of entries) {
    const resolvedFile = path.resolve(entry.filePath);
    const outcomes: DocTargetPushOutcome[] = [];

    if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
      for (const [targetName] of ctx.targets) {
        outcomes.push({
          targetName,
          status: 'failed',
          detail: `本地文件不存在: ${resolvedFile}`,
        });
      }
      summaries.push({
        syncKey: entry.syncKey,
        name: entry.name,
        filePath: resolvedFile,
        outcomes,
      });
      continue;
    }

    const fileName = path.basename(resolvedFile);
    const format = resolveDocumentFormat(fileName);
    if (!format) {
      for (const [targetName] of ctx.targets) {
        outcomes.push({
          targetName,
          status: 'failed',
          detail: `不支持的文档格式: ${fileName}`,
        });
      }
      summaries.push({
        syncKey: entry.syncKey,
        name: entry.name,
        filePath: resolvedFile,
        outcomes,
      });
      continue;
    }

    const buffer = fs.readFileSync(resolvedFile);
    const fileHash = sha256Buffer(buffer);
    const mimeType = guessMimeType(fileName);
    const description = entry.description ?? '';

    for (const [targetName, targetCfg] of ctx.targets) {
      if (unsupportedTargets.has(targetName)) {
        outcomes.push({
          targetName,
          status: 'unsupported',
          detail: '远端服务暂未支持文档同步接口，已跳过',
        });
        continue;
      }

      const stateKey = `${entry.syncKey}::${targetName}`;
      const lastState: DocumentTargetState | null = ctx.state.documents[stateKey] ?? null;
      const client = makeClient(targetCfg);

      try {
        let statusRes = statusCache.get(targetName);
        if (!statusRes) {
          statusRes = await client.getStatus();
          statusCache.set(targetName, statusRes);
        }

        const remoteDoc = (statusRes.documents ?? []).find((d) => d.syncKey === entry.syncKey) ?? null;

        const fileChanged = !lastState || lastState.fileHash !== fileHash || lastState.fileName !== fileName;
        const metaChanged =
          !lastState ||
          lastState.name !== entry.name ||
          lastState.description !== description ||
          !areStringArraysEqual(lastState.groupPath, entry.groupPath);

        if (!options.force && remoteDoc && lastState && !fileChanged && !metaChanged) {
          outcomes.push({
            targetName,
            status: 'skipped',
            detail: `内容与分组无变化，已跳过 (R${remoteDoc.currentRevisionNumber})`,
            previewUrl: client.getDocumentPreviewUrl(remoteDoc.id),
            revisionNumber: remoteDoc.currentRevisionNumber,
          });
          continue;
        }

        if (options.dryRun) {
          const actionText = !remoteDoc
            ? `新建文档 → [${formatGroupLabel(entry.groupPath)}]`
            : fileChanged || options.force
              ? `检测到内容变更，将上传新版本 → [${formatGroupLabel(entry.groupPath)}]`
              : `仅元信息/分组变更，将更新归属 → [${formatGroupLabel(entry.groupPath)}]`;
          outcomes.push({
            targetName,
            status: 'dry_run',
            detail: `[预演] ${actionText}`,
          });
          continue;
        }

        const groupId = await client.ensureDocumentGroupPath(entry.groupPath, entry.groupColors);

        // If adopting an existing local doc without modifying content: first try adopt without file
        if (options.adoptExisting && !remoteDoc && !lastState) {
          try {
            const adoptRes = await client.upsertDocument({
              syncKey: entry.syncKey,
              name: entry.name,
              description,
              groupId,
              adoptByNameAndGroup: true,
              file: null,
            });
            if (adoptRes.action === 'adopted') {
              ctx.state.documents[stateKey] = {
                documentId: adoptRes.documentId,
                fileHash,
                fileName,
                name: entry.name,
                description,
                groupPath: [...entry.groupPath],
                version: adoptRes.version,
                remoteUpdatedAt: adoptRes.updatedAt,
                syncedAt: new Date().toISOString(),
              };
              outcomes.push({
                targetName,
                status: 'adopted',
                detail: `已绑定存量文档 (R${adoptRes.revisionNumber})`,
                previewUrl: client.getDocumentPreviewUrl(adoptRes.documentId),
                revisionNumber: adoptRes.revisionNumber,
              });
              continue;
            }
          } catch (adoptErr) {
            if (adoptErr instanceof UnsupportedRemoteDocumentsError) {
              throw adoptErr;
            }
            // Not found for adoption -> proceed to normal create with file below
          }
        }

        const shouldUploadFile = !remoteDoc || fileChanged || Boolean(options.force);
        const nextVersion = remoteDoc
          ? shouldUploadFile
            ? suggestNextVersion(remoteDoc.version, remoteDoc.currentRevisionNumber + 1)
            : remoteDoc.version
          : entry.version || 'v1.0';

        const upsertRes = await client.upsertDocument({
          syncKey: entry.syncKey,
          name: entry.name,
          description,
          groupId,
          version: nextVersion,
          note: options.note,
          file: shouldUploadFile ? { fileName, mimeType, buffer } : null,
        });

        ctx.state.documents[stateKey] = {
          documentId: upsertRes.documentId,
          fileHash,
          fileName,
          name: entry.name,
          description,
          groupPath: [...entry.groupPath],
          version: upsertRes.version,
          remoteUpdatedAt: upsertRes.updatedAt,
          syncedAt: new Date().toISOString(),
        };

        const detailText =
          upsertRes.action === 'created'
            ? `已新建文档 (${upsertRes.version} / R${upsertRes.revisionNumber})`
            : upsertRes.action === 'meta_updated'
              ? `已更新分组/元信息 (R${upsertRes.revisionNumber})`
              : `已更新新版本 (${upsertRes.version} / R${upsertRes.revisionNumber})`;

        outcomes.push({
          targetName,
          status: upsertRes.action,
          detail: detailText,
          previewUrl: client.getDocumentPreviewUrl(upsertRes.documentId),
          revisionNumber: upsertRes.revisionNumber,
        });
      } catch (err) {
        if (err instanceof UnsupportedRemoteDocumentsError) {
          unsupportedTargets.add(targetName);
          outcomes.push({
            targetName,
            status: 'unsupported',
            detail: '远端服务暂未支持文档同步接口，已跳过（请先部署新版服务端）',
          });
        } else {
          outcomes.push({
            targetName,
            status: 'failed',
            detail: err instanceof Error ? err.message : '同步失败',
          });
        }
      }
    }

    summaries.push({
      syncKey: entry.syncKey,
      name: entry.name,
      filePath: resolvedFile,
      outcomes,
    });
  }

  return summaries;
}

export async function pullRegisteredDocuments(
  entries: DocumentSyncEntry[],
  ctx: DocSyncContext,
  options: { force?: boolean } = {},
): Promise<Array<{ syncKey: string; name: string; status: 'pulled' | 'skipped' | 'failed'; detail: string }>> {
  if (!ctx.state.documents) {
    ctx.state.documents = {};
  }
  const [targetName, targetCfg] = ctx.targets[0]!;
  const makeClient = ctx.clientFactory ?? ((t: SyncTargetConfig) => new PmSyncClient(t));
  const client = makeClient(targetCfg);
  const statusRes = await client.getStatus();
  const remoteDocs = statusRes.documents ?? [];
  const results: Array<{ syncKey: string; name: string; status: 'pulled' | 'skipped' | 'failed'; detail: string }> = [];

  for (const entry of entries) {
    const remoteDoc = remoteDocs.find((d) => d.syncKey === entry.syncKey);
    if (!remoteDoc) {
      results.push({
        syncKey: entry.syncKey,
        name: entry.name,
        status: 'skipped',
        detail: `[${targetName}] 远端尚未存在该文档，跳过`,
      });
      continue;
    }

    const stateKey = `${entry.syncKey}::${targetName}`;
    const lastState = ctx.state.documents[stateKey] ?? null;
    const resolvedFile = path.resolve(entry.filePath);

    if (!options.force && lastState && lastState.remoteUpdatedAt === remoteDoc.updatedAt && fs.existsSync(resolvedFile)) {
      results.push({
        syncKey: entry.syncKey,
        name: entry.name,
        status: 'skipped',
        detail: `与 [${targetName}] R${remoteDoc.currentRevisionNumber} 一致，跳过`,
      });
      continue;
    }

    if (!options.force && fs.existsSync(resolvedFile) && lastState) {
      const localHash = sha256Buffer(fs.readFileSync(resolvedFile));
      if (localHash !== lastState.fileHash) {
        results.push({
          syncKey: entry.syncKey,
          name: entry.name,
          status: 'failed',
          detail: '本地文件存在未同步修改，已跳过（可使用 --force 强制覆盖）',
        });
        continue;
      }
    }

    try {
      const { buffer } = await client.downloadDocumentFile(remoteDoc.id);
      fs.mkdirSync(path.dirname(resolvedFile), { recursive: true });
      fs.writeFileSync(resolvedFile, buffer);
      const newHash = sha256Buffer(buffer);
      ctx.state.documents[stateKey] = {
        documentId: remoteDoc.id,
        fileHash: newHash,
        fileName: path.basename(resolvedFile),
        name: entry.name,
        description: entry.description ?? '',
        groupPath: [...entry.groupPath],
        version: remoteDoc.version,
        remoteUpdatedAt: remoteDoc.updatedAt,
        syncedAt: new Date().toISOString(),
      };
      results.push({
        syncKey: entry.syncKey,
        name: entry.name,
        status: 'pulled',
        detail: `已从 [${targetName}] 拉取 ${remoteDoc.version} (R${remoteDoc.currentRevisionNumber})`,
      });
    } catch (err) {
      results.push({
        syncKey: entry.syncKey,
        name: entry.name,
        status: 'failed',
        detail: err instanceof Error ? err.message : '拉取失败',
      });
    }
  }

  return results;
}
