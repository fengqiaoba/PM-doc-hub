import { describe, expect, it } from 'vitest';
import { computeLineDiff } from '../src/diff.js';

describe('line diff engine', () => {
  it('computes equal, removed, and added lines with side-by-side alignment', () => {
    const left = ['# 标题', '第一段', '旧内容', '结尾'].join('\n');
    const right = ['# 标题', '第一段', '新内容A', '新内容B', '结尾'].join('\n');

    const result = computeLineDiff(left, right);
    expect(result.unchanged).toBe(3);
    expect(result.removed).toBe(1);
    expect(result.added).toBe(2);
    expect(result.truncated).toBe(false);

    expect(result.sideBySide.length).toBe(5);
    expect(result.sideBySide[2]).toMatchObject({
      leftType: 'remove',
      leftContent: '旧内容',
      rightType: 'add',
      rightContent: '新内容A',
    });
    expect(result.sideBySide[3]).toMatchObject({
      leftType: 'empty',
      leftContent: null,
      rightType: 'add',
      rightContent: '新内容B',
    });
  });

  it('handles empty inputs gracefully', () => {
    const result = computeLineDiff('', 'line 1\nline 2');
    expect(result.added).toBe(2);
    expect(result.removed).toBe(0);
    expect(result.unchanged).toBe(0);
  });
});
