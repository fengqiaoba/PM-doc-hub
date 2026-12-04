import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { buildTree, type DepartmentItem, type TreeNode } from '@pm-doc-hub/shared';
import { OverflowTooltipRegion } from './OverflowTooltip';

interface DepartmentTreeProps {
  departments: DepartmentItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  countMode?: 'projects' | 'users';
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
  editable = false,
  onCreate,
  onRename,
  onReorder,
  onDelete,
}: DepartmentTreeProps) {
  const tree = useMemo(() => buildTree(departments), [departments]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(departments.map((d) => d.id)));
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setExpanded((prev) => {
      if (prev.size > 0) return prev;
      return new Set(departments.map((d) => d.id));
    });
  }, [departments]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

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
    const isMenuOpen = openMenuId === node.id;
    const count = countMode === 'users' ? (node.userCount ?? 0) : (node.projectCount ?? 0);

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
                onClick={() => setOpenMenuId(isMenuOpen ? null : node.id)}
                className="w-6 h-6 rounded-[7px] flex items-center justify-center hover:bg-white/90 text-[#57534e] hover:text-[#0f766e] cursor-pointer"
                title="部门操作"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {editable && isMenuOpen && (
            <div
              ref={menuRef}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-1 top-8 z-40 w-40 bg-white rounded-[12px] shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18)] border border-[#e5e2da] p-1.5 text-[12.5px] text-[#292524]"
            >
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  onCreate?.(node.id, node.name);
                }}
                className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#57534e]" />
                <span>新建子部门</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  onRename?.(node);
                }}
                className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#57534e]" />
                <span>重命名</span>
              </button>
              <button
                type="button"
                disabled={siblingIndex === 0}
                onClick={() => {
                  setOpenMenuId(null);
                  onReorder?.(node.id, 'up');
                }}
                className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] disabled:opacity-35 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5 text-[#57534e]" />
                <span>上移</span>
              </button>
              <button
                type="button"
                disabled={siblingIndex >= siblingCount - 1}
                onClick={() => {
                  setOpenMenuId(null);
                  onReorder?.(node.id, 'down');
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
                  setOpenMenuId(null);
                  onDelete?.(node);
                }}
                className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除部门</span>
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

      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pt-2.5 pb-2 space-y-0.5">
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
        </button>

        {tree.length > 0 && <div className="my-2 border-t border-[#ece9e1]" />}
        <div className="space-y-0.5">
          {tree.map((root, idx) => renderNode(root, idx, tree.length))}
        </div>
      </div>
    </div>
  );
}
