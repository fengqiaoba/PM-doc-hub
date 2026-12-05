import { describe, expect, it } from 'vitest';
import {
  extractMarkdownHeadings,
  parseMarkdownDocument,
  tokenizeMarkdownSourceLines,
} from '../src/lib/markdown-utils.js';

describe('markdown-utils', () => {
  it('extracts H2 and H3 headings with unique IDs and exact line numbers', () => {
    const md = [
      '# 顶层标题',
      '',
      '## 当前版本总览',
      '正文内容',
      '### 1. 原问题与需求来源',
      '## 2026-12-03 | 原型 V1.3.1',
      '### 1. 原问题与需求来源',
      '#### 四级标题不进目录',
    ].join('\n');

    const headings = extractMarkdownHeadings(md);
    expect(headings).toEqual([
      { id: '当前版本总览', level: 2, text: '当前版本总览', line: 2 },
      { id: '1-原问题与需求来源', level: 3, text: '1. 原问题与需求来源', line: 4 },
      { id: '2026-12-03-原型-v1-3-1', level: 2, text: '2026-12-03 | 原型 V1.3.1', line: 5 },
      { id: '1-原问题与需求来源-1', level: 3, text: '1. 原问题与需求来源', line: 6 },
    ]);
  });

  it('splits mermaid blocks cleanly while keeping headings synchronized', () => {
    const md = [
      '## 流程图',
      '',
      '```mermaid',
      'graph TD',
      '  A --> B',
      '```',
      '',
      '## 结束',
    ].join('\n');

    const parsed = parseMarkdownDocument(md);
    expect(parsed.headings.map((h) => h.line)).toEqual([0, 7]);
    expect(parsed.segments.map((s) => s.type)).toEqual(['html', 'mermaid', 'html']);
    expect(parsed.segments[1]?.content).toBe('graph TD\n  A --> B');
  });

  it('tokenizes markdown source lines verbatim and respects fenced code blocks', () => {
    const sample = [
      '# 管理后台 · 收银机风格全量导航图标 Demo',
      '',
      '> 修订号：`R1` | **重要说明**',
      '',
      '- 页面结构来源：[正式导航框架](原型/导航收纳.html) 与 `SHA-256`',
      '1. 保留 **原始排版**',
      '---',
      '| 项目 | 当前版本 |',
      '| --- | --- |',
      '| 文档 | `D1` |',
      '```bash',
      '# 这行在代码块里不应被当成标题',
      'echo "hello"',
      '```',
      '## 后续说明',
    ].join('\r\n');

    const lines = tokenizeMarkdownSourceLines(sample);
    const normalizedOriginal = sample.replace(/\r\n/g, '\n').split('\n');

    expect(lines).toHaveLength(normalizedOriginal.length);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      expect(line.lineNumber).toBe(i + 1);
      expect(line.lineIndex).toBe(i);
      expect(line.raw).toBe(normalizedOriginal[i]);
      expect(line.tokens.map((t) => t.text).join('')).toBe(normalizedOriginal[i]);
    }

    expect(lines[0]?.kind).toBe('heading');
    expect(lines[2]?.kind).toBe('blockquote');
    expect(lines[4]?.kind).toBe('list');
    expect(lines[6]?.kind).toBe('hr');
    expect(lines[7]?.kind).toBe('table');
    expect(lines[10]?.kind).toBe('fence');
    expect(lines[11]?.kind).toBe('code');
    expect(lines[13]?.kind).toBe('fence');
    expect(lines[14]?.kind).toBe('heading');
  });
});
