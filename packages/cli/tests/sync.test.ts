import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PmSyncClient, SyncStatusResponse } from '../src/client.js';
import {
  loadGlobalConfig,
  loadSyncState,
  maskToken,
  saveGlobalConfig,
  saveSyncState,
  selectTargets,
  type GlobalSyncConfig,
  type SyncState,
} from '../src/config.js';
import {
  collectProjectAssets,
  discoverManifestDirs,
  loadManifest,
  resolveEffectiveGroupPath,
  saveManifest,
  type ProjectManifest,
} from '../src/manifest.js';
import { pullSingleProject, pushSingleProject } from '../src/sync-engine.js';

const temps: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.PM_SYNC_HOME;
  while (temps.length > 0) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe('pm-sync config & manifest', () => {
  it('saves and loads global multi-target config and masks tokens', () => {
    const home = makeTempDir('pm-sync-home-');
    process.env.PM_SYNC_HOME = home;

    saveGlobalConfig({
      workspaceRoot: home,
      targets: {
        local: { url: 'http://localhost:3080/', token: 'pmh_local_1234567890', enabled: true },
        cloud: {
          url: 'https://example.com/manage/',
          token: 'pmh_cloud_abcdef1234',
          enabled: false,
        },
      },
    });

    const loaded = loadGlobalConfig();
    expect(loaded.workspaceRoot).toBe(path.resolve(home));
    expect(loaded.targets.local?.url).toBe('http://localhost:3080');
    expect(loaded.targets.cloud?.url).toBe('https://example.com/manage');
    expect(selectTargets(loaded).map(([n]) => n)).toEqual(['local']);
    expect(selectTargets(loaded, 'cloud').map(([n]) => n)).toEqual(['cloud']);
    expect(maskToken('pmh_local_1234567890')).toBe('pmh_loca...7890');

    saveSyncState({ projects: {} });
    expect(loadSyncState().projects).toEqual({});
  });

  it('resolves groupPath from workspaceRoot and produces deterministic hashes', () => {
    const ws = makeTempDir('pm-sync-ws-');
    const projDir = path.join(ws, '产品线A', '收银端', '售卖收押');
    const protoDir = path.join(projDir, '原型');
    fs.mkdirSync(protoDir, { recursive: true });
    fs.writeFileSync(path.join(protoDir, 'index.html'), '<h1>Hi</h1>', 'utf8');
    fs.writeFileSync(path.join(projDir, 'prd.md'), '# PRD', 'utf8');

    const manifest: ProjectManifest = {
      version: 1,
      syncKey: 'proj_test01',
      name: '售卖收押',
      groupPathMode: 'auto',
      prototype: './原型',
      requirements: './prd.md',
      iteration: null,
      versions: { prototype: 'R1.0', requirements: 'D1' },
      targets: {},
    };
    saveManifest(projDir, manifest);

    expect(discoverManifestDirs(ws)).toEqual([projDir]);
    expect(resolveEffectiveGroupPath(projDir, manifest, ws)).toEqual(['产品线A', '收银端']);

    const first = collectProjectAssets(projDir, manifest);
    const second = collectProjectAssets(projDir, manifest);
    expect(first.prototype.hash).toBe(second.prototype.hash);
    expect(first.requirements?.hash).toBe(second.requirements?.hash);
  });
});

