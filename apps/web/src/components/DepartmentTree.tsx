import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Inbox,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  buildTree,
  computeSubtreeCounts,
  type DepartmentItem,
  type TreeNode,
} from '@pm-doc-hub/shared';
import { computeFloatingMenuPosition } from '../lib/floating-menu';
import { OverflowTooltipRegion } from './OverflowTooltip';

interface DepartmentTreeProps {
  departments: DepartmentItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  countMode?: 'projects' | 'documents' | 'users';
  totalCount?: number;
  unassignedCount?: number;
  unassignedLabel?: string;
  editable?: boolean;
  onCreate?: (parentId: string | null, parentName?: string) => void;
  onRename?: (dept: DepartmentItem) => void;
  onReorder?: (id: string, direction: 'up' | 'down') => void;
  onDelete?: (dept: DepartmentItem) => void;
}

export function DepartmentTree({
  departments,
  selectedId,
  onSelect,
  countMode = 'projects',
  totalCount,
  unassignedCount,
  unassignedLabel = '未分配部门',
  editable = false,
  onCreate,
  onRename,
  onReorder,
  onDelete,
}: DepartmentTreeProps) {
  const tree = useMemo(() => buildTree(departments), [departments]);
  const subtreeCounts = useMemo(
    () =>
      computeSubtreeCounts(tree, (node) =>
        countMode === 'users'
          ? (node.userCount ?? 0)
          : countMode === 'documents'
            ? (node.documentCount ?? 0)
            : (node.projectCount ?? 0),
      ),
    [tree, countMode],
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(departments.map((d) => d.id)));
  const [openMenu, setOpenMenu] = useState<{
    node: TreeNode<DepartmentItem>;
    siblingIndex: number;
    siblingCount: number;
    triggerEl: HTMLButtonElement;
  } | null>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setExpanded((prev) => {
      if (prev.size > 0) return prev;
      return new Set(departments.map((d) => d.id));
    });
  }, [departments]);

  useLayoutEffect(() => {
    if (!openMenu) return;

    const updatePosition = () => {
      const triggerRect = openMenu.triggerEl.getBoundingClientRect();
      const scrollRect = scrollContainerRef.current?.getBoundingClientRect();
      if (
        scrollRect &&
        (triggerRect.bottom < scrollRect.top || triggerRect.top > scrollRect.bottom)
      ) {
        setOpenMenu(null);
        return;
      }
      const menuEl = menuRef.current;
      const menuWidth = menuEl?.offsetWidth || 160;
      const menuHeight = menuEl?.offsetHeight || 190;
      const pos = computeFloatingMenuPosition({
        trigger: triggerRect,
        menuWidth,
        menuHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        boundaryBottom: scrollRect?.bottom,
      });
      setMenuStyle({
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        zIndex: 70,
        visibility: 'visible',
      });
    };

    updatePosition();

    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        !openMenu.triggerEl.contains(target)
      ) {
        setOpenMenu(null);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (
    node: TreeNode<DepartmentItem>,
    siblingIndex: number,
    siblingCount: number,
  ) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(node.id);
    const isSelected = selectedId === node.id;
    const isMenuOpen = openMenu?.node.id === node.id;
    const count =
      subtreeCounts.get(node.id)?.totalCount ??
      (countMode === 'users' ? (node.userCount ?? 0) : (node.projectCount ?? 0));

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${8 + node.depth * 14}px` }}
          onClick={() => onSelect(node.id)}
          className={`group relative flex items-center gap-1.5 pr-2.5 h-[34px] rounded-[10px] text-[13px] transition-colors cursor-pointer ${
            isSelected
              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
              : 'text-[#292524] hover:bg-[#efede8]'
          }`}
        >
          <button
            type="button"
            data-no-cooldown
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggle(node.id);
            }}
            className={`w-4 h-4 flex items-center justify-center shrink-0 rounded ${
              hasChildren
                ? 'text-[#9a948a] hover:text-[#1c1917] cursor-pointer'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          <OverflowTooltipRegion text={node.name} disabled={isMenuOpen}>
            {({ measureRef, triggerHandlers }) => (
              <div
                className="flex-1 min-w-0 flex items-center gap-1.5"
                {...triggerHandlers}
              >
                <Building2 className="w-[15px] h-[15px] shrink-0 text-[#0f766e]/80" />
                <span ref={measureRef} className="flex-1 min-w-0 truncate">
                  {node.name}
                </span>
              </div>
            )}
          </OverflowTooltipRegion>

          <span
            className={`shrink-0 text-[11.5px] tabular-nums text-[#9a948a] ${
              editable ? (isMenuOpen ? 'hidden' : 'inline group-hover:hidden') : ''
            }`}
          >
            {count}
          </span>

          {/* Hover-only action button */}
          {editable && (
            <div
              className={`shrink-0 items-center ${
                isMenuOpen ? 'flex' : 'hidden group-hover:flex'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                data-no-cooldown
                onClick={(e) => {
                  if (isMenuOpen) {
                    setOpenMenu(null);
                  } else {
                    setMenuStyle({ visibility: 'hidden' });
                    setOpenMenu({
                      node,
                      siblingIndex,
                      siblingCount,
                      triggerEl: e.currentTarget,
                    });
                  }
                }}
                className="w-6 h-6 rounded-[7px] flex items-center justify-center hover:bg-white/90 text-[#57534e] hover:text-[#0f766e] cursor-pointer"
                title="部门操作"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {node.children.map((child, idx) => renderNode(child, idx, node.children.length))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#fcfbf9]">
      <div className="h-[56px] shrink-0 px-4 pr-3 border-b border-[#ece9e1] flex items-center justify-between">
        <span className="text-[13.5px] font-semibold text-[#1c1917]">组织部门</span>
        {editable && onCreate && (
          <button
            type="button"
            onClick={() => onCreate(null)}
            className="w-7 h-7 rounded-[8px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] cursor-pointer"
            title="新建部门"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-2 space-y-0.5"
      >
        <button
          type="button"
          data-no-cooldown
          onClick={() => onSelect('all')}
          className={`w-full h-[34px] flex items-center gap-2 px-2.5 rounded-[10px] text-[13px] transition-colors cursor-pointer ${
            !selectedId || selectedId === 'all'
              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
              : 'text-[#292524] hover:bg-[#efede8]'
          }`}
        >
          <Building2 className="w-[15px] h-[15px] shrink-0 text-[#0f766e]" />
          <span className="flex-1 text-left truncate">全部部门</span>
          {totalCount !== undefined && (
            <span
              className={`shrink-0 text-[11.5px] tabular-nums ${
                !selectedId || selectedId === 'all' ? 'text-[#0f766e]' : 'text-[#9a948a]'
              }`}
            >
              {totalCount}
            </span>
          )}
        </button>

        {unassignedCount !== undefined && (unassignedCount > 0 || selectedId === 'unassigned') && (
          <button
            type="button"
            data-no-cooldown
            onClick={() => onSelect('unassigned')}
            className={`w-full h-[34px] flex items-center gap-2 px-2.5 rounded-[10px] text-[13px] transition-colors cursor-pointer ${
              selectedId === 'unassigned'
                ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                : 'text-[#57534e] hover:bg-[#efede8]'
            }`}
          >
            <Inbox className="w-[15px] h-[15px] shrink-0 text-[#9a948a]" />
            <span className="flex-1 text-left truncate">{unassignedLabel}</span>
            <span
              className={`shrink-0 text-[11.5px] tabular-nums ${
                selectedId === 'unassigned' ? 'text-[#0f766e]' : 'text-[#9a948a]'
              }`}
            >
              {unassignedCount}
            </span>
          </button>
        )}

        {tree.length > 0 && <div className="my-2 border-t border-[#ece9e1]" />}
        <div className="space-y-0.5">
          {tree.map((root, idx) => renderNode(root, idx, tree.length))}
        </div>
      </div>

      {editable &&
        openMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            data-no-cooldown
            onClick={(e) => e.stopPropagation()}
            className="w-40 bg-white rounded-[12px] shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18)] border border-[#e5e2da] p-1.5 text-[12.5px] text-[#292524]"
          >
            <button
              type="button"
              onClick={() => {
                const { id, name } = openMenu.node;
                setOpenMenu(null);
                onCreate?.(id, name);
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#57534e]" />
              <span>新建子部门</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const target = openMenu.node;
                setOpenMenu(null);
                onRename?.(target);
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[#57534e]" />
              <span>重命名</span>
            </button>
            <button
              type="button"
              disabled={openMenu.siblingIndex === 0}
              onClick={() => {
                const { id } = openMenu.node;
                setOpenMenu(null);
                onReorder?.(id, 'up');
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] disabled:opacity-35 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5 text-[#57534e]" />
              <span>上移</span>
            </button>
            <button
              type="button"
              disabled={openMenu.siblingIndex >= openMenu.siblingCount - 1}
              onClick={() => {
                const { id } = openMenu.node;
                setOpenMenu(null);
                onReorder?.(id, 'down');
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] disabled:opacity-35 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[#57534e]" />
              <span>下移</span>
            </button>
            <div className="my-1 border-t border-[#ece9e1]" />
            <button
              type="button"
              onClick={() => {
                const target = openMenu.node;
                setOpenMenu(null);
                onDelete?.(target);
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除部门</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
