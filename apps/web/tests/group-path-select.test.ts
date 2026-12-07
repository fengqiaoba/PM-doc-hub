import { describe, expect, it } from 'vitest';
import type { PrototypeGroupItem } from '@pm-doc-hub/shared';
import {
  buildPathTree,
  getInitialPathExpandedIds,
  togglePathAccordionExpand,
} from '../src/lib/path-tree';
import { filterGroupOptions } from '../src/components/GroupPathSelect';

function makeGroup(
  id: string,
  name: string,
  parentId: string | null = null,
  sortOrder = 0,
  color = '',
): PrototypeGroupItem {
  return {
    id,
    userId: 'u-1',
    name,
    parentId,
    color,
    sortOrder,
    projectCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function createSampleGroups(): PrototypeGroupItem[] {
  return [
    makeGroup('store', '自然源智趣数店', null, 0, '#dc2626'),
    makeGroup('pos', '桌面收银机', 'store', 0),
    makeGroup('pos-sell', '售卖', 'pos', 0),
    makeGroup('pos-order', '订单', 'pos', 1),
    makeGroup('admin', '管理后台', 'store', 1),
    makeGroup('admin-hq', '总部管理', 'admin', 0),
    makeGroup('admin-biz', '业务管理', 'admin-hq', 0),
    makeGroup('other', '独立项目', null, 1, '#2563eb'),
    makeGroup('other-sub', '子模块', 'other', 0),
  ];
}

describe('GroupPathSelect tree & search helpers', () => {
  it('builds depth-first path tree while preserving custom group colors', () => {
    const tree = buildPathTree(createSampleGroups());

    expect(tree.byId.get('store')?.color).toBe('#dc2626');
    expect(tree.byId.get('admin-biz')?.path).toBe('自然源智趣数店 / 管理后台 / 总部管理 / 业务管理');
    expect(tree.byId.get('admin-biz')?.parentPath).toBe('自然源智趣数店 / 管理后台 / 总部管理');
    expect(tree.byId.get('pos')?.childCount).toBe(2);
  });

  it('expands ancestor chain of selected group and supports accordion expand/collapse', () => {
    const tree = buildPathTree(createSampleGroups());
    let expanded = getInitialPathExpandedIds(tree, 'admin-biz');

    expect([...expanded].sort()).toEqual(['admin', 'admin-hq', 'store']);

    // Expanding sibling "桌面收银机" collapses "管理后台" and its descendant "总部管理"
    expanded = togglePathAccordionExpand(expanded, 'pos', tree);
    expect([...expanded].sort()).toEqual(['pos', 'store']);

    // Collapsing "桌面收银机" leaves only its parent "自然源智趣数店" expanded
    expanded = togglePathAccordionExpand(expanded, 'pos', tree);
    expect([...expanded].sort()).toEqual(['store']);
  });

  it('supports fuzzy search and multi-token path filtering across groups', () => {
    const tree = buildPathTree(createSampleGroups());

    const bizMatches = filterGroupOptions(tree.flatOptions, '业务');
    expect(bizMatches.map((o) => o.id)).toEqual(['admin-biz']);

    const multiMatches = filterGroupOptions(tree.flatOptions, '收银 订单');
    expect(multiMatches.map((o) => o.id)).toEqual(['pos-order']);
  });
});
