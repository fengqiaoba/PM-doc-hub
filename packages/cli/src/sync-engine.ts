import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractZipBufferToStaging,
  listPrototypeDirFiles,
  resolveSafePathWithinProject,
  sanitizeRemoteFileName,
  sha256Buffer,
} from './archiver.js';
import { PmSyncClient, type SyncStatusResponse } from './client.js';
import type { GlobalSyncConfig, SyncState, SyncTargetConfig } from './config.js';
import {
  areStringArraysEqual,
  collectProjectAssets,
  loadManifest,
  resolveEffectiveGroupPath,
  saveManifest,
} from './manifest.js';

export interface PushOptions {
  force?: boolean;
  dryRun?: boolean;
  note?: string;
  protoVer?: string;
  reqVer?: string;
  iterVer?: string;
}

export interface TargetPushOutcome {
  targetName: string;
  status: 'created' | 'updated' | 'meta_updated' | 'skipped' | 'dry_run' | 'failed';
  detail: string;
  previewUrl?: string;
  revisionNumber?: number;
}

export interface ProjectPushSummary {
  projectDir: string;
  name: string;
  syncKey: string;
  outcomes: TargetPushOutcome[];
  manifestUpdated: boolean;
}

export interface PushContext {
  config: GlobalSyncConfig;
  state: SyncState;
  targets: Array<[string, SyncTargetConfig]>;
  statusCache?: Map<string, SyncStatusResponse>;
  clientFactory?: (target: SyncTargetConfig) => PmSyncClient;
}

function formatGroupLabel(groupPath: string[]): string {
  return groupPath.length > 0 ? groupPath.join(' / ') : '未分组';
}

