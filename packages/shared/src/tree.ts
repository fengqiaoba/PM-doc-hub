export interface FlatTreeRecord {
  id: string;
  parentId: string | null;
  sortOrder: number;
  name: string;
}

export type TreeNode<T extends FlatTreeRecord> = T & {
  children: Array<TreeNode<T>>;
  depth: number;
};

export function buildTree<T extends FlatTreeRecord>(items: T[]): Array<TreeNode<T>> {
  const byId = new Map<string, TreeNode<T>>();
  const roots: Array<TreeNode<T>> = [];

  const sorted = [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  for (const item of sorted) {
    byId.set(item.id, { ...item, children: [], depth: 0 });
  }

  for (const item of sorted) {
    const node = byId.get(item.id)!;
    if (item.parentId && byId.has(item.parentId) && item.parentId !== item.id) {
      byId.get(item.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const assignDepth = (nodes: Array<TreeNode<T>>, depth: number) => {
    for (const node of nodes) {
      node.depth = depth;
      assignDepth(node.children, depth + 1);
    }
  };
  assignDepth(roots, 0);

  return roots;
}

export function collectDescendantIds<T extends Pick<FlatTreeRecord, 'id' | 'parentId'>>(
  items: T[],
  rootId: string,
  includeSelf = true,
): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    const list = childrenMap.get(item.parentId) ?? [];
    list.push(item.id);
    childrenMap.set(item.parentId, list);
  }

  const result: string[] = [];
  const visited = new Set<string>();
  const stack: string[] = includeSelf ? [rootId] : [...(childrenMap.get(rootId) ?? [])];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    result.push(current);
    const children = childrenMap.get(current);
    if (children) {
      for (const childId of children) {
        stack.push(childId);
      }
    }
  }

  return result;
}

export function wouldCreateCycle<T extends Pick<FlatTreeRecord, 'id' | 'parentId'>>(
  items: T[],
  nodeId: string,
  nextParentId: string | null,
): boolean {
  if (!nextParentId) return false;
  if (nodeId === nextParentId) return true;
  const descendants = new Set(collectDescendantIds(items, nodeId, true));
  return descendants.has(nextParentId);
}

export function computeSubtreeCounts<T extends FlatTreeRecord>(
  roots: Array<TreeNode<T>>,
  getSelfCount: (node: TreeNode<T>) => number,
): Map<string, { selfCount: number; totalCount: number }> {
  const map = new Map<string, { selfCount: number; totalCount: number }>();

  const walk = (node: TreeNode<T>): number => {
    const selfCount = getSelfCount(node);
    let totalCount = selfCount;
    for (const child of node.children) {
      totalCount += walk(child);
    }
    map.set(node.id, { selfCount, totalCount });
    return totalCount;
  };

  for (const root of roots) {
    walk(root);
  }

  return map;
}

export function computeSiblingReorder<T extends Pick<FlatTreeRecord, 'id' | 'sortOrder' | 'name'>>(
  siblings: T[],
  targetId: string,
  direction: 'up' | 'down',
): Array<{ id: string; sortOrder: number }> | null {
  const sorted = [...siblings].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  const index = sorted.findIndex((item) => item.id === targetId);
  if (index === -1) return null;

  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= sorted.length) return null;

  const next = [...sorted];
  const current = next[index]!;
  const neighbor = next[swapIndex]!;
  next[index] = neighbor;
  next[swapIndex] = current;

  return next.map((item, idx) => ({ id: item.id, sortOrder: idx }));
}
