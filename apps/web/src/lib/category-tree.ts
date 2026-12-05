import type { CategoryItem } from '@pm-doc-hub/shared';

export interface FlattenedCategoryOption {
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

export interface CategoryTreeOption extends FlattenedCategoryOption, Pick<CategoryItem, 'selfCount'> {
  children: CategoryTreeOption[];
}

export interface BuiltCategoryTree {
  roots: CategoryTreeOption[];
  byId: Map<string, CategoryTreeOption>;
  flatOptions: FlattenedCategoryOption[];
}

export function buildCategoryTree(categories: CategoryItem[]): BuiltCategoryTree {
  const byParent = new Map<string | null, CategoryItem[]>();
  const existingIds = new Set(categories.map((c) => c.id));

  for (const cat of categories) {
    const key = cat.parentId && existingIds.has(cat.parentId) ? cat.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(cat);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-CN'));
  }

  const byId = new Map<string, CategoryTreeOption>();
  const flatOptions: FlattenedCategoryOption[] = [];
  const visited = new Set<string>();

  const buildBranch = (
    parentId: string | null,
    ancestorNames: string[],
    ancestorIds: string[],
    depth: number,
  ): CategoryTreeOption[] => {
    const rawChildren = byParent.get(parentId) ?? [];
    const nodes: CategoryTreeOption[] = [];

    for (const child of rawChildren) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);

      const pathParts = [...ancestorNames, child.name];
      const node: CategoryTreeOption = {
        id: child.id,
        name: child.name,
        selfCount: child.selfCount,
        parentId: parentId,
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
  for (const cat of categories) {
    if (!visited.has(cat.id)) {
      const node: CategoryTreeOption = {
        id: cat.id,
        name: cat.name,
        selfCount: cat.selfCount,
        parentId: null,
        path: cat.name,
        parentPath: '',
        depth: 0,
        hasChildren: false,
        childCount: 0,
        ancestorIds: [],
        descendantIds: [],
        children: [],
      };
      visited.add(cat.id);
      byId.set(node.id, node);
      flatOptions.push(node);
      roots.push(node);
    }
  }

  return { roots, byId, flatOptions };
}

export function flattenCategoryOptions(categories: CategoryItem[]): FlattenedCategoryOption[] {
  return buildCategoryTree(categories).flatOptions;
}

export function getInitialExpandedIds(
  tree: BuiltCategoryTree,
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

  // Default: fully expand the first top-level category (and its expandable descendants)
  const firstRoot = tree.roots[0];
  if (firstRoot) {
    const expandAll = (node: CategoryTreeOption) => {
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

export function toggleAccordionExpand(
  current: Set<string>,
  targetId: string,
  tree: BuiltCategoryTree,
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
