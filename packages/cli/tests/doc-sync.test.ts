import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ServerInstance } from '../../../apps/server/src/app.js';
import { PmSyncClient } from '../src/client.js';
import type { DocumentSyncEntry, SyncState, SyncTargetConfig } from '../src/config.js';
import { pullRegisteredDocuments, pushRegisteredDocuments } from '../src/doc-sync-engine.js';

function extractCookies(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [String(raw)];
  return list.map((c) => String(c).split(';')[0]).join('; ');
}

describe('pm-sync standalone document dual-target incremental sync', () => {
  let tmpDir: string;
  let localServer: ServerInstance;
  let cloudServer: ServerInstance;
  let localTarget: SyncTargetConfig;
  let cloudTarget: SyncTargetConfig;
  let docPath: string;

  async function bootTarget(dirName: string): Promise<{ server: ServerInstance; target: SyncTargetConfig }> {
    const dataDir = path.join(tmpDir, dirName);
    const server = await createServer({
      nodeEnv: 'test',
      dataDir,
      initAdminUsername: 'admin',
      initAdminPassword: 'AdminPassword!2026',
    });

    const address = await server.app.listen({ host: '127.0.0.1', port: 0 });
    const capRes = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const { token, codeForTest } = capRes.json() as { token: string; codeForTest: string };
    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'admin',
        password: 'AdminPassword!2026',
        captchaCode: codeForTest,
        captchaToken: token,
      },
    });
    const cookie = extractCookies(loginRes.headers);
    const tokRes = await server.app.inject({
      method: 'POST',
      url: '/api/profile/sync-tokens',
      headers: { cookie },
      payload: { name: 'cli-test' },
    });
    const syncToken = (tokRes.json() as { token: string }).token;

    return {
      server,
      target: { url: address, token: syncToken, enabled: true },
    };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-sync-docs-test-'));
    const a = await bootTarget('local-data');
    const b = await bootTarget('cloud-data');
    localServer = a.server;
    cloudServer = b.server;
    localTarget = a.target;
    cloudTarget = b.target;

    docPath = path.join(tmpDir, '交付文案口径字典.md');
    fs.writeFileSync(docPath, '# 交付文案口径字典\n- 储值余额：统一叫法\n', 'utf8');
  });

  afterAll(async () => {
    await localServer.close();
    await cloudServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pushes incrementally to both local and cloud, skips unchanged, updates on edit, and pulls back', async () => {
    const state: SyncState = { projects: {}, documents: {} };
    const entries: DocumentSyncEntry[] = [
      {
        syncKey: 'doc_copy_dict',
        name: '【全局】交互文案口径字典',
        filePath: docPath,
        groupPath: ['长期维护口径与清单', '交互文案口径分卷'],
        groupColors: ['#0D9488', '#06B6D4'],
        description: '长期维护字典',
      },
    ];
    const targets: Array<[string, SyncTargetConfig]> = [
      ['local', localTarget],
      ['cloud', cloudTarget],
    ];

    // 1. First push -> created on both targets
    const r1 = await pushRegisteredDocuments(entries, { state, targets });
    expect(r1[0]!.outcomes.map((o) => o.status)).toEqual(['created', 'created']);

    // 2. Second push without edits -> skipped on both targets
    const r2 = await pushRegisteredDocuments(entries, { state, targets });
    expect(r2[0]!.outcomes.map((o) => o.status)).toEqual(['skipped', 'skipped']);

    // 3. Edit local file -> updated to R2 on both targets
    fs.writeFileSync(docPath, '# 交付文案口径字典\n- 储值余额：统一叫法\n- 积分余额：可用积分\n', 'utf8');
    const r3 = await pushRegisteredDocuments(entries, { state, targets });
    expect(r3[0]!.outcomes.map((o) => o.status)).toEqual(['updated', 'updated']);
    expect(r3[0]!.outcomes[0]!.revisionNumber).toBe(2);
    expect(r3[0]!.outcomes[1]!.revisionNumber).toBe(2);

    // 4. Verify status endpoint reports synced document on both targets
    const localStatus = await new PmSyncClient(localTarget).getStatus();
    const cloudStatus = await new PmSyncClient(cloudTarget).getStatus();
    expect(localStatus.documents?.length).toBe(1);
    expect(cloudStatus.documents?.length).toBe(1);

    // 5. Pull back to a fresh file path
    const pulledPath = path.join(tmpDir, 'pulled.md');
    const pullState: SyncState = { projects: {}, documents: {} };
    const pulled = await pullRegisteredDocuments(
      [{ ...entries[0]!, filePath: pulledPath }],
      { state: pullState, targets: [['local', localTarget]] },
    );
    expect(pulled[0]!.status).toBe('pulled');
    expect(fs.readFileSync(pulledPath, 'utf8')).toContain('积分余额');
  });
});
