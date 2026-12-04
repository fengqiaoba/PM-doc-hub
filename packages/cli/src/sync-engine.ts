import fs from 'node:fs';
import path from 'node:path';
import { extractZipBufferSafely, sha256Buffer } from './archiver.js';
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

        ctx.state.projects[stateKey] = {
          projectId: created.projectId,
          prototypeHash: assets.prototype.hash,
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

        ctx.state.projects[stateKey] = {
          projectId: remoteProject.id,
          prototypeHash: assets.prototype.hash,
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

      ctx.state.projects[stateKey] = {
        projectId: updated.projectId,
        prototypeHash: assets.prototype.hash,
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

  const statusRes = await client.getStatus();
  const mappedId = manifest.targets[targetName]?.projectId ?? null;
  const matched =
    (mappedId && statusRes.projects.find((p) => p.id === mappedId)) ||
    statusRes.projects.find((p) => p.syncKey === manifest.syncKey);
  if (!matched) {
    throw new Error(`在目标 [${targetName}] 中未找到对应项目 (syncKey: ${manifest.syncKey})`);
  }

  const detail = await client.getProjectDetail(matched.id);
  const filesUpdated: string[] = [];

  const protoDownload = await client.downloadLatestPrototype(detail.id);
  const protoAbs = path.resolve(resolvedDir, manifest.prototype);
  const targetLooksHtml = /\.html?$/i.test(manifest.prototype);

  if (targetLooksHtml && protoDownload.contentType.includes('text/html')) {
    fs.mkdirSync(path.dirname(protoAbs), { recursive: true });
    fs.writeFileSync(protoAbs, protoDownload.buffer);
    filesUpdated.push(`原型 ${manifest.prototype}`);
  } else {
    const extractDir = targetLooksHtml ? path.dirname(protoAbs) : protoAbs;
    const count = extractZipBufferSafely(protoDownload.buffer, extractDir);
    filesUpdated.push(`原型包 ${manifest.prototype} (${count} 个文件)`);
  }

  manifest.versions.prototype = detail.prototypeVersion || manifest.versions.prototype;

  let reqHash: string | null = null;
  if (detail.hasPrd) {
    const prd = await client.getDocument(detail.id, 'prd');
    const reqRel = manifest.requirements || `./${detail.prdFileName || '需求说明书.md'}`;
    const reqAbs = path.resolve(resolvedDir, reqRel);
    fs.mkdirSync(path.dirname(reqAbs), { recursive: true });
    const buf = Buffer.from(prd.content, 'utf8');
    fs.writeFileSync(reqAbs, buf);
    manifest.requirements = reqRel;
    manifest.versions.requirements = prd.version || detail.prdVersion || 'v1.0';
    reqHash = sha256Buffer(buf);
    filesUpdated.push(`PRD ${reqRel} (${manifest.versions.requirements})`);
  }

  let iterHash: string | null = null;
  if (detail.hasChangelog) {
    const cl = await client.getDocument(detail.id, 'changelog');
    const iterRel = manifest.iteration || `./${detail.changelogFileName || '迭代记录.md'}`;
    const iterAbs = path.resolve(resolvedDir, iterRel);
    fs.mkdirSync(path.dirname(iterAbs), { recursive: true });
    const buf = Buffer.from(cl.content, 'utf8');
    fs.writeFileSync(iterAbs, buf);
    manifest.iteration = iterRel;
    manifest.versions.iteration = cl.version || detail.changelogVersion || 'v1.0';
    iterHash = sha256Buffer(buf);
    filesUpdated.push(`迭代记录 ${iterRel} (${manifest.versions.iteration})`);
  }

  manifest.targets[targetName] = { projectId: detail.id };
  saveManifest(resolvedDir, manifest);

  // Refresh state hashes from freshly written files so subsequent push skips cleanly
  const refreshedAssets = collectProjectAssets(resolvedDir, manifest);
  const groupPath = resolveEffectiveGroupPath(resolvedDir, manifest, config.workspaceRoot);
  state.projects[`${manifest.syncKey}::${targetName}`] = {
    projectId: detail.id,
    prototypeHash: refreshedAssets.prototype.hash,
    requirementsHash: reqHash ?? refreshedAssets.requirements?.hash ?? null,
    iterationHash: iterHash ?? refreshedAssets.iteration?.hash ?? null,
    groupPath,
    name: manifest.name,
    prototypeVersion: manifest.versions.prototype,
    requirementsVersion: manifest.versions.requirements || '',
    iterationVersion: manifest.versions.iteration || '',
    remoteUpdatedAt: detail.updatedAt,
    syncedAt: new Date().toISOString(),
  };

  return {
    projectDir: resolvedDir,
    name: manifest.name,
    targetName,
    filesUpdated,
  };
}