describe('pm-sync incremental push & pull engine', () => {
  it('creates on first push, skips unchanged, patches metadata, and incrementally uploads PRD edits', async () => {
    const ws = makeTempDir('pm-sync-engine-');
    const projDir = path.join(ws, '自然源', '桌面收银机', '售卖收押');
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(path.join(projDir, 'index.html'), '<h1>v1</h1>', 'utf8');
    fs.writeFileSync(path.join(projDir, 'prd.md'), '# 需求 v1', 'utf8');

    const manifest: ProjectManifest = {
      version: 1,
      syncKey: 'proj_sync01',
      name: '售卖收押',
      groupPathMode: 'auto',
      prototype: './index.html',
      requirements: './prd.md',
      iteration: null,
      versions: { prototype: 'R1.0', requirements: 'D1' },
      targets: {},
    };
    saveManifest(projDir, manifest);

    const config: GlobalSyncConfig = {
      workspaceRoot: ws,
      targets: {
        local: { url: 'http://localhost:3080', token: 'pmh_local_test', enabled: true },
        cloud: { url: 'https://example.com/manage', token: 'pmh_cloud_test', enabled: true },
      },
    };
    const state: SyncState = { projects: {} };

    const remoteByTarget = new Map<string, SyncStatusResponse>();
    const makeEmptyStatus = (): SyncStatusResponse => ({
      user: {
        id: 'u1',
        username: 'admin',
        displayName: '管理员',
        usedBytes: 0,
        quotaBytes: 500 * 1024 * 1024,
      },
      projects: [],
    });
    remoteByTarget.set('http://localhost:3080', makeEmptyStatus());
    remoteByTarget.set('https://example.com/manage', makeEmptyStatus());

    const upsertSpy = vi.fn();
    const patchSpy = vi.fn();

    const clientFactory = (target: { url: string }) => {
      const store = remoteByTarget.get(target.url)!;
      return {
        getProjectPreviewUrl: (id: string) => `${target.url}/p/${id}/`,
        getStatus: async () => store,
        ensureGroupPath: async () => 'grp-1',
        upsertProject: async (payload: Parameters<PmSyncClient['upsertProject']>[0]) => {
          upsertSpy(target.url, payload);
          const existing = store.projects.find((p) => p.syncKey === payload.syncKey);
          const now = new Date().toISOString();
          if (existing) {
            existing.currentRevisionNumber += 1;
            existing.updatedAt = now;
            return {
              action: 'updated' as const,
              projectId: existing.id,
              revisionNumber: existing.currentRevisionNumber,
              updatedAt: now,
            };
          }
          const id = `${target.url.includes('localhost') ? 'loc' : 'cld'}-1`;
          return { action: 'created' as const, projectId: id, revisionNumber: 1, updatedAt: now };
        },
        patchProjectMeta: async (
          id: string,
          patch: Parameters<PmSyncClient['patchProjectMeta']>[1],
        ) => {
          patchSpy(target.url, id, patch);
          return { id, updatedAt: new Date().toISOString() };
        },
        getProjectDetail: async (id: string) => ({
          id,
          name: '售卖收押-改名',
          description: '',
          visibility: 'private' as const,
          groupId: 'grp-1',
          groupName: '桌面收银机',
          prototypeFileName: 'index.html',
          prdFileName: 'prd.md',
          changelogFileName: '',
          prototypeVersion: 'R1.1',
          prdVersion: 'D2',
          changelogVersion: '',
          hasPrd: true,
          hasChangelog: false,
          currentRevisionNumber: 2,
          updatedAt: new Date().toISOString(),
        }),
        getDocument: async () => ({ content: '# 远端最新 PRD', version: 'D2' }),
        downloadLatestPrototype: async () => ({
          buffer: Buffer.from('<h1>remote v2</h1>', 'utf8'),
          contentType: 'text/html; charset=utf-8',
        }),
      } as unknown as PmSyncClient;
    };

    const targets = selectTargets(config);

    // 1. First push -> creates on both local and cloud
    const r1 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(r1.outcomes.map((o) => o.status)).toEqual(['created', 'created']);
    expect(loadManifest(projDir).targets.local?.projectId).toBe('loc-1');
    expect(loadManifest(projDir).targets.cloud?.projectId).toBe('cld-1');
    expect(upsertSpy).toHaveBeenCalledTimes(2);

    // 2. Second push with no changes -> skips on both targets
    const r2 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(r2.outcomes.map((o) => o.status)).toEqual(['skipped', 'skipped']);
    expect(upsertSpy).toHaveBeenCalledTimes(2);
    expect(patchSpy).toHaveBeenCalledTimes(0);

    // 3. Name-only change -> lightweight PATCH without upsert
    const m = loadManifest(projDir);
    m.name = '售卖收押-改名';
    saveManifest(projDir, m);
    const r3 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(r3.outcomes.map((o) => o.status)).toEqual(['meta_updated', 'meta_updated']);
    expect(patchSpy).toHaveBeenCalledTimes(2);
    expect(upsertSpy).toHaveBeenCalledTimes(2);

    // 4. PRD-only edit -> upsert with prototype: null and new requirements
    fs.writeFileSync(path.join(projDir, 'prd.md'), '# 需求 v2', 'utf8');
    const r4 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(r4.outcomes.map((o) => o.status)).toEqual(['updated', 'updated']);
    expect(upsertSpy).toHaveBeenCalledTimes(4);
    const lastUpsertCall = upsertSpy.mock.calls[3]![1];
    expect(lastUpsertCall.prototype).toBeNull();
    expect(lastUpsertCall.requirements).not.toBeNull();

    // 5. Pull from cloud -> writes remote prototype & PRD and next push to cloud skips
    const pulled = await pullSingleProject(
      projDir,
      'cloud',
      config.targets.cloud!,
      config,
      state,
      clientFactory,
    );
    expect(pulled.filesUpdated.length).toBe(2);
    expect(fs.readFileSync(path.join(projDir, 'index.html'), 'utf8')).toBe('<h1>remote v2</h1>');
    expect(fs.readFileSync(path.join(projDir, 'prd.md'), 'utf8')).toBe('# 远端最新 PRD');
  });

  it('auto-detects renamed top-level revision HTML and updated Markdown header versions', async () => {
    const ws = makeTempDir('pm-sync-rename-');
    const projDir = path.join(ws, '自然源智趣数店', '桌面收银机', '售卖', '售卖收押');
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(path.join(projDir, '售卖收押-R1.1.10.html'), '<h1>R1.1.10</h1>', 'utf8');
    fs.writeFileSync(
      path.join(projDir, 'prd.md'),
      '# 售卖收押\n\n> 需求编号：REQ-01｜文档修订：D10｜日期：2026-11-16\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(projDir, '迭代版本说明.md'),
      '# 迭代说明\n\n> 修订：R11｜日期：2026-11-18\n',
      'utf8',
    );

    saveManifest(projDir, {
      version: 1,
      syncKey: 'proj_rename01',
      name: '售卖收押',
      groupPathMode: 'auto',
      prototype: './售卖收押-R1.1.10.html',
      requirements: './prd.md',
      iteration: './迭代版本说明.md',
      versions: { prototype: 'R1.1.10', requirements: 'D10', iteration: 'R11' },
      targets: {},
    });

    const config: GlobalSyncConfig = {
      workspaceRoot: ws,
      targets: {
        local: { url: 'http://localhost:3080', token: 'pmh_local_test', enabled: true },
      },
    };
    const state: SyncState = { projects: {} };
    const statusStore: SyncStatusResponse = {
      user: {
        id: 'u1',
        username: 'admin',
        displayName: '管理员',
        usedBytes: 0,
        quotaBytes: 500 * 1024 * 1024,
      },
      projects: [],
    };
    const upsertPayloads: Array<Parameters<PmSyncClient['upsertProject']>[0]> = [];

    const clientFactory = () =>
      ({
        getProjectPreviewUrl: (id: string) => `http://localhost:3080/p/${id}/`,
        getStatus: async () => statusStore,
        ensureGroupPath: async () => 'grp-1',
        upsertProject: async (payload: Parameters<PmSyncClient['upsertProject']>[0]) => {
          upsertPayloads.push(payload);
          const existing = statusStore.projects.find((p) => p.syncKey === payload.syncKey);
          const now = new Date().toISOString();
          if (existing) {
            existing.currentRevisionNumber += 1;
            if (payload.prototypeVersion) existing.prototypeVersion = payload.prototypeVersion;
            if (payload.prdVersion) existing.prdVersion = payload.prdVersion;
            if (payload.changelogVersion) existing.changelogVersion = payload.changelogVersion;
            return {
              action: 'updated' as const,
              projectId: existing.id,
              revisionNumber: existing.currentRevisionNumber,
              updatedAt: now,
            };
          }
          return { action: 'created' as const, projectId: 'loc-9', revisionNumber: 1, updatedAt: now };
        },
        patchProjectMeta: async (id: string) => ({ id, updatedAt: new Date().toISOString() }),
      }) as unknown as PmSyncClient;

    const targets = selectTargets(config);
    await pushSingleProject(projDir, { config, state, targets, clientFactory });

    // Simulate user releasing R1.1.11 (delete old HTML, add new HTML, bump PRD & changelog headers)
    fs.unlinkSync(path.join(projDir, '售卖收押-R1.1.10.html'));
    fs.writeFileSync(path.join(projDir, '售卖收押-R1.1.11.html'), '<h1>R1.1.11</h1>', 'utf8');
    fs.writeFileSync(
      path.join(projDir, 'prd.md'),
      '# 售卖收押\n\n> 需求编号：REQ-01｜文档修订：D11｜日期：2026-12-04\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(projDir, '迭代版本说明.md'),
      '# 迭代说明\n\n> 修订：R12｜日期：2026-12-04\n',
      'utf8',
    );

    const res2 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(res2.outcomes[0]?.status).toBe('updated');
    expect(upsertPayloads[1]?.prototype?.fileName).toBe('售卖收押-R1.1.11.html');
    expect(upsertPayloads[1]?.prototypeVersion).toBe('R1.1.11');
    expect(upsertPayloads[1]?.prdVersion).toBe('D11');
    expect(upsertPayloads[1]?.changelogVersion).toBe('R12');

    const updatedManifest = loadManifest(projDir);
    expect(updatedManifest.prototype).toBe('./售卖收押-R1.1.11.html');
    expect(updatedManifest.versions).toEqual({
      prototype: 'R1.1.11',
      requirements: 'D11',
      iteration: 'R12',
    });

    // Immediate next push skips cleanly
    const res3 = await pushSingleProject(projDir, { config, state, targets, clientFactory });
    expect(res3.outcomes[0]?.status).toBe('skipped');
  });

  it('removes remotely deleted tracked files, preserves unpublished local docs without falsely marking synced, and enforces project/symlink boundaries', async () => {
    const ws = makeTempDir('pm-sync-pull-safety-');
    const projDir = path.join(ws, '产品A', '收银');
    const protoDir = path.join(projDir, '原型');
    fs.mkdirSync(protoDir, { recursive: true });
    fs.writeFileSync(path.join(protoDir, 'index.html'), '<h1>v1</h1>', 'utf8');
    fs.writeFileSync(path.join(protoDir, 'legacy.js'), 'console.log("old");', 'utf8');
    fs.writeFileSync(path.join(projDir, 'prd.md'), '# 同步过的 PRD', 'utf8');
    fs.writeFileSync(path.join(projDir, 'changelog.md'), '# 同步过的迭代', 'utf8');

    saveManifest(projDir, {
      version: 1,
      syncKey: 'proj_pull_safe',
      name: '收银',
      groupPathMode: 'auto',
      prototype: './原型',
      requirements: './prd.md',
      iteration: './changelog.md',
      versions: { prototype: 'v1.0', requirements: 'D1', iteration: 'R1' },
      targets: { local: { projectId: 'p-100' } },
    });

    const config: GlobalSyncConfig = {
      workspaceRoot: ws,
      targets: {
        local: { url: 'http://localhost:3080', token: 'pmh_local_test', enabled: true },
      },
    };
    const state: SyncState = { projects: {} };

    // Simulate initial push state where index.html + legacy.js + prd.md + changelog.md were synced
    const initialAssets = collectProjectAssets(projDir, loadManifest(projDir));
    state.projects['proj_pull_safe::local'] = {
      projectId: 'p-100',
      prototypeHash: initialAssets.prototype.hash,
      prototypeFiles: ['index.html', 'legacy.js'],
      requirementsHash: initialAssets.requirements!.hash,
      iterationHash: initialAssets.iteration!.hash,
      groupPath: ['产品A'],
      name: '收银',
      prototypeVersion: 'v1.0',
      requirementsVersion: 'D1',
      iterationVersion: 'R1',
      remoteUpdatedAt: '2026-12-01T00:00:00.000Z',
      syncedAt: '2026-12-01T00:00:00.000Z',
    };

    // Edit changelog.md locally (unpublished local change), leave prd.md unmodified
    fs.writeFileSync(path.join(projDir, 'changelog.md'), '# 本地未发布改动', 'utf8');

    // Remote v2 deleted legacy.js, deleted PRD, and deleted Changelog
    const remoteZip = new AdmZip();
    remoteZip.addFile('index.html', Buffer.from('<h1>remote v2</h1>'));

    const makeClient = (overrides: Record<string, unknown> = {}) =>
      (() =>
        ({
          getProjectPreviewUrl: (id: string) => `http://localhost:3080/p/${id}/`,
          getStatus: async () => ({
            user: {
              id: 'u1',
              username: 'admin',
              displayName: '管理员',
              usedBytes: 0,
              quotaBytes: 500 * 1024 * 1024,
            },
            projects: [
              {
                id: 'p-100',
                name: '收银',
                syncKey: 'proj_pull_safe',
                prototypeVersion: 'v2.0',
                prdVersion: '',
                changelogVersion: '',
                currentRevisionNumber: 2,
                updatedAt: '2026-12-07T00:00:00.000Z',
              },
            ],
          }),
          getProjectDetail: async () => ({
            id: 'p-100',
            name: '收银',
            description: '',
            visibility: 'private',
            groupId: null,
            groupName: null,
            prototypeFileName: '原型.zip',
            prdFileName: '',
            changelogFileName: '',
            prototypeVersion: 'v2.0',
            prdVersion: '',
            changelogVersion: '',
            hasPrd: false,
            hasChangelog: false,
            currentRevisionNumber: 2,
            updatedAt: '2026-12-07T00:00:00.000Z',
            ...(overrides.detail as object | undefined),
          }),
          downloadLatestPrototype: async () => ({
            buffer: remoteZip.toBuffer(),
            contentType: 'application/zip',
            ...(overrides.proto as object | undefined),
          }),
          getDocument: async () => ({ content: '# remote doc', version: 'D2' }),
        }) as unknown as PmSyncClient);

    const pullRes = await pullSingleProject(
      projDir,
      'local',
      config.targets.local!,
      config,
      state,
      makeClient(),
    );

    // 1. Tracked legacy.js deleted on remote is removed locally
    expect(fs.existsSync(path.join(protoDir, 'legacy.js'))).toBe(false);
    expect(fs.readFileSync(path.join(protoDir, 'index.html'), 'utf8')).toBe('<h1>remote v2</h1>');

    // 2. Unmodified prd.md deleted on remote is removed locally and cleared from manifest/state
    expect(fs.existsSync(path.join(projDir, 'prd.md'))).toBe(false);
    expect(loadManifest(projDir).requirements).toBeNull();
    expect(state.projects['proj_pull_safe::local']?.requirementsHash).toBeNull();

    // 3. Unpublished local changelog.md is PRESERVED, and sync state records null (NOT local hash!)
    expect(fs.readFileSync(path.join(projDir, 'changelog.md'), 'utf8')).toBe('# 本地未发布改动');
    expect(loadManifest(projDir).iteration).toBe('./changelog.md');
    expect(state.projects['proj_pull_safe::local']?.iterationHash).toBeNull();
    expect(pullRes.preservedLocalChanges.length).toBeGreaterThan(0);

    // 4. Malicious remote prdFileName traversal is rejected before touching local files
    await expect(
      pullSingleProject(
        projDir,
        'local',
        config.targets.local!,
        config,
        state,
        makeClient({
          detail: { hasPrd: true, prdFileName: '../../escaped.md', prdVersion: 'D9' },
        }),
      ),
    ).rejects.toThrow(/非法文件名/);
    expect(fs.existsSync(path.join(ws, 'escaped.md'))).toBe(false);

    // 5. Symlink inside prototype directory pointing outside project root is rejected before writing
    const outsideDir = makeTempDir('pm-sync-outside-');
    fs.symlinkSync(outsideDir, path.join(protoDir, 'evil-link'));
    const linkZip = new AdmZip();
    linkZip.addFile('index.html', Buffer.from('<h1>v3</h1>'));
    linkZip.addFile('evil-link/pwn.txt', Buffer.from('pwned'));

    await expect(
      pullSingleProject(
        projDir,
        'local',
        config.targets.local!,
        config,
        state,
        makeClient({
          proto: { buffer: linkZip.toBuffer(), contentType: 'application/zip' },
        }),
      ),
    ).rejects.toThrow(/符号链接/);
    expect(fs.existsSync(path.join(outsideDir, 'pwn.txt'))).toBe(false);
    // Staging ensured index.html was NOT overwritten when boundary check failed
    expect(fs.readFileSync(path.join(protoDir, 'index.html'), 'utf8')).toBe('<h1>remote v2</h1>');
  });
});