export async function pushSingleProject(
  projectDir: string,
  ctx: PushContext,
  options: PushOptions = {},
): Promise<ProjectPushSummary> {
  const resolvedDir = path.resolve(projectDir);
  const manifest = loadManifest(resolvedDir);
  const groupPath = resolveEffectiveGroupPath(resolvedDir, manifest, ctx.config.workspaceRoot);
  const assets = collectProjectAssets(resolvedDir, manifest);

  let manifestChanged = false;
  if (assets.prototype.autoResolvedFrom && assets.prototype.relPath !== manifest.prototype) {
    manifest.prototype = assets.prototype.relPath;
    manifestChanged = true;
  }

  // Check whether PRD / Changelog files changed relative to any target's last synced state
  const anyStateReqChanged =
    assets.requirements !== null &&
    ctx.targets.some(([tName]) => {
      const st = ctx.state.projects[`${manifest.syncKey}::${tName}`];
      return Boolean(st && st.requirementsHash !== assets.requirements!.hash);
    });
  const anyStateIterChanged =
    assets.iteration !== null &&
    ctx.targets.some(([tName]) => {
      const st = ctx.state.projects[`${manifest.syncKey}::${tName}`];
      return Boolean(st && st.iterationHash !== assets.iteration!.hash);
    });

  const autoProtoVer =
    assets.prototype.autoResolvedFrom && assets.prototype.detectedVersion
      ? assets.prototype.detectedVersion
      : '';
  const protoVersion = (
    options.protoVer ||
    autoProtoVer ||
    manifest.versions.prototype ||
    'v1.0'
  ).trim();

  const autoReqVer =
    anyStateReqChanged && assets.requirements?.detectedVersion
      ? assets.requirements.detectedVersion
      : '';
  const reqVersion = assets.requirements
    ? (
        options.reqVer ||
        autoReqVer ||
        manifest.versions.requirements ||
        assets.requirements.detectedVersion ||
        'v1.0'
      ).trim()
    : '';

  const autoIterVer =
    anyStateIterChanged && assets.iteration?.detectedVersion
      ? assets.iteration.detectedVersion
      : '';
  const iterVersion = assets.iteration
    ? (
        options.iterVer ||
        autoIterVer ||
        manifest.versions.iteration ||
        assets.iteration.detectedVersion ||
        'v1.0'
      ).trim()
    : '';

  if (protoVersion !== manifest.versions.prototype && (options.protoVer || autoProtoVer)) {
    manifest.versions.prototype = protoVersion;
    manifestChanged = true;
  }
  if (
    assets.requirements &&
    reqVersion !== manifest.versions.requirements &&
    (options.reqVer || autoReqVer)
  ) {
    manifest.versions.requirements = reqVersion;
    manifestChanged = true;
  }
  if (
    assets.iteration &&
    iterVersion !== manifest.versions.iteration &&
    (options.iterVer || autoIterVer)
  ) {
    manifest.versions.iteration = iterVersion;
    manifestChanged = true;
  }

  const outcomes: TargetPushOutcome[] = [];
  const statusCache = ctx.statusCache ?? new Map<string, SyncStatusResponse>();
  const makeClient = ctx.clientFactory ?? ((target: SyncTargetConfig) => new PmSyncClient(target));

  for (const [targetName, targetCfg] of ctx.targets) {
    const stateKey = `${manifest.syncKey}::${targetName}`;
    const lastState = ctx.state.projects[stateKey] ?? null;
    const client = makeClient(targetCfg);

    try {
      let statusRes = statusCache.get(targetName);
      if (!statusRes) {
        statusRes = await client.getStatus();
        statusCache.set(targetName, statusRes);
      }

      const mappedId = manifest.targets[targetName]?.projectId ?? null;
      const remoteProject =
        (mappedId && statusRes.projects.find((p) => p.id === mappedId)) ||
        statusRes.projects.find((p) => p.syncKey === manifest.syncKey) ||
        null;

      // Case 1: Project does not exist yet on this target -> initial create
      if (!remoteProject) {
        if (options.dryRun) {
          outcomes.push({
            targetName,
            status: 'dry_run',
            detail: `将首次创建 (原型 ${protoVersion}，分组: ${formatGroupLabel(groupPath)})`,
          });
          continue;
        }

        const groupId = await client.ensureGroupPath(groupPath);
        const created = await client.upsertProject({
          syncKey: manifest.syncKey,
          name: manifest.name,
          groupId,
          visibility: targetCfg.visibility || 'private',
          prototype: assets.prototype,
          prototypeVersion: protoVersion,
          requirements: assets.requirements,
          prdVersion: reqVersion || undefined,
          iteration: assets.iteration,
          changelogVersion: iterVersion || undefined,
          note: options.note || '通过 pm-sync CLI 首次同步创建',
        });

        manifest.targets[targetName] = { projectId: created.projectId };
        manifestChanged = true;

        const trackedProtoFiles =
          assets.prototype.kind === 'dir'
            ? listPrototypeDirFiles(assets.prototype.absPath)
            : [path.basename(assets.prototype.absPath)];

        ctx.state.projects[stateKey] = {
          projectId: created.projectId,
          prototypeHash: assets.prototype.hash,
          prototypeFiles: trackedProtoFiles,
          requirementsHash: assets.requirements?.hash ?? null,
          iterationHash: assets.iteration?.hash ?? null,
          groupPath,
          name: manifest.name,
          prototypeVersion: protoVersion,
          requirementsVersion: reqVersion,
          iterationVersion: iterVersion,
          remoteUpdatedAt: created.updatedAt,
          syncedAt: new Date().toISOString(),
        };

        statusRes.projects.push({
          id: created.projectId,
          name: manifest.name,
          syncKey: manifest.syncKey,
          prototypeVersion: protoVersion,
          prdVersion: reqVersion,
          changelogVersion: iterVersion,
          currentRevisionNumber: created.revisionNumber,
          updatedAt: created.updatedAt,
        });

        outcomes.push({
          targetName,
          status: 'created',
          detail: `首次创建成功 (原型 ${protoVersion}，分组: ${formatGroupLabel(groupPath)})`,
          previewUrl: client.getProjectPreviewUrl(created.projectId),
          revisionNumber: created.revisionNumber,
        });
        continue;
      }

      // Keep manifest target binding aligned with matched remote ID
      if (manifest.targets[targetName]?.projectId !== remoteProject.id) {
        manifest.targets[targetName] = { projectId: remoteProject.id };
        manifestChanged = true;
      }

      const protoChanged =
        Boolean(options.force) || !lastState || lastState.prototypeHash !== assets.prototype.hash;
      const reqChanged =
        assets.requirements !== null &&
        (Boolean(options.force) ||
          !lastState ||
          lastState.requirementsHash !== assets.requirements.hash);
      const iterChanged =
        assets.iteration !== null &&
        (Boolean(options.force) ||
          !lastState ||
          lastState.iterationHash !== assets.iteration.hash);

      const protoVerChanged = protoVersion !== remoteProject.prototypeVersion;
      const reqVerChanged = Boolean(assets.requirements) && reqVersion !== remoteProject.prdVersion;
      const iterVerChanged =
        Boolean(assets.iteration) && iterVersion !== remoteProject.changelogVersion;
      const versionChanged = protoVerChanged || reqVerChanged || iterVerChanged;

      const nameChanged = manifest.name !== remoteProject.name;
      const groupChanged = !lastState || !areStringArraysEqual(lastState.groupPath, groupPath);

      const hasFileChanges = protoChanged || reqChanged || iterChanged;
      const hasMetaChanges = nameChanged || groupChanged || versionChanged;

      // Case 2a: Nothing changed -> skip without creating garbage revisions
      if (!hasFileChanges && !hasMetaChanges) {
        outcomes.push({
          targetName,
          status: 'skipped',
          detail: `无变更，已跳过 (v.${remoteProject.currentRevisionNumber})`,
          previewUrl: client.getProjectPreviewUrl(remoteProject.id),
          revisionNumber: remoteProject.currentRevisionNumber,
        });
        continue;
      }

      const changedParts: string[] = [];
      if (protoChanged) changedParts.push(`原型 ${protoVersion}`);
      if (reqChanged) changedParts.push(`PRD ${reqVersion}`);
      if (iterChanged) changedParts.push(`迭代 ${iterVersion}`);
      if (!hasFileChanges && versionChanged) changedParts.push('版本号');
      if (nameChanged) changedParts.push('名称');
      if (groupChanged) changedParts.push(`分组→${formatGroupLabel(groupPath)}`);

      if (options.dryRun) {
        outcomes.push({
          targetName,
          status: 'dry_run',
          detail: `将${hasFileChanges ? '增量上传' : '轻量更新元信息'} (${changedParts.join('、')})`,
        });
        continue;
      }

      // Case 2b: Metadata-only change -> lightweight PATCH, zero revision pollution
      if (!hasFileChanges && hasMetaChanges) {
        const groupId = groupChanged ? await client.ensureGroupPath(groupPath) : undefined;
        const patched = await client.patchProjectMeta(remoteProject.id, {
          ...(nameChanged ? { name: manifest.name } : {}),
          ...(groupChanged ? { groupId: groupId ?? null } : {}),
          ...(protoVerChanged ? { prototypeVersion: protoVersion } : {}),
          ...(reqVerChanged ? { prdVersion: reqVersion } : {}),
          ...(iterVerChanged ? { changelogVersion: iterVersion } : {}),
        });

        const trackedProtoFiles =
          assets.prototype.kind === 'dir'
            ? listPrototypeDirFiles(assets.prototype.absPath)
            : [path.basename(assets.prototype.absPath)];

        ctx.state.projects[stateKey] = {
          projectId: remoteProject.id,
          prototypeHash: assets.prototype.hash,
          prototypeFiles: trackedProtoFiles,
          requirementsHash: assets.requirements?.hash ?? null,
          iterationHash: assets.iteration?.hash ?? null,
          groupPath,
          name: manifest.name,
          prototypeVersion: protoVersion,
          requirementsVersion: reqVersion,
          iterationVersion: iterVersion,
          remoteUpdatedAt: patched.updatedAt,
          syncedAt: new Date().toISOString(),
        };

        remoteProject.name = manifest.name;
        remoteProject.prototypeVersion = protoVersion;
        if (assets.requirements) remoteProject.prdVersion = reqVersion;
        if (assets.iteration) remoteProject.changelogVersion = iterVersion;
        remoteProject.updatedAt = patched.updatedAt;

        outcomes.push({
          targetName,
          status: 'meta_updated',
          detail: `元信息已更新 (${changedParts.join('、')}，未产生新修订)`,
          previewUrl: client.getProjectPreviewUrl(remoteProject.id),
          revisionNumber: remoteProject.currentRevisionNumber,
        });
        continue;
      }

      // Case 2c: Content files changed -> incremental upsert creating new revision
      const groupId = await client.ensureGroupPath(groupPath);
      const updated = await client.upsertProject({
        syncKey: manifest.syncKey,
        name: manifest.name,
        groupId,
        prototype: protoChanged ? assets.prototype : null,
        prototypeVersion: protoVersion,
        requirements: reqChanged ? assets.requirements : null,
        prdVersion: reqChanged || reqVerChanged ? reqVersion : undefined,
        iteration: iterChanged ? assets.iteration : null,
        changelogVersion: iterChanged || iterVerChanged ? iterVersion : undefined,
        note: options.note || `通过 pm-sync CLI 增量同步 (${changedParts.join('、')})`,
      });

      const trackedProtoFiles =
        assets.prototype.kind === 'dir'
          ? listPrototypeDirFiles(assets.prototype.absPath)
          : [path.basename(assets.prototype.absPath)];

      ctx.state.projects[stateKey] = {
        projectId: updated.projectId,
        prototypeHash: assets.prototype.hash,
        prototypeFiles: trackedProtoFiles,
        requirementsHash: assets.requirements?.hash ?? null,
        iterationHash: assets.iteration?.hash ?? null,
        groupPath,
        name: manifest.name,
        prototypeVersion: protoVersion,
        requirementsVersion: reqVersion,
        iterationVersion: iterVersion,
        remoteUpdatedAt: updated.updatedAt,
        syncedAt: new Date().toISOString(),
      };

      remoteProject.name = manifest.name;
      remoteProject.prototypeVersion = protoVersion;
      if (assets.requirements) remoteProject.prdVersion = reqVersion;
      if (assets.iteration) remoteProject.changelogVersion = iterVersion;
      remoteProject.currentRevisionNumber = updated.revisionNumber;
      remoteProject.updatedAt = updated.updatedAt;

      outcomes.push({
        targetName,
        status: 'updated',
        detail: `增量更新成功 (${changedParts.join('、')} -> v.${updated.revisionNumber})`,
        previewUrl: client.getProjectPreviewUrl(updated.projectId),
        revisionNumber: updated.revisionNumber,
      });
    } catch (err) {
      outcomes.push({
        targetName,
        status: 'failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (manifestChanged && !options.dryRun) {
    saveManifest(resolvedDir, manifest);
  }

  return {
    projectDir: resolvedDir,
    name: manifest.name,
    syncKey: manifest.syncKey,
    outcomes,
    manifestUpdated: manifestChanged && !options.dryRun,
  };
}

export interface PullSummary {
  projectDir: string;
  name: string;
  targetName: string;
  filesUpdated: string[];
  preservedLocalChanges: string[];
}

function pruneEmptyParentDirs(startDir: string, stopAtDir: string): void {
  const resolvedStop = path.resolve(stopAtDir);
  let cursor = path.resolve(startDir);
  while (cursor !== resolvedStop && cursor.startsWith(`${resolvedStop}${path.sep}`)) {
    try {
      const entries = fs.readdirSync(cursor);
      if (entries.length > 0) break;
      fs.rmdirSync(cursor);
      cursor = path.dirname(cursor);
    } catch {
      break;
    }
  }
}

export async function pullSingleProject(
  projectDir: string,
  targetName: string,
  targetCfg: SyncTargetConfig,
  config: GlobalSyncConfig,
  state: SyncState,
  clientFactory?: (target: SyncTargetConfig) => PmSyncClient,
): Promise<PullSummary> {
  const resolvedDir = path.resolve(projectDir);
  const manifest = loadManifest(resolvedDir);
  const client = clientFactory ? clientFactory(targetCfg) : new PmSyncClient(targetCfg);
  const stateKey = `${manifest.syncKey}::${targetName}`;
  const lastState = state.projects[stateKey] ?? null;

  const statusRes = await client.getStatus();
  const mappedId = manifest.targets[targetName]?.projectId ?? null;
  const matched =
    (mappedId && statusRes.projects.find((p) => p.id === mappedId)) ||
    statusRes.projects.find((p) => p.syncKey === manifest.syncKey);
  if (!matched) {
    throw new Error(`在目标 [${targetName}] 中未找到对应项目 (syncKey: ${manifest.syncKey})`);
  }

  const detail = await client.getProjectDetail(matched.id);

  // 1. Pre-validate all local target paths against project directory & symlink boundaries
  const targetLooksHtml = /\.html?$/i.test(manifest.prototype);
  const protoAbs = resolveSafePathWithinProject(resolvedDir, manifest.prototype, {
    allowSelf: !targetLooksHtml,
  });
  const extractDir = targetLooksHtml ? path.dirname(protoAbs) : protoAbs;
  if (extractDir !== resolvedDir) {
    resolveSafePathWithinProject(resolvedDir, path.relative(resolvedDir, extractDir), {
      allowSelf: true,
    });
  }

  const nextReqRel = detail.hasPrd
    ? manifest.requirements || `./${sanitizeRemoteFileName(detail.prdFileName, '需求说明书.md')}`
    : manifest.requirements;
  const nextReqAbs = nextReqRel ? resolveSafePathWithinProject(resolvedDir, nextReqRel) : null;

  const nextIterRel = detail.hasChangelog
    ? manifest.iteration || `./${sanitizeRemoteFileName(detail.changelogFileName, '迭代记录.md')}`
    : manifest.iteration;
  const nextIterAbs = nextIterRel ? resolveSafePathWithinProject(resolvedDir, nextIterRel) : null;

  // 2. Stage all remote downloads & extractions before touching any local project files
  const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-sync-pull-'));
  const filesUpdated: string[] = [];
  const preservedLocalChanges: string[] = [];

  try {
    const protoDownload = await client.downloadLatestPrototype(detail.id);
    const isSingleHtmlPull =
      targetLooksHtml && protoDownload.contentType.includes('text/html');

    let stagedProtoDir: string | null = null;
    let pulledProtoFiles: string[] = [];
    let pulledProtoHash = '';

    if (isSingleHtmlPull) {
      pulledProtoHash = sha256Buffer(protoDownload.buffer);
      pulledProtoFiles = [path.basename(protoAbs)];
    } else {
      stagedProtoDir = path.join(stageRoot, 'prototype');
      const stagedZip = extractZipBufferToStaging(protoDownload.buffer, stagedProtoDir);
      pulledProtoFiles = stagedZip.files;
      pulledProtoHash = stagedZip.contentHash;
      // Validate every target file path within project boundary BEFORE writing anything
      for (const relFile of pulledProtoFiles) {
        const destRelFromProject = path.relative(resolvedDir, path.join(extractDir, relFile));
        resolveSafePathWithinProject(resolvedDir, destRelFromProject);
      }
    }

    let prdBuf: Buffer | null = null;
    let prdVersion = '';
    if (detail.hasPrd) {
      const prd = await client.getDocument(detail.id, 'prd');
      prdBuf = Buffer.from(prd.content, 'utf8');
      prdVersion = prd.version || detail.prdVersion || 'v1.0';
    }

    let iterBuf: Buffer | null = null;
    let iterVersion = '';
    if (detail.hasChangelog) {
      const cl = await client.getDocument(detail.id, 'changelog');
      iterBuf = Buffer.from(cl.content, 'utf8');
      iterVersion = cl.version || detail.changelogVersion || 'v1.0';
    }

    // 3. Apply staged prototype files and remove tracked files deleted on remote
    if (isSingleHtmlPull) {
      fs.mkdirSync(path.dirname(protoAbs), { recursive: true });
      const tmpFile = `${protoAbs}.pm-sync-tmp-${crypto.randomBytes(4).toString('hex')}`;
      fs.writeFileSync(tmpFile, protoDownload.buffer);
      fs.renameSync(tmpFile, protoAbs);
      filesUpdated.push(`原型 ${manifest.prototype}`);
    } else if (stagedProtoDir) {
      fs.mkdirSync(extractDir, { recursive: true });
      const pulledSet = new Set(pulledProtoFiles);

      // Copy newly pulled files into verified destinations
      for (const relFile of pulledProtoFiles) {
        const destRelFromProject = path.relative(resolvedDir, path.join(extractDir, relFile));
        const destAbs = resolveSafePathWithinProject(resolvedDir, destRelFromProject);
        const srcAbs = path.join(stagedProtoDir, relFile);
        fs.mkdirSync(path.dirname(destAbs), { recursive: true });
        fs.copyFileSync(srcAbs, destAbs);
      }

      // Remove tracked files that were deleted on remote
      const previouslyTrackedFiles =
        lastState?.prototypeFiles ??
        (extractDir !== resolvedDir && fs.existsSync(extractDir)
          ? listPrototypeDirFiles(extractDir)
          : []);
      let removedCount = 0;
      for (const oldRel of previouslyTrackedFiles) {
        if (pulledSet.has(oldRel)) continue;
        const oldRelFromProject = path.relative(resolvedDir, path.join(extractDir, oldRel));
        try {
          const oldAbs = resolveSafePathWithinProject(resolvedDir, oldRelFromProject);
          if (fs.existsSync(oldAbs) && fs.statSync(oldAbs).isFile()) {
            fs.unlinkSync(oldAbs);
            pruneEmptyParentDirs(path.dirname(oldAbs), extractDir);
            removedCount += 1;
          }
        } catch {
          // Skip out-of-boundary legacy state entries safely
        }
      }

      filesUpdated.push(
        removedCount > 0
          ? `原型包 ${manifest.prototype} (${pulledProtoFiles.length} 个文件，已清理 ${removedCount} 个远端已删文件)`
          : `原型包 ${manifest.prototype} (${pulledProtoFiles.length} 个文件)`,
      );

      // Detect any remaining untracked local-only files in dedicated prototype dir
      if (extractDir !== resolvedDir) {
        const remainingLocalFiles = listPrototypeDirFiles(extractDir).filter(
          (f) => !pulledSet.has(f),
        );
        if (remainingLocalFiles.length > 0) {
          preservedLocalChanges.push(
            `原型目录中保留了 ${remainingLocalFiles.length} 个本地未发布文件`,
          );
        }
      }
    }

    manifest.versions.prototype = detail.prototypeVersion || manifest.versions.prototype;

    // 4. Apply PRD: write remote doc, or clean up / preserve unpublished local doc if remote deleted it
    let syncedReqHash: string | null = null;
    if (detail.hasPrd && prdBuf && nextReqRel && nextReqAbs) {
      fs.mkdirSync(path.dirname(nextReqAbs), { recursive: true });
      fs.writeFileSync(nextReqAbs, prdBuf);
      manifest.requirements = nextReqRel;
      manifest.versions.requirements = prdVersion;
      syncedReqHash = sha256Buffer(prdBuf);
      filesUpdated.push(`PRD ${nextReqRel} (${prdVersion})`);
    } else if (!detail.hasPrd) {
      if (nextReqRel && nextReqAbs && fs.existsSync(nextReqAbs) && fs.statSync(nextReqAbs).isFile()) {
        const localReqHash = sha256Buffer(fs.readFileSync(nextReqAbs));
        if (lastState && lastState.requirementsHash === localReqHash) {
          fs.unlinkSync(nextReqAbs);
          manifest.requirements = null;
          delete manifest.versions.requirements;
          filesUpdated.push(`已移除远端已删除的 PRD ${nextReqRel}`);
        } else {
          preservedLocalChanges.push(`保留本地未发布的 PRD ${nextReqRel}（远端无此文档）`);
        }
      } else {
        manifest.requirements = null;
        delete manifest.versions.requirements;
      }
      syncedReqHash = null;
    }

    // 5. Apply Changelog: write remote doc, or clean up / preserve unpublished local doc if remote deleted it
    let syncedIterHash: string | null = null;
    if (detail.hasChangelog && iterBuf && nextIterRel && nextIterAbs) {
      fs.mkdirSync(path.dirname(nextIterAbs), { recursive: true });
      fs.writeFileSync(nextIterAbs, iterBuf);
      manifest.iteration = nextIterRel;
      manifest.versions.iteration = iterVersion;
      syncedIterHash = sha256Buffer(iterBuf);
      filesUpdated.push(`迭代记录 ${nextIterRel} (${iterVersion})`);
    } else if (!detail.hasChangelog) {
      if (
        nextIterRel &&
        nextIterAbs &&
        fs.existsSync(nextIterAbs) &&
        fs.statSync(nextIterAbs).isFile()
      ) {
        const localIterHash = sha256Buffer(fs.readFileSync(nextIterAbs));
        if (lastState && lastState.iterationHash === localIterHash) {
          fs.unlinkSync(nextIterAbs);
          manifest.iteration = null;
          delete manifest.versions.iteration;
          filesUpdated.push(`已移除远端已删除的迭代记录 ${nextIterRel}`);
        } else {
          preservedLocalChanges.push(`保留本地未发布的迭代记录 ${nextIterRel}（远端无此文档）`);
        }
      } else {
        manifest.iteration = null;
        delete manifest.versions.iteration;
      }
      syncedIterHash = null;
    }

    manifest.targets[targetName] = { projectId: detail.id };
    saveManifest(resolvedDir, manifest);

    // 6. Write sync state reflecting ACTUAL remote-synced content (never mark unpublished local edits as synced)
    const groupPath = resolveEffectiveGroupPath(resolvedDir, manifest, config.workspaceRoot);
    state.projects[stateKey] = {
      projectId: detail.id,
      prototypeHash: pulledProtoHash,
      prototypeFiles: pulledProtoFiles,
      requirementsHash: syncedReqHash,
      iterationHash: syncedIterHash,
      groupPath,
      name: manifest.name,
      prototypeVersion: manifest.versions.prototype,
      requirementsVersion: detail.hasPrd ? manifest.versions.requirements || '' : '',
      iterationVersion: detail.hasChangelog ? manifest.versions.iteration || '' : '',
      remoteUpdatedAt: detail.updatedAt,
      syncedAt: new Date().toISOString(),
    };

    return {
      projectDir: resolvedDir,
      name: manifest.name,
      targetName,
      filesUpdated,
      preservedLocalChanges,
    };
  } finally {
    fs.rmSync(stageRoot, { recursive: true, force: true });
  }
}
