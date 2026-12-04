import { describe, expect, it } from 'vitest';
import {
  buildTree,
  collectDescendantIds,
  computeSiblingReorder,
  computeSubtreeCounts,
  wouldCreateCycle,
} from '../src/tree.js';

describe('tree utilities', () => {
  const flat = [
    { id: 'a', name: 'A', parentId: null, sortOrder: 1, count: 2 },
    { id: 'b', name: 'B', parentId: null, sortOrder: 0, count: 1 },
    { id: 'a1', name: 'A1', parentId: 'a', sortOrder: 0, count: 3 },
    { id: 'a2', name: 'A2', parentId: 'a', sortOrder: 1, count: 0 },
    { id: 'a1a', name: 'A1A', parentId: 'a1', sortOrder: 0, count: 4 },
  ];

  it('builds a sorted tree with depths', () => {
    const roots = buildTree(flat);
    expect(roots.map((n) => n.id)).toEqual(['b', 'a']);
    expect(roots[1]!.children.map((n) => n.id)).toEqual(['a1', 'a2']);
    expect(roots[1]!.children[0]!.children[0]!.depth).toBe(2);
  });

  it('aggregates subtree counts', () => {
    const roots = buildTree(flat);
    const counts = computeSubtreeCounts(roots, (n) => n.count);
    expect(counts.get('a')).toEqual({ selfCount: 2, totalCount: 9 });
    expect(counts.get('a1')).toEqual({ selfCount: 3, totalCount: 7 });
    expect(counts.get('b')).toEqual({ selfCount: 1, totalCount: 1 });
  });

  it('detects cycles and collects descendants', () => {
    expect(collectDescendantIds(flat, 'a', true).sort()).toEqual(['a', 'a1', 'a1a', 'a2']);
    expect(wouldCreateCycle(flat, 'a', 'a1a')).toBe(true);
    expect(wouldCreateCycle(flat, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(flat, 'a', 'b')).toBe(false);
    expect(wouldCreateCycle(flat, 'a', null)).toBe(false);
  });

  it('reorders siblings up and down', () => {
    const siblings = [
      { id: 'x', name: 'X', sortOrder: 0 },
      { id: 'y', name: 'Y', sortOrder: 1 },
      { id: 'z', name: 'Z', sortOrder: 2 },
    ];
    expect(computeSiblingReorder(siblings, 'x', 'up')).toBeNull();
    expect(computeSiblingReorder(siblings, 'z', 'down')).toBeNull();
    expect(computeSiblingReorder(siblings, 'y', 'up')).toEqual([
      { id: 'y', sortOrder: 0 },
      { id: 'x', sortOrder: 1 },
      { id: 'z', sortOrder: 2 },
    ]);
    expect(computeSiblingReorder(siblings, 'y', 'down')).toEqual([
      { id: 'x', sortOrder: 0 },
      { id: 'z', sortOrder: 1 },
      { id: 'y', sortOrder: 2 },
    ]);
  });
});
