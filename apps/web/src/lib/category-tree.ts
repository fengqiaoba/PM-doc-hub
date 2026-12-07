import type { CategoryItem } from '@pm-doc-hub/shared';
import {
  buildPathTree,
  getInitialPathExpandedIds,
  togglePathAccordionExpand,
  type BuiltPathTree,
  type FlattenedPathOption,
  type PathTreeNode,
} from './path-tree';

export type FlattenedCategoryOption = FlattenedPathOption;

export type CategoryTreeOption = PathTreeNode<CategoryItem>;

export type BuiltCategoryTree = BuiltPathTree<CategoryItem>;

export function buildCategoryTree(categories: CategoryItem[]): BuiltCategoryTree {
  return buildPathTree(categories);
}

export function flattenCategoryOptions(categories: CategoryItem[]): FlattenedCategoryOption[] {
  return buildCategoryTree(categories).flatOptions;
}

export function getInitialExpandedIds(
  tree: BuiltCategoryTree,
  selectedId: string,
): Set<string> {
  return getInitialPathExpandedIds(tree, selectedId);
}

export function toggleAccordionExpand(
  current: Set<string>,
  targetId: string,
  tree: BuiltCategoryTree,
): Set<string> {
  return togglePathAccordionExpand(current, targetId, tree);
}
