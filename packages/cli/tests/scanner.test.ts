import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extractVersionFromText, scanLocalProjects } from '../src/scanner.js';

const temps: string[] = [];

afterEach(() => {
  while (temps.length > 0) {
    fs.rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe('pm-sync local scanner', () => {
  it('extracts version tokens cleanly', () => {
    expect(extractVersionFromText('需求说明书_v2.1.md')).toBe('v2.1');
    expect(extractVersionFromText('订单中心-V1.0.3')).toBe('v1.0.3');
    expect(extractVersionFromText('普通文档')).toBe('');
  });

  it('detects Chinese nested group paths, prototypes, PRDs, and changelogs', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-sync-scan-'));
    temps.push(root);

    const projDir = path.join(root, '2026规划', '核心交易', '结算中心_v1.2');
    const protoDir = path.join(projDir, '原型');
    fs.mkdirSync(protoDir, { recursive: true });
    fs.writeFileSync(path.join(protoDir, 'index.html'), '<h1>结算</h1>', 'utf8');
    fs.writeFileSync(path.join(projDir, '需求说明书_v1.2.md'), '# 需求', 'utf8');
    fs.writeFileSync(path.join(projDir, '迭代记录_v1.2.md'), '## 2026-12-03', 'utf8');

    const results = scanLocalProjects(root);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      name: '结算中心_v1.2',
      groupPath: ['2026规划', '核心交易'],
      syncKey: '2026规划/核心交易/结算中心_v1.2',
      prototypeType: 'dir',
      prototypeVersion: 'v1.2',
      prdVersion: 'v1.2',
      changelogVersion: 'v1.2',
    });
    expect(results[0]!.prdFile).toContain('需求说明书_v1.2.md');
    expect(results[0]!.changelogFile).toContain('迭代记录_v1.2.md');
  });
});
