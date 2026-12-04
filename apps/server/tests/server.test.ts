import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ServerInstance } from '../src/app.js';

function buildMultipartPayload(
  fields: Record<string, string>,
  files: Array<{ name: string; filename: string; contentType: string; data: Buffer }>,
): { body: Buffer; contentType: string } {
  const boundary = `----PmDocHubBoundary${Date.now()}${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(file.data);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function extractCookies(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [String(raw)];
  return list.map((c) => String(c).split(';')[0]).join('; ');
}

describe('PM Doc Hub server integration', () => {
  let tmpDir: string;
  let server: ServerInstance;
  let adminCookie = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-doc-hub-srv-'));
    server = await createServer({
      nodeEnv: 'test',
      dataDir: tmpDir,
      initAdminUsername: 'admin',
      initAdminPassword: 'AdminPassword123',
      jwtSecret: 'test-jwt-secret-12345678901234567890',
      encryptionKey: 'test-aes-secret-12345678901234567890',
    });
  });

  afterAll(async () => {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('checks health, captcha, and admin login', async () => {
    const health = await server.app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    const captchaRes = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    expect(captchaRes.statusCode).toBe(200);
    const { token, codeForTest } = captchaRes.json();
    expect(codeForTest).toHaveLength(4);

    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'admin',
        password: 'AdminPassword123',
        captchaCode: codeForTest,
        captchaToken: token,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().user.role).toBe('super_admin');
    adminCookie = extractCookies(loginRes.headers);
    expect(adminCookie).toContain('pmh_session=');
  });

  it('supports groups CRUD, custom color, sibling reorder, and safe delete', async () => {
    const g1 = await server.app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { cookie: adminCookie },
      payload: { name: '分组A', color: '#2563eb' },
    });
    expect(g1.statusCode).toBe(201);
    const idA = g1.json().item.id;

    const g2 = await server.app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { cookie: adminCookie },
      payload: { name: '分组B', color: '#059669' },
    });
    const idB = g2.json().item.id;

    const gChild = await server.app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { cookie: adminCookie },
      payload: { name: '子分组A1', parentId: idA, color: '#e11d48' },
    });
    const idChild = gChild.json().item.id;

    // Move B up before A
    const reorderRes = await server.app.inject({
      method: 'POST',
      url: `/api/groups/${idB}/reorder`,
      headers: { cookie: adminCookie },
      payload: { direction: 'up' },
    });
    expect(reorderRes.statusCode).toBe(200);
    expect(reorderRes.json().moved).toBe(true);

    // Delete A -> child A1 should be promoted to root (parentId: null)
    const delRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/groups/${idA}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);

    const listRes = await server.app.inject({
      method: 'GET',
      url: '/api/groups',
      headers: { cookie: adminCookie },
    });
    const promoted = listRes.json().items.find((g: { id: string }) => g.id === idChild);
    expect(promoted.parentId).toBeNull();
  });

  it('uploads project, updates revision, computes side-by-side diff, restores, and verifies share gate', async () => {
    const zip1 = new AdmZip();
    zip1.addFile('proto/index.html', Buffer.from('<html><body><h1>V1</h1></body></html>'));
    const createPayload = buildMultipartPayload(
      {
        name: '交易结算重构',
        description: '核心结算原型',
        visibility: 'public',
        prototypeVersion: 'v1.0',
        prdVersion: '1.0',
        changelogVersion: '1.0',
        note: '初版发布',
      },
      [
        {
          name: 'prototype',
          filename: 'proto-v1.zip',
          contentType: 'application/zip',
          data: zip1.toBuffer(),
        },
        {
          name: 'prdFile',
          filename: 'prd.md',
          contentType: 'text/markdown',
          data: Buffer.from('# 结算需求\n- 支持支付宝\n', 'utf8'),
        },
        {
          name: 'changelogFile',
          filename: 'changelog.md',
          contentType: 'text/markdown',
          data: Buffer.from('## v1.0\n- 初始化需求\n', 'utf8'),
        },
      ],
    );

    const createRes = await server.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: adminCookie, 'content-type': createPayload.contentType },
      payload: createPayload.body,
    });
    expect(createRes.statusCode).toBe(201);
    const project = createRes.json().item;
    expect(project.entryFile).toBe('index.html');
    expect(project.currentRevisionNumber).toBe(1);

    // Access prototype via /p/:id/ -> increments PV/UV
    const protoHit = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    expect(protoHit.statusCode).toBe(200);
    expect(protoHit.body).toContain('<h1>V1</h1>');

    // Update project with v2 HTML and updated PRD
    const updatePayload = buildMultipartPayload(
      {
        prototypeVersion: 'v2.0',
        prdVersion: '2.0',
        note: '新增微信支付',
      },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from('<html><body><h1>V2</h1></body></html>'),
        },
        {
          name: 'prdFile',
          filename: 'prd.md',
          contentType: 'text/markdown',
          data: Buffer.from('# 结算需求\n- 支持支付宝\n- 支持微信支付\n', 'utf8'),
        },
      ],
    );

    const updateRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/update`,
      headers: { cookie: adminCookie, 'content-type': updatePayload.contentType },
      payload: updatePayload.body,
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().item.currentRevisionNumber).toBe(2);

    // Check revisions & diff
    const revsRes = await server.app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/revisions`,
      headers: { cookie: adminCookie },
    });
    const revs = revsRes.json().items;
    expect(revs).toHaveLength(2);
    const rev2 = revs[0];
    const rev1 = revs[1];

    const diffRes = await server.app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/revisions/diff?from=${rev1.id}&to=${rev2.id}`,
      headers: { cookie: adminCookie },
    });
    expect(diffRes.statusCode).toBe(200);
    expect(diffRes.json().prdDiff.added).toBe(1);
    expect(diffRes.json().metadataChanges.length).toBeGreaterThanOrEqual(2);

    // Non-destructive restore to v.1 -> creates v.3
    const restoreRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/revisions/${rev1.id}/restore`,
      headers: { cookie: adminCookie },
      payload: { note: '回滚至 v.1' },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().item.currentRevisionNumber).toBe(3);

    const protoAfterRestore = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    expect(protoAfterRestore.body).toContain('<h1>V1</h1>');

    // Enable password-protected share and test cookie invalidation on password change
    const shareRes = await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/share`,
      headers: { cookie: adminCookie },
      payload: { shareEnabled: true, sharePassword: 'secret123' },
    });
    expect(shareRes.statusCode).toBe(200);
    const share = shareRes.json().share;
    expect(share.sharePassword).toBe('secret123');

    // Unauthenticated hit redirects to share-gate
    const gateRedirect = await server.app.inject({
      method: 'GET',
      url: `/s/${share.shareCode}/`,
    });
    expect(gateRedirect.statusCode).toBe(302);
    expect(gateRedirect.headers.location).toBe(`/share-gate/${share.shareCode}`);

    // Verify share password
    const verifyRes = await server.app.inject({
      method: 'POST',
      url: `/api/share/${share.shareCode}/verify`,
      payload: { password: 'secret123' },
    });
    expect(verifyRes.statusCode).toBe(200);
    const shareCookie = extractCookies(verifyRes.headers);

    const shareHit = await server.app.inject({
      method: 'GET',
      url: `/s/${share.shareCode}/`,
      headers: { cookie: shareCookie },
    });
    expect(shareHit.statusCode).toBe(200);
    expect(shareHit.body).toContain('<h1>V1</h1>');

    // Change share password -> bumps shareVersion -> old shareCookie must be rejected
    await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/share`,
      headers: { cookie: adminCookie },
      payload: { sharePassword: 'newpass456' },
    });

    const staleHit = await server.app.inject({
      method: 'GET',
      url: `/s/${share.shareCode}/`,
      headers: { cookie: shareCookie },
    });
    expect(staleHit.statusCode).toBe(302);
  });

  it('supports sync token authentication, group ensure, project upsert, and online SQLite backup', async () => {
    const tokenRes = await server.app.inject({
      method: 'POST',
      url: '/api/profile/sync-tokens',
      headers: { cookie: adminCookie },
      payload: { name: 'MacBook CLI' },
    });
    expect(tokenRes.statusCode).toBe(201);
    const bearer = `Bearer ${tokenRes.json().token}`;

    const ensureRes = await server.app.inject({
      method: 'POST',
      url: '/api/sync/groups/ensure',
      headers: { authorization: bearer },
      payload: { pathSegments: ['2026规划', '移动端'] },
    });
    expect(ensureRes.statusCode).toBe(200);
    const groupId = ensureRes.json().groupId;
    expect(groupId).toBeTruthy();

    const syncPayload = buildMultipartPayload(
      {
        syncKey: '2026规划/移动端/首页改版',
        name: '首页改版',
        groupId,
        prototypeVersion: 'v1.0',
      },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from('<h1>Sync v1</h1>'),
        },
      ],
    );

    const upsert1 = await server.app.inject({
      method: 'POST',
      url: '/api/sync/projects/upsert',
      headers: { authorization: bearer, 'content-type': syncPayload.contentType },
      payload: syncPayload.body,
    });
    expect(upsert1.statusCode).toBe(201);
    expect(upsert1.json().action).toBe('created');

    // Trigger manual SQLite online backup
    const backupRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/analytics/backup',
      headers: { cookie: adminCookie },
    });
    expect(backupRes.statusCode).toBe(200);
    expect(backupRes.json().backup.lastStatus).toBe('success');
    expect(backupRes.json().backup.backupCount).toBe(1);

    // Check analytics overview
    const analyticsRes = await server.app.inject({
      method: 'GET',
      url: '/api/admin/analytics/overview',
      headers: { cookie: adminCookie },
    });
    expect(analyticsRes.statusCode).toBe(200);
    expect(analyticsRes.json().summary.projectCount).toBeGreaterThanOrEqual(2);
    expect(analyticsRes.json().backup.lastStatus).toBe('success');
  });
});
