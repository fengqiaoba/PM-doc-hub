import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ServerInstance } from '../src/app.js';
import {
  signPrototypeGrantToken,
  verifyPrototypeGrantTokenWithStatus,
} from '../src/security/jwt.js';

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

    // Access prototype via /p/:id/ -> redirects to sandboxed /_proto/:grantToken/...
    const protoRedirect = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    expect(protoRedirect.statusCode).toBe(302);
    expect(protoRedirect.headers.location).toMatch(/^\/_proto\/[^/]+\/index\.html$/);

    const protoHit = await server.app.inject({
      method: 'GET',
      url: String(protoRedirect.headers.location),
    });
    expect(protoHit.statusCode).toBe(200);
    expect(protoHit.body).toContain('<h1>V1</h1>');
    expect(String(protoHit.headers['content-security-policy'])).toContain('sandbox');
    expect(String(protoHit.headers['content-security-policy'])).not.toContain('allow-same-origin');
    expect(protoHit.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(protoHit.headers['referrer-policy']).toBe('no-referrer');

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

    const protoAfterRestoreRedirect = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    expect(protoAfterRestoreRedirect.statusCode).toBe(302);
    const protoAfterRestore = await server.app.inject({
      method: 'GET',
      url: String(protoAfterRestoreRedirect.headers.location),
    });
    expect(protoAfterRestore.statusCode).toBe(200);
    expect(protoAfterRestore.body).toContain('<h1>V1</h1>');

    // Enable password-protected share and test cookie & grant token invalidation on password change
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

    const shareRedirect = await server.app.inject({
      method: 'GET',
      url: `/s/${share.shareCode}/`,
      headers: { cookie: shareCookie },
    });
    expect(shareRedirect.statusCode).toBe(302);
    const shareSandboxedUrl = String(shareRedirect.headers.location);
    expect(shareSandboxedUrl).toMatch(/^\/_proto\/[^/]+\/index\.html$/);

    const shareHit = await server.app.inject({
      method: 'GET',
      url: shareSandboxedUrl,
    });
    expect(shareHit.statusCode).toBe(200);
    expect(shareHit.body).toContain('<h1>V1</h1>');
    expect(String(shareHit.headers['content-security-policy'])).toContain('sandbox');
    expect(String(shareHit.headers['content-security-policy'])).not.toContain('allow-same-origin');

    // Change share password -> bumps shareVersion -> old shareCookie AND old sandbox grant URL must be rejected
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
    expect(staleHit.headers.location).toBe(`/share-gate/${share.shareCode}`);

    const staleGrantHit = await server.app.inject({
      method: 'GET',
      url: shareSandboxedUrl,
      headers: { accept: 'text/html' },
    });
    expect(staleGrantHit.statusCode).toBe(302);
    expect(staleGrantHit.headers.location).toBe(`/share-gate/${share.shareCode}`);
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

  it('returns unassigned user counts and filters unassigned users by departmentId=unassigned', async () => {
    const deptRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
      payload: { name: '测试产品部' },
    });
    expect(deptRes.statusCode).toBe(201);
    const deptId = deptRes.json().item.id as string;

    const assignedUserRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'assigned_member',
        displayName: '已分配成员',
        password: 'Password@123',
        role: 'member',
        departmentId: deptId,
        quotaMb: 500,
      },
    });
    expect(assignedUserRes.statusCode).toBe(201);

    const unassignedUserRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'unassigned_member',
        displayName: '未分配成员',
        password: 'Password@123',
        role: 'member',
        departmentId: null,
        quotaMb: 500,
      },
    });
    expect(unassignedUserRes.statusCode).toBe(201);
    const unassignedUserId = unassignedUserRes.json().item.id as string;

    const deptsListRes = await server.app.inject({
      method: 'GET',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
    });
    expect(deptsListRes.statusCode).toBe(200);
    const deptsBody = deptsListRes.json();
    expect(deptsBody.unassignedUsers).toBeGreaterThanOrEqual(1);
    expect(deptsBody.totalUsers).toBeGreaterThanOrEqual(deptsBody.unassignedUsers + 1);

    const unassignedListRes = await server.app.inject({
      method: 'GET',
      url: '/api/admin/users?departmentId=unassigned',
      headers: { cookie: adminCookie },
    });
    expect(unassignedListRes.statusCode).toBe(200);
    const unassignedItems = unassignedListRes.json().items as Array<{
      id: string;
      departmentId: string | null;
    }>;
    expect(unassignedItems.length).toBe(deptsBody.unassignedUsers);
    expect(unassignedItems.every((u) => u.departmentId === null)).toBe(true);
    expect(unassignedItems.some((u) => u.id === unassignedUserId)).toBe(true);

    // Assigning the user to the department decreases unassignedUsers by 1
    const patchRes = await server.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${unassignedUserId}`,
      headers: { cookie: adminCookie },
      payload: { departmentId: deptId },
    });
    expect(patchRes.statusCode).toBe(200);

    const afterDeptsRes = await server.app.inject({
      method: 'GET',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
    });
    expect(afterDeptsRes.json().unassignedUsers).toBe(deptsBody.unassignedUsers - 1);
  });

  it('soft-deletes users without removing their historical projects and blocks future access', async () => {
    // Admin cannot delete themselves
    const meRes = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: adminCookie },
    });
    const adminId = meRes.json().user.id as string;
    const selfDelRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${adminId}`,
      headers: { cookie: adminCookie },
    });
    expect(selfDelRes.statusCode).toBe(400);

    // Create a member who will log in and upload a project before being soft-deleted
    const createRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'soft_del_user',
        displayName: '待逻辑删除成员',
        password: 'Password@123',
        role: 'member',
        departmentId: null,
        quotaMb: 500,
        mustChangePassword: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const userId = createRes.json().item.id as string;

    const cap = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'soft_del_user',
        password: 'Password@123',
        captchaCode: cap.json().codeForTest,
        captchaToken: cap.json().token,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const memberCookie = extractCookies(loginRes.headers);

    const payload = buildMultipartPayload(
      {
        name: '离职成员历史原型',
        visibility: 'public',
        prototypeVersion: 'v1.0',
      },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from('<h1>Preserved Prototype</h1>'),
        },
      ],
    );
    const uploadRes = await server.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: memberCookie, 'content-type': payload.contentType },
      payload: payload.body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const projectId = uploadRes.json().item.id as string;

    const beforeDepts = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/departments',
        headers: { cookie: adminCookie },
      })
    ).json();

    // Soft-delete the user
    const delRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${userId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().ok).toBe(true);

    // Repeating delete returns 404
    const delAgainRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${userId}`,
      headers: { cookie: adminCookie },
    });
    expect(delAgainRes.statusCode).toBe(404);

    // User is hidden from admin list and excluded from department user counts
    const usersList = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users',
        headers: { cookie: adminCookie },
      })
    ).json().items as Array<{ id: string }>;
    expect(usersList.some((u) => u.id === userId)).toBe(false);

    const afterDepts = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/departments',
        headers: { cookie: adminCookie },
      })
    ).json();
    expect(afterDepts.totalUsers).toBe(beforeDepts.totalUsers - 1);
    expect(afterDepts.unassignedUsers).toBe(beforeDepts.unassignedUsers - 1);

    // Existing cookie session is rejected immediately
    const staleMeRes = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: memberCookie },
    });
    expect(staleMeRes.statusCode).toBe(401);

    // User cannot log in again
    const cap2 = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const reloginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'soft_del_user',
        password: 'Password@123',
        captchaCode: cap2.json().codeForTest,
        captchaToken: cap2.json().token,
      },
    });
    expect(reloginRes.statusCode).toBe(401);

    // Historical prototype is still preserved (logical delete, not cascade delete)
    const preservedProjRes = await server.app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}`,
      headers: { cookie: adminCookie },
    });
    expect(preservedProjRes.statusCode).toBe(200);
    expect(preservedProjRes.json().item.ownerName).toBe('待逻辑删除成员');

    // Original username can be reused for a new user
    const recreateRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'soft_del_user',
        displayName: '复用账号新成员',
        password: 'Password@123',
        role: 'member',
        departmentId: null,
        quotaMb: 500,
      },
    });
    expect(recreateRes.statusCode).toBe(201);
  });

  it('isolates public, private, shared, and historical prototypes with sandbox headers, relative assets, and Origin:null API guard', async () => {
    const zip = new AdmZip();
    zip.addFile('index.html', Buffer.from('<html><script src="./assets/app.js"></script><h1>ISO-V1</h1></html>'));
    zip.addFile('assets/app.js', Buffer.from('window.__loaded = "ok";'));

    const payload = buildMultipartPayload(
      { name: '源隔离验证原型', visibility: 'private', prototypeVersion: 'v1.0' },
      [
        {
          name: 'prototype',
          filename: 'iso.zip',
          contentType: 'application/zip',
          data: zip.toBuffer(),
        },
      ],
    );

    const createRes = await server.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: adminCookie, 'content-type': payload.contentType },
      payload: payload.body,
    });
    expect(createRes.statusCode).toBe(201);
    const project = createRes.json().item;

    // 1. Private prototype: unauthenticated denied; authenticated redirects to /_proto/:token/...
    const guestPrivate = await server.app.inject({ method: 'GET', url: `/p/${project.id}/` });
    expect(guestPrivate.statusCode).toBe(302);
    expect(guestPrivate.headers.location).toBe('/login');

    const privRedirect = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    expect(privRedirect.statusCode).toBe(302);
    const privEntryUrl = String(privRedirect.headers.location);
    const privBasePrefix = privEntryUrl.replace(/\/index\.html$/, '');

    // Relative static asset works WITHOUT cookies on /_proto/:token/*
    const assetRes = await server.app.inject({
      method: 'GET',
      url: `${privBasePrefix}/assets/app.js`,
    });
    expect(assetRes.statusCode).toBe(200);
    expect(assetRes.body).toContain('window.__loaded');
    expect(String(assetRes.headers['content-security-policy'])).toContain('sandbox');
    expect(assetRes.headers['access-control-allow-origin']).toBe('*');

    // 2. Historical revision /r/:revId/ serves sandboxed HTML and relative static assets
    const revs = (
      await server.app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}/revisions`,
        headers: { cookie: adminCookie },
      })
    ).json().items;
    const rev1Id = revs[0].id as string;

    const revRedirect = await server.app.inject({
      method: 'GET',
      url: `/r/${rev1Id}/`,
      headers: { cookie: adminCookie },
    });
    expect(revRedirect.statusCode).toBe(302);
    const revEntryUrl = String(revRedirect.headers.location);
    const revAssetRes = await server.app.inject({
      method: 'GET',
      url: revEntryUrl.replace(/\/index\.html$/, '/assets/app.js'),
    });
    expect(revAssetRes.statusCode).toBe(200);
    expect(revAssetRes.body).toContain('window.__loaded');

    // 3. Public prototype accessible by guest via sandboxed /_proto/:token/*
    await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
      payload: { visibility: 'public' },
    });
    const pubRedirect = await server.app.inject({ method: 'GET', url: `/p/${project.id}/` });
    expect(pubRedirect.statusCode).toBe(302);
    const pubEntryUrl = String(pubRedirect.headers.location);
    const pubHit = await server.app.inject({ method: 'GET', url: pubEntryUrl });
    expect(pubHit.statusCode).toBe(200);
    expect(pubHit.body).toContain('ISO-V1');

    // Switching back to private immediately revokes the guest grant token
    await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}`,
      headers: { cookie: adminCookie },
      payload: { visibility: 'private' },
    });
    const revokedPubHit = await server.app.inject({
      method: 'GET',
      url: pubEntryUrl.replace(/\/index\.html$/, '/assets/app.js'),
    });
    expect(revokedPubHit.statusCode).toBe(403);

    // 4. Expired share revokes grant token immediately
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const shareEnableRes = await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/share`,
      headers: { cookie: adminCookie },
      payload: { shareEnabled: true, shareExpiresAt: futureIso },
    });
    const shareCode = shareEnableRes.json().share.shareCode as string;
    const shareRedirect = await server.app.inject({ method: 'GET', url: `/s/${shareCode}/` });
    expect(shareRedirect.statusCode).toBe(302);
    const shareUrl = String(shareRedirect.headers.location);
    expect((await server.app.inject({ method: 'GET', url: shareUrl })).statusCode).toBe(200);

    // Expire share in DB -> subresource returns 403 and HTML redirects to share-gate
    await server.app.inject({
      method: 'PATCH',
      url: `/api/projects/${project.id}/share`,
      headers: { cookie: adminCookie },
      payload: { shareExpiresAt: new Date(Date.now() - 60_000).toISOString() },
    });
    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: shareUrl.replace(/\/index\.html$/, '/assets/app.js'),
        })
      ).statusCode,
    ).toBe(403);

    // 5. Sandboxed Origin: null is blocked from calling management APIs even with cookie
    const sandboxApiAttempt = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: adminCookie, origin: 'null' },
    });
    expect(sandboxApiAttempt.statusCode).toBe(403);

    // 6. Newly issued prototype grant tokens are permanent (no exp claim)
    for (const url of [privEntryUrl, revEntryUrl, shareUrl]) {
      const match = url.match(/^\/_proto\/([^/]+)\//);
      expect(match).toBeTruthy();
      const decoded = decodeJwt(match![1]!);
      expect(decoded.exp).toBeUndefined();
    }

    // 7. Legacy expired tokens auto-redirect HTML navigations back to original entry, while rejecting subresources & tampered tokens
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expiredProjectToken = await signPrototypeGrantToken(
      { kind: 'project', projectId: project.id, userId: null },
      server.config.jwtSecret,
      pastExp,
    );
    const expiredRevToken = await signPrototypeGrantToken(
      { kind: 'revision', projectId: project.id, revisionId: rev1Id, userId: null },
      server.config.jwtSecret,
      pastExp,
    );
    const expiredShareToken = await signPrototypeGrantToken(
      { kind: 'share', projectId: project.id, shareCode, shareVersion: 1 },
      server.config.jwtSecret,
      pastExp,
    );

    const statusCheck = await verifyPrototypeGrantTokenWithStatus(
      expiredProjectToken,
      server.config.jwtSecret,
    );
    expect(statusCheck.status).toBe('expired');

    const expProjHtml = await server.app.inject({
      method: 'GET',
      url: `/_proto/${expiredProjectToken}/index.html?tab=overview`,
    });
    expect(expProjHtml.statusCode).toBe(302);
    expect(expProjHtml.headers.location).toBe(`/p/${project.id}/index.html?tab=overview`);

    const expRevHtml = await server.app.inject({
      method: 'GET',
      url: `/_proto/${expiredRevToken}/index.html`,
    });
    expect(expRevHtml.statusCode).toBe(302);
    expect(expRevHtml.headers.location).toBe(`/r/${rev1Id}/index.html`);

    const expShareHtml = await server.app.inject({
      method: 'GET',
      url: `/_proto/${expiredShareToken}/index.html`,
    });
    expect(expShareHtml.statusCode).toBe(302);
    expect(expShareHtml.headers.location).toBe(`/s/${shareCode}/index.html`);

    const expSubresource = await server.app.inject({
      method: 'GET',
      url: `/_proto/${expiredProjectToken}/assets/app.js`,
    });
    expect(expSubresource.statusCode).toBe(403);

    const tamperedHtml = await server.app.inject({
      method: 'GET',
      url: `/_proto/${expiredProjectToken}tampered/index.html`,
    });
    expect(tamperedHtml.statusCode).toBe(403);
  });

  it('preserves current entry on failed update and rejects missing snapshots on restore & history download', async () => {
    const createPayload = buildMultipartPayload(
      { name: '一致性验证项目', visibility: 'private', prototypeVersion: 'v1.0' },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from('<h1>Healthy V1</h1>'),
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

    // 1. Update with ZIP missing HTML entry -> fails, current entry remains Healthy V1 & revision count unchanged
    const badZip = new AdmZip();
    badZip.addFile('readme.txt', Buffer.from('no html'));
    const badUpdatePayload = buildMultipartPayload(
      { prototypeVersion: 'v2.0' },
      [
        {
          name: 'prototype',
          filename: 'bad.zip',
          contentType: 'application/zip',
          data: badZip.toBuffer(),
        },
      ],
    );
    const badUpdateRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/update`,
      headers: { cookie: adminCookie, 'content-type': badUpdatePayload.contentType },
      payload: badUpdatePayload.body,
    });
    expect(badUpdateRes.statusCode).toBe(400);

    const afterBadRedirect = await server.app.inject({
      method: 'GET',
      url: `/p/${project.id}/`,
      headers: { cookie: adminCookie },
    });
    const afterBadHit = await server.app.inject({
      method: 'GET',
      url: String(afterBadRedirect.headers.location),
    });
    expect(afterBadHit.statusCode).toBe(200);
    expect(afterBadHit.body).toContain('Healthy V1');

    // 2. Delete historical v1 snapshot on disk -> restore AND history download must fail explicitly (never fall back to current)
    const revs = (
      await server.app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}/revisions`,
        headers: { cookie: adminCookie },
      })
    ).json().items;
    const rev1Id = revs[0].id as string;

    // Update to v2 first so current is V2 while v1 snapshot is deleted
    const v2Payload = buildMultipartPayload(
      { prototypeVersion: 'v2.0' },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from('<h1>Healthy V2</h1>'),
        },
      ],
    );
    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: `/api/projects/${project.id}/update`,
          headers: { cookie: adminCookie, 'content-type': v2Payload.contentType },
          payload: v2Payload.body,
        })
      ).statusCode,
    ).toBe(200);

    const rev1Dir = path.join(tmpDir, 'prototypes', project.id, 'revisions', rev1Id);
    fs.rmSync(rev1Dir, { recursive: true, force: true });

    const restoreMissingRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/revisions/${rev1Id}/restore`,
      headers: { cookie: adminCookie },
      payload: {},
    });
    expect(restoreMissingRes.statusCode).toBe(400);

    // Current version must still be v2 (no bogus v3 created)
    const detailAfterFailedRestore = (
      await server.app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}`,
        headers: { cookie: adminCookie },
      })
    ).json().item;
    expect(detailAfterFailedRestore.currentRevisionNumber).toBe(2);

    // Historical download must return 404 instead of falling back to current V2
    const downloadMissingRes = await server.app.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/revisions/${rev1Id}/download`,
      headers: { cookie: adminCookie },
    });
    expect(downloadMissingRes.statusCode).toBe(404);
  });

  it('enforces unified quota on doc-only updates and restores before writing files to disk', async () => {
    const createUserRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'tight_quota_user',
        displayName: '低配额成员',
        password: 'Password@123',
        role: 'member',
        departmentId: null,
        quotaMb: 50,
        mustChangePassword: false,
      },
    });
    expect(createUserRes.statusCode).toBe(201);
    const qUserId = createUserRes.json().item.id as string;

    // Tighten quota directly in test DB to 10 KB for fast deterministic testing
    server.dbCtx.sqlite.prepare('UPDATE users SET quota_bytes = ? WHERE id = ?').run(10_240, qUserId);

    const cap = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'tight_quota_user',
        password: 'Password@123',
        captchaCode: cap.json().codeForTest,
        captchaToken: cap.json().token,
      },
    });
    const qCookie = extractCookies(loginRes.headers);

    // Upload a 3 KB HTML (current + rev1 = ~6 KB <= 10 KB)
    const initialHtml = `<h1>${'A'.repeat(3000)}</h1>`;
    const p1 = buildMultipartPayload(
      { name: '配额测试项目', prototypeVersion: 'v1.0' },
      [
        {
          name: 'prototype',
          filename: 'index.html',
          contentType: 'text/html',
          data: Buffer.from(initialHtml),
        },
      ],
    );
    const created = await server.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: qCookie, 'content-type': p1.contentType },
      payload: p1.body,
    });
    expect(created.statusCode).toBe(201);
    const project = created.json().item;
    const revRoot = path.join(tmpDir, 'prototypes', project.id, 'revisions');
    const revDirsBefore = fs.readdirSync(revRoot);
    expect(revDirsBefore).toHaveLength(1);

    // Doc-only update adding a 3 KB PRD + new 3 KB snapshot (~12 KB total > 10 KB) -> rejected with ZERO new dirs written
    const docUpdate = buildMultipartPayload(
      { prdVersion: 'v1.0' },
      [
        {
          name: 'prdFile',
          filename: 'prd.md',
          contentType: 'text/markdown',
          data: Buffer.from(`# PRD\n${'B'.repeat(3000)}`),
        },
      ],
    );
    const docUpdateRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/update`,
      headers: { cookie: qCookie, 'content-type': docUpdate.contentType },
      payload: docUpdate.body,
    });
    expect(docUpdateRes.statusCode).toBe(400);
    expect(docUpdateRes.json().error).toContain('配额');
    expect(fs.readdirSync(revRoot)).toEqual(revDirsBefore);

    // Restore on 6 KB project when quota is 8 KB (restoring adds another 3 KB snapshot -> 9 KB > 8 KB) -> rejected with ZERO new dirs
    server.dbCtx.sqlite.prepare('UPDATE users SET quota_bytes = ? WHERE id = ?').run(8_000, qUserId);
    const rev1Id = revDirsBefore[0]!;
    const restoreQuotaRes = await server.app.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/revisions/${rev1Id}/restore`,
      headers: { cookie: qCookie },
      payload: {},
    });
    expect(restoreQuotaRes.statusCode).toBe(400);
    expect(restoreQuotaRes.json().error).toContain('配额');
    expect(fs.readdirSync(revRoot)).toEqual(revDirsBefore);
  });

  it('atomically checks and consumes invitation quota under concurrent registrations without leaking on failure', async () => {
    const inviteRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/invitations',
      headers: { cookie: adminCookie },
      payload: { maxUses: 1, role: 'member', note: '并发测试邀请码' },
    });
    expect(inviteRes.statusCode).toBe(201);
    const invite = inviteRes.json().item;

    // 1. Failing registration with an already-existing username must NOT consume invite count
    const dupAttempt = await server.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        username: 'admin',
        displayName: '重复管理员',
        password: 'Password@123',
        inviteCode: invite.code,
      },
    });
    expect(dupAttempt.statusCode).toBe(409);
    const invitesAfterDup = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/invitations',
        headers: { cookie: adminCookie },
      })
    ).json().items as Array<{ id: string; usedCount: number }>;
    expect(invitesAfterDup.find((i) => i.id === invite.id)?.usedCount).toBe(0);

    // 2. Concurrent registrations against maxUses=1: exactly ONE succeeds, others fail
    const [r1, r2, r3] = await Promise.all([
      server.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          username: 'race_user_1',
          displayName: '并发用户1',
          password: 'Password@123',
          inviteCode: invite.code,
        },
      }),
      server.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          username: 'race_user_2',
          displayName: '并发用户2',
          password: 'Password@123',
          inviteCode: invite.code,
        },
      }),
      server.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          username: 'race_user_3',
          displayName: '并发用户3',
          password: 'Password@123',
          inviteCode: invite.code,
        },
      }),
    ]);

    const statuses = [r1.statusCode, r2.statusCode, r3.statusCode].sort();
    expect(statuses).toEqual([201, 400, 400]);

    const invitesAfterRace = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/invitations',
        headers: { cookie: adminCookie },
      })
    ).json().items as Array<{ id: string; usedCount: number }>;
    expect(invitesAfterRace.find((i) => i.id === invite.id)?.usedCount).toBe(1);
  });

  it('scopes dept_admin user and department listings strictly to manageable departments while preserving super_admin full access', async () => {
    const deptARes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
      payload: { name: '范围测试部A' },
    });
    const deptAId = deptARes.json().item.id as string;

    const deptA1Res = await server.app.inject({
      method: 'POST',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
      payload: { name: '范围测试子部A1', parentId: deptAId },
    });
    const deptA1Id = deptA1Res.json().item.id as string;

    const deptBRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/departments',
      headers: { cookie: adminCookie },
      payload: { name: '范围测试部B' },
    });
    const deptBId = deptBRes.json().item.id as string;

    // Create dept_admin managing Dept A (which auto-includes A1)
    const daRes = await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'scope_dept_admin',
        displayName: '部门主管A',
        password: 'Password@123',
        role: 'dept_admin',
        departmentId: deptAId,
        managedDepartmentIds: [deptAId],
        quotaMb: 500,
        mustChangePassword: false,
      },
    });
    expect(daRes.statusCode).toBe(201);

    await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'scope_member_a1',
        displayName: '子部门成员A1',
        password: 'Password@123',
        role: 'member',
        departmentId: deptA1Id,
        quotaMb: 500,
      },
    });
    await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'scope_member_b',
        displayName: '外部部门成员B',
        password: 'Password@123',
        role: 'member',
        departmentId: deptBId,
        quotaMb: 500,
      },
    });
    await server.app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        username: 'scope_unassigned',
        displayName: '未分配范围测试员',
        password: 'Password@123',
        role: 'member',
        departmentId: null,
        quotaMb: 500,
      },
    });

    const cap = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const daLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'scope_dept_admin',
        password: 'Password@123',
        captchaCode: cap.json().codeForTest,
        captchaToken: cap.json().token,
      },
    });
    expect(daLogin.statusCode).toBe(200);
    const daCookie = extractCookies(daLogin.headers);

    // 1. Default list: only Dept A and child A1
    const daDefault = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users',
        headers: { cookie: daCookie },
      })
    ).json().items as Array<{ username: string }>;
    expect(daDefault.map((u) => u.username).sort()).toEqual(['scope_dept_admin', 'scope_member_a1']);

    // 2. Explicit query on Dept A includes child A1
    const daSubtree = (
      await server.app.inject({
        method: 'GET',
        url: `/api/admin/users?departmentId=${deptAId}`,
        headers: { cookie: daCookie },
      })
    ).json().items as Array<{ username: string }>;
    expect(daSubtree.map((u) => u.username).sort()).toEqual(['scope_dept_admin', 'scope_member_a1']);

    // 3. Explicit query on unauthorized Dept B returns empty
    const daDeptB = (
      await server.app.inject({
        method: 'GET',
        url: `/api/admin/users?departmentId=${deptBId}`,
        headers: { cookie: daCookie },
      })
    ).json().items;
    expect(daDeptB).toEqual([]);

    // 4. Unassigned query for dept_admin returns empty
    const daUnassigned = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users?departmentId=unassigned',
        headers: { cookie: daCookie },
      })
    ).json().items;
    expect(daUnassigned).toEqual([]);

    // 5. Search cannot leak out-of-scope Dept B users
    const daSearchB = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users?search=scope_member_b',
        headers: { cookie: daCookie },
      })
    ).json().items;
    expect(daSearchB).toEqual([]);

    // 6. Super admin retains full visibility (Dept B + unassigned + global search)
    const saSearchB = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users?search=scope_member_b',
        headers: { cookie: adminCookie },
      })
    ).json().items as Array<{ username: string }>;
    expect(saSearchB.map((u) => u.username)).toEqual(['scope_member_b']);

    const saUnassigned = (
      await server.app.inject({
        method: 'GET',
        url: '/api/admin/users?departmentId=unassigned',
        headers: { cookie: adminCookie },
      })
    ).json().items as Array<{ username: string }>;
    expect(saUnassigned.some((u) => u.username === 'scope_unassigned')).toBe(true);
  });
});
