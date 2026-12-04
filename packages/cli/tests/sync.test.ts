import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
});
