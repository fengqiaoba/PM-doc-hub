export interface PathTreeSourceItem {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
}

export interface FlattenedPathOption {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  parentPath: string;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  ancestorIds: string[];
  descendantIds: string[];
}

export type PathTreeNode<T extends PathTreeSourceItem> = T &
  FlattenedPathOption & {
    children: Array<PathTreeNode<T>>;
  };

export interface BuiltPathTree<T extends PathTreeSourceItem> {
  roots: Array<PathTreeNode<T>>;
  byId: Map<string, PathTreeNode<T>>;
  flatOptions: Array<PathTreeNode<T>>;
}

export function buildPathTree<T extends PathTreeSourceItem>(items: T[]): BuiltPathTree<T> {
  const byParent = new Map<string | null, T[]>();
  const existingIds = new Set(items.map((item) => item.id));

  for (const item of items) {
    const key = item.parentId && existingIds.has(item.parentId) ? item.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(item);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
  }

  const byId = new Map<string, PathTreeNode<T>>();
  const flatOptions: Array<PathTreeNode<T>> = [];
  const visited = new Set<string>();

  const buildBranch = (
    parentId: string | null,
    ancestorNames: string[],
    ancestorIds: string[],
    depth: number,
  ): Array<PathTreeNode<T>> => {
    const rawChildren = byParent.get(parentId) ?? [];
    const nodes: Array<PathTreeNode<T>> = [];

    for (const child of rawChildren) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);

      const pathParts = [...ancestorNames, child.name];
      const node: PathTreeNode<T> = {
        ...child,
        parentId,
        path: pathParts.join(' / '),
        parentPath: ancestorNames.join(' / '),
        depth,
        hasChildren: false,
        childCount: 0,
        ancestorIds: [...ancestorIds],
        descendantIds: [],
        children: [],
      };

      byId.set(node.id, node);
      flatOptions.push(node);

      node.children = buildBranch(child.id, pathParts, [...ancestorIds, child.id], depth + 1);
      node.childCount = node.children.length;
      node.hasChildren = node.children.length > 0;
      node.descendantIds = node.children.flatMap((c) => [c.id, ...c.descendantIds]);

      nodes.push(node);
    }

    return nodes;
  };

  const roots = buildBranch(null, [], [], 0);

  // Guard against cycles that weren't reachable from null roots
  for (const item of items) {
    if (!visited.has(item.id)) {
      const node: PathTreeNode<T> = {
        ...item,
        parentId: null,
        path: item.name,
        parentPath: '',
        depth: 0,
        hasChildren: false,
        childCount: 0,
        ancestorIds: [],
        descendantIds: [],
        children: [],
      };
      visited.add(item.id);
      byId.set(node.id, node);
      flatOptions.push(node);
      roots.push(node);
    }
  }

  return { roots, byId, flatOptions };
}

export function getInitialPathExpandedIds<T extends PathTreeSourceItem>(
  tree: BuiltPathTree<T>,
  selectedId: string,
): Set<string> {
  const expanded = new Set<string>();
  const selected = selectedId ? tree.byId.get(selectedId) : undefined;

  if (selected) {
    for (const ancId of selected.ancestorIds) {
      expanded.add(ancId);
    }
    if (selected.hasChildren) {
      expanded.add(selected.id);
    }
    return expanded;
  }

  // Default: fully expand the first top-level node (and its expandable descendants)
  const firstRoot = tree.roots[0];
  if (firstRoot) {
    const expandAll = (node: PathTreeNode<T>) => {
      if (!node.hasChildren) return;
      expanded.add(node.id);
      for (const child of node.children) {
        expandAll(child);
      }
    };
    expandAll(firstRoot);
  }
  return expanded;
}

export function togglePathAccordionExpand<T extends PathTreeSourceItem>(
  current: Set<string>,
  targetId: string,
  tree: BuiltPathTree<T>,
): Set<string> {
  const target = tree.byId.get(targetId);
  if (!target || !target.hasChildren) return current;

  const next = new Set(current);
  if (next.has(targetId)) {
    next.delete(targetId);
    for (const descId of target.descendantIds) {
      next.delete(descId);
    }
    return next;
  }

  // Collapse sibling nodes at the same level (and their descendants) for accordion behavior
  const siblings = target.parentId
    ? tree.byId.get(target.parentId)?.children ?? []
    : tree.roots;
  for (const sibling of siblings) {
    if (sibling.id === targetId) continue;
    next.delete(sibling.id);
    for (const descId of sibling.descendantIds) {
      next.delete(descId);
    }
  }

  next.add(targetId);
  return next;
}

export function filterPathOptions<T extends Pick<FlattenedPathOption, 'name' | 'path'>>(
  flatOptions: T[],
  rawQuery: string,
): T[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return flatOptions;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: Array<{ opt: T; rank: number; index: number }> = [];

  flatOptions.forEach((opt, index) => {
    const nameLower = opt.name.toLowerCase();
    const pathLower = opt.path.toLowerCase();
    const matched = tokens.every((tok) => nameLower.includes(tok) || pathLower.includes(tok));
    if (!matched) return;

    // Prioritize exact name > right-fuzzy (prefix) match > name substring > full path match
    let rank = 3;
    if (nameLower === trimmed) rank = 0;
    else if (nameLower.startsWith(trimmed)) rank = 1;
    else if (nameLower.includes(trimmed)) rank = 2;

    scored.push({ opt, rank, index });
  });

  scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return scored.map((s) => s.opt);
}
