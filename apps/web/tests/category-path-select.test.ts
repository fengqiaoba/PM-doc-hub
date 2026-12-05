import { describe, expect, it } from 'vitest';
import type { CategoryItem } from '@pm-doc-hub/shared';
import {
  buildCategoryTree,
  flattenCategoryOptions,
  getInitialExpandedIds,
  toggleAccordionExpand,
} from '../src/lib/category-tree';
import { filterCategoryOptions } from '../src/components/CategoryPathSelect';

function makeCat(
  id: string,
  name: string,
  parentId: string | null = null,
  sortOrder = 0,
): CategoryItem {
  return {
    id,
    name,
    parentId,
    sortOrder,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function createSampleCategories(): CategoryItem[] {
  return [
    makeCat('pos', '桌面收银机', null, 0),
    makeCat('pos-sell', '售卖', 'pos', 0),
    makeCat('pos-order', '订单', 'pos', 1),
    makeCat('pos-more', '更多', 'pos', 2),
    makeCat('pos-shift', '班次管理', 'pos-more', 0),
    makeCat('admin', '管理后台', null, 1),
    makeCat('admin-crm', '会员管理CRM', 'admin', 0),
    makeCat('admin-crm-center', '会员中心', 'admin-crm', 0),
    makeCat('admin-store', '门店业务', 'admin', 1),
    makeCat('admin-print', '打印管理', 'admin-store', 0),
    makeCat('admin-print-tpl', '打印模板库', 'admin-print', 0),
    makeCat('admin-order', '订单管理', 'admin-store', 1),
    makeCat('kiosk', '智能扣费桩', null, 2),
    makeCat('kiosk-term', '终端原型', 'kiosk', 0),
  ];
}

describe('flattenCategoryOptions', () => {
  it('orders categories depth-first by parent hierarchy and sibling sortOrder', () => {
    const items: CategoryItem[] = [
      makeCat('c-child-b', '订单管理', 'c-store', 1),
      makeCat('c-grandchild', '打印模板库', 'c-print', 0),
      makeCat('c-root-2', '管理后台', null, 1),
      makeCat('c-print', '打印管理', 'c-store', 0),
      makeCat('c-root-1', '桌面收银机', null, 0),
      makeCat('c-pos-sell', '售卖', 'c-root-1', 0),
      makeCat('c-store', '门店业务', 'c-root-2', 0),
    ];

    expect(
      flattenCategoryOptions(items).map(({ id, name, path, parentPath, depth }) => ({
        id,
        name,
        path,
        parentPath,
        depth,
      })),
    ).toEqual([
      { id: 'c-root-1', name: '桌面收银机', path: '桌面收银机', parentPath: '', depth: 0 },
      { id: 'c-pos-sell', name: '售卖', path: '桌面收银机 / 售卖', parentPath: '桌面收银机', depth: 1 },
      { id: 'c-root-2', name: '管理后台', path: '管理后台', parentPath: '', depth: 0 },
      { id: 'c-store', name: '门店业务', path: '管理后台 / 门店业务', parentPath: '管理后台', depth: 1 },
      {
        id: 'c-print',
        name: '打印管理',
        path: '管理后台 / 门店业务 / 打印管理',
        parentPath: '管理后台 / 门店业务',
        depth: 2,
      },
      {
        id: 'c-grandchild',
        name: '打印模板库',
        path: '管理后台 / 门店业务 / 打印管理 / 打印模板库',
        parentPath: '管理后台 / 门店业务 / 打印管理',
        depth: 3,
      },
      {
        id: 'c-child-b',
        name: '订单管理',
        path: '管理后台 / 门店业务 / 订单管理',
        parentPath: '管理后台 / 门店业务',
        depth: 2,
      },
    ]);
  });

  it('appends orphaned nodes safely at depth 0', () => {
    const items: CategoryItem[] = [
      makeCat('c-root', '桌面收银机', null, 0),
      makeCat('c-orphan', '孤立节点', 'non-existent-parent', 0),
    ];

    expect(flattenCategoryOptions(items).map((o) => ({ id: o.id, depth: o.depth }))).toEqual([
      { id: 'c-orphan', depth: 0 },
      { id: 'c-root', depth: 0 },
    ]);
  });
});

describe('getInitialExpandedIds & toggleAccordionExpand', () => {
  it('fully expands the first root category by default when nothing is selected', () => {
    const tree = buildCategoryTree(createSampleCategories());
    const expanded = getInitialExpandedIds(tree, '');

    expect([...expanded].sort()).toEqual(['pos', 'pos-more']);
    expect(expanded.has('admin')).toBe(false);
    expect(expanded.has('kiosk')).toBe(false);
  });

  it('expands ancestor chain of the selected category when a value is present', () => {
    const tree = buildCategoryTree(createSampleCategories());
    const expanded = getInitialExpandedIds(tree, 'admin-print-tpl');

    expect([...expanded].sort()).toEqual(['admin', 'admin-print', 'admin-store']);
    expect(expanded.has('pos')).toBe(false);
  });

  it('clears descendant expansion when a parent is closed and reopened', () => {
    const tree = buildCategoryTree(createSampleCategories());
    const initiallyExpanded = getInitialExpandedIds(tree, 'admin-print-tpl');

    const closed = toggleAccordionExpand(initiallyExpanded, 'admin', tree);
    expect([...closed]).toEqual([]);
    expect([...toggleAccordionExpand(closed, 'admin', tree)]).toEqual(['admin']);
  });

  it('collapses sibling branches when expanding another sibling (accordion)', () => {
    const tree = buildCategoryTree(createSampleCategories());
    let expanded = getInitialExpandedIds(tree, '');

    // Expanding "管理后台" collapses "桌面收银机" and its descendant "更多"
    expanded = toggleAccordionExpand(expanded, 'admin', tree);
    expect([...expanded].sort()).toEqual(['admin']);

    // Expanding "会员管理CRM" keeps parent "管理后台" open
    expanded = toggleAccordionExpand(expanded, 'admin-crm', tree);
    expect([...expanded].sort()).toEqual(['admin', 'admin-crm']);

    // Expanding sibling "门店业务" collapses "会员管理CRM" while keeping "管理后台" open
    expanded = toggleAccordionExpand(expanded, 'admin-store', tree);
    expect([...expanded].sort()).toEqual(['admin', 'admin-store']);

    // Clicking "门店业务" again collapses it
    expanded = toggleAccordionExpand(expanded, 'admin-store', tree);
    expect([...expanded].sort()).toEqual(['admin']);
  });
});

describe('filterCategoryOptions', () => {
  it('prioritizes exact and right-fuzzy prefix matches before substring and path matches', () => {
    const tree = buildCategoryTree(createSampleCategories());

    const orderMatches = filterCategoryOptions(tree.flatOptions, '订单');
    expect(orderMatches.map((o) => o.id)).toEqual(['pos-order', 'admin-order']);

    const printMatches = filterCategoryOptions(tree.flatOptions, '打印');
    expect(printMatches.map((o) => o.id)).toEqual(['admin-print', 'admin-print-tpl']);
  });

  it('supports case-insensitive fuzzy search and multi-token path filtering', () => {
    const tree = buildCategoryTree(createSampleCategories());

    const crmMatches = filterCategoryOptions(tree.flatOptions, 'crm');
    expect(crmMatches.map((o) => o.id)).toEqual(['admin-crm', 'admin-crm-center']);

    const multiTokenMatches = filterCategoryOptions(tree.flatOptions, '管理 订单');
    expect(multiTokenMatches.map((o) => o.id)).toEqual(['admin-order']);
  });
});
