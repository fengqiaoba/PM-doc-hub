import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ServerInstance } from '../src/app.js';

function buildMultipartPayload(
  fields: Record<string, string>,
  files: Array<{ name: string; filename: string; contentType: string; data: Buffer }>,
): { body: Buffer; contentType: string } {
  const boundary = `----DocHubTestBoundary${Date.now()}${Math.random().toString(16).slice(2)}`;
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

function makeSampleDocxBuffer(): Buffer {
  const zip = new AdmZip();
  zip.addFile(
    'word/document.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Zrfunor 客户端包版本与命名规范</w:t></w:r></w:p>
          <w:p><w:r><w:t>包命名格式为 zrfunor-env-version.apk</w:t></w:r></w:p>
        </w:body>
      </w:document>`,
      'utf8',
    ),
  );
  return zip.toBuffer();
}

function makeSamplePptxBuffer(): Buffer {
  const zip = new AdmZip();
  zip.addFile(
    'ppt/slides/slide1.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody>
          <a:p><a:r><a:t>2026 Q4 产品规划汇报</a:t></a:r></a:p>
          <a:p><a:r><a:t>核心目标：统一文档沉淀中心</a:t></a:r></a:p>
        </p:txBody></p:sp></p:spTree></p:cSld>
      </p:sld>`,
      'utf8',
    ),
  );
  zip.addFile(
    'ppt/slides/slide2.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody>
          <a:p><a:r><a:t>里程碑与交付节奏</a:t></a:r></a:p>
        </p:txBody></p:sp></p:spTree></p:cSld>
      </p:sld>`,
      'utf8',
    ),
  );
  return zip.toBuffer();
}

function makeSampleXlsxBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['字段名', '中文口径', '状态'],
    ['member_level_id', '会员等级ID', '已确认'],
    ['stored_balance', '储值余额', '待确认'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, '会员域口径');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Document Management APIs (Hybrid C + First-Screen Preview)', () => {
  let tmpDir: string;
  let server: ServerInstance;
  let adminCookie = '';
  let rootGroupId = '';
  let mdDocId = '';
  let mdRev1Id = '';
  let shareCode = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-doc-hub-docs-'));
    server = await createServer({
      nodeEnv: 'test',
      dataDir: tmpDir,
      initAdminUsername: 'admin',
      initAdminPassword: 'TestAdminPassword!2026',
    });

    // Login as admin via captcha
    const capRes = await server.app.inject({ method: 'GET', url: '/api/auth/captcha' });
    const { token, codeForTest } = capRes.json() as { token: string; codeForTest: string };

    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'admin',
        password: 'TestAdminPassword!2026',
        captchaCode: codeForTest,
        captchaToken: token,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    adminCookie = extractCookies(loginRes.headers);
  });

  afterAll(async () => {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('manages nested document groups', async () => {
    const createRoot = await server.app.inject({
      method: 'POST',
      url: '/api/document-groups',
      headers: { cookie: adminCookie },
      payload: { name: '长期维护字典', color: '#0D9488' },
    });
    expect(createRoot.statusCode).toBe(201);
    rootGroupId = (createRoot.json() as { item: { id: string } }).item.id;

    const createChild = await server.app.inject({
      method: 'POST',
      url: '/api/document-groups',
      headers: { cookie: adminCookie },
      payload: { name: '文案口径', parentId: rootGroupId, color: '#2563EB' },
    });
    expect(createChild.statusCode).toBe(201);

    const list = await server.app.inject({
      method: 'GET',
      url: '/api/document-groups',
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    const body = list.json() as { items: Array<{ name: string }> };
    expect(body.items.map((g) => g.name)).toContain('长期维护字典');
    expect(body.items.map((g) => g.name)).toContain('文案口径');
  });

  it('rejects unsupported file extensions', async () => {
    const mp = buildMultipartPayload(
      { name: 'bad-file' },
      [{ name: 'file', filename: 'script.sh', contentType: 'text/plain', data: Buffer.from('echo hi') }],
    );
    const res = await server.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: { cookie: adminCookie, 'content-type': mp.contentType },
      payload: mp.body,
    });
    expect(res.statusCode).toBe(400);
  });

  it('uploads md, docx, xlsx, and pptx with first-screen structured previews', async () => {
    // 1. Markdown
    const mdPayload = buildMultipartPayload(
      { name: '交付文案口径字典', groupId: rootGroupId, version: 'v1.0' },
      [
        {
          name: 'file',
          filename: '交付文案口径字典.md',
          contentType: 'text/markdown',
          data: Buffer.from('# 交付文案口径\n- 储值余额：统一替换卡内余额\n- 禁用按钮需提示原因\n', 'utf8'),
        },
      ],
    );
    const mdRes = await server.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: { cookie: adminCookie, 'content-type': mdPayload.contentType },
      payload: mdPayload.body,
    });
    expect(mdRes.statusCode).toBe(201);
    const mdItem = (mdRes.json() as { item: { id: string; format: string; previewMeta: { kind: string; lines: string[] } } }).item;
    mdDocId = mdItem.id;
    expect(mdItem.format).toBe('md');
    expect(mdItem.previewMeta.kind).toBe('markdown');
    expect(mdItem.previewMeta.lines[0]).toContain('交付文案口径');

    // 2. DOCX
    const docxPayload = buildMultipartPayload(
      { name: 'Zrfunor客户端包命名说明', groupId: rootGroupId },
      [
        {
          name: 'file',
          filename: 'zrfunor-naming.docx',
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          data: makeSampleDocxBuffer(),
        },
      ],
    );
    const docxRes = await server.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: { cookie: adminCookie, 'content-type': docxPayload.contentType },
      payload: docxPayload.body,
    });
    expect(docxRes.statusCode).toBe(201);
    const docxItem = (docxRes.json() as { item: { format: string; previewMeta: { kind: string; lines: string[] } } }).item;
    expect(docxItem.format).toBe('docx');
    expect(docxItem.previewMeta.kind).toBe('word');
    expect(docxItem.previewMeta.lines[0]).toContain('Zrfunor');

    // 3. XLSX
    const xlsxPayload = buildMultipartPayload(
      { name: '字段口径表', groupId: rootGroupId },
      [
        {
          name: 'file',
          filename: 'fields.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          data: makeSampleXlsxBuffer(),
        },
      ],
    );
    const xlsxRes = await server.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: { cookie: adminCookie, 'content-type': xlsxPayload.contentType },
      payload: xlsxPayload.body,
    });
    expect(xlsxRes.statusCode).toBe(201);
    const xlsxItem = (xlsxRes.json() as { item: { format: string; previewMeta: { kind: string; sheetName: string; headers: string[]; rows: string[][] } } }).item;
    expect(xlsxItem.format).toBe('xlsx');
    expect(xlsxItem.previewMeta.kind).toBe('table');
    expect(xlsxItem.previewMeta.sheetName).toBe('会员域口径');
    expect(xlsxItem.previewMeta.headers).toEqual(['字段名', '中文口径', '状态']);
    expect(xlsxItem.previewMeta.rows.length).toBe(2);

    // 4. PPTX
    const pptxPayload = buildMultipartPayload(
      { name: 'Q4产品规划', groupId: rootGroupId },
      [
        {
          name: 'file',
          filename: 'q4-plan.pptx',
          contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          data: makeSamplePptxBuffer(),
        },
      ],
    );
    const pptxRes = await server.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: { cookie: adminCookie, 'content-type': pptxPayload.contentType },
      payload: pptxPayload.body,
    });
    expect(pptxRes.statusCode).toBe(201);
    const pptxItem = (pptxRes.json() as { item: { format: string; previewMeta: { kind: string; slideCount: number; firstSlideTitle: string } } }).item;
    expect(pptxItem.format).toBe('pptx');
    expect(pptxItem.previewMeta.kind).toBe('slides');
    expect(pptxItem.previewMeta.slideCount).toBe(2);
    expect(pptxItem.previewMeta.firstSlideTitle).toContain('2026 Q4');
  });

  it('loads document detail, tracks PV/UV, updates revisions, computes diff, and restores', async () => {
    const detailRes = await server.app.inject({
      method: 'GET',
      url: `/api/documents/${mdDocId}?track=1`,
      headers: { cookie: adminCookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json() as {
      document: { pv: number; uv: number };
      revisions: Array<{ id: string; revisionNumber: number }>;
      textContent: string;
    };
    expect(detail.document.pv).toBe(1);
    expect(detail.document.uv).toBe(1);
    expect(detail.textContent).toContain('储值余额');
    mdRev1Id = detail.revisions[0]!.id;

    // Upload R2
    const updateMp = buildMultipartPayload(
      { version: 'v2.0', note: '新增积分口径说明' },
      [
        {
          name: 'file',
          filename: '交付文案口径字典.md',
          contentType: 'text/markdown',
          data: Buffer.from('# 交付文案口径\n- 储值余额：统一替换卡内余额\n- 积分余额：统一称「可用积分」\n', 'utf8'),
        },
      ],
    );
    const updateRes = await server.app.inject({
      method: 'POST',
      url: `/api/documents/${mdDocId}/update`,
      headers: { cookie: adminCookie, 'content-type': updateMp.contentType },
      payload: updateMp.body,
    });
    expect(updateRes.statusCode).toBe(200);
    const updatedItem = (updateRes.json() as { item: { currentRevisionNumber: number; version: string } }).item;
    expect(updatedItem.currentRevisionNumber).toBe(2);
    expect(updatedItem.version).toBe('v2.0');

    // Diff R2 against R1
    const revsRes = await server.app.inject({
      method: 'GET',
      url: `/api/documents/${mdDocId}/revisions`,
      headers: { cookie: adminCookie },
    });
    const rev2Id = (revsRes.json() as { items: Array<{ id: string }> }).items[0]!.id;

    const diffRes = await server.app.inject({
      method: 'GET',
      url: `/api/documents/${mdDocId}/revisions/${rev2Id}/diff`,
      headers: { cookie: adminCookie },
    });
    expect(diffRes.statusCode).toBe(200);
    const diffJson = diffRes.json() as { diff: { added: number; removed: number } };
    expect(diffJson.diff.added).toBeGreaterThan(0);
    expect(diffJson.diff.removed).toBeGreaterThan(0);

    // Restore R1 -> becomes R3
    const restoreRes = await server.app.inject({
      method: 'POST',
      url: `/api/documents/${mdDocId}/revisions/${mdRev1Id}/restore`,
      headers: { cookie: adminCookie },
      payload: { note: '回滚到 v1.0' },
    });
    expect(restoreRes.statusCode).toBe(200);
    const restoredItem = (restoreRes.json() as { item: { currentRevisionNumber: number } }).item;
    expect(restoredItem.currentRevisionNumber).toBe(3);
  });

  it('supports department document tree & list and external password-protected sharing', async () => {
    const deptTree = await server.app.inject({
      method: 'GET',
      url: '/api/department/documents/tree',
      headers: { cookie: adminCookie },
    });
    expect(deptTree.statusCode).toBe(200);

    const deptDocs = await server.app.inject({
      method: 'GET',
      url: '/api/department/documents',
      headers: { cookie: adminCookie },
    });
    expect(deptDocs.statusCode).toBe(200);
    expect((deptDocs.json() as { total: number }).total).toBeGreaterThanOrEqual(4);

    // Enable share with password
    const sharePatch = await server.app.inject({
      method: 'PATCH',
      url: `/api/documents/${mdDocId}/share`,
      headers: { cookie: adminCookie },
      payload: { shareEnabled: true, sharePassword: 'doc-secret' },
    });
    expect(sharePatch.statusCode).toBe(200);
    shareCode = (sharePatch.json() as { share: { shareCode: string } }).share.shareCode;

    // Guest cannot access detail before verifying password
    const blockedDetail = await server.app.inject({
      method: 'GET',
      url: `/api/doc-share/${shareCode}/detail`,
    });
    expect(blockedDetail.statusCode).toBe(401);

    // Verify password
    const verifyRes = await server.app.inject({
      method: 'POST',
      url: `/api/doc-share/${shareCode}/verify`,
      payload: { password: 'doc-secret' },
    });
    expect(verifyRes.statusCode).toBe(200);
    const shareCookie = extractCookies(verifyRes.headers);

    const unlockedDetail = await server.app.inject({
      method: 'GET',
      url: `/api/doc-share/${shareCode}/detail`,
      headers: { cookie: shareCookie },
    });
    expect(unlockedDetail.statusCode).toBe(200);
    expect((unlockedDetail.json() as { textContent: string }).textContent).toContain('交付文案口径');

    // Delete document cleans up
    const delRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/documents/${mdDocId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
  });
});
