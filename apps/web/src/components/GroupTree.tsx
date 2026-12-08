import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  Inbox,
  MoreHorizontal,
  Palette,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  buildTree,
  computeSubtreeCounts,
  formatBytes,
  type TreeNode,
} from '@pm-doc-hub/shared';
import { computeFloatingMenuPosition } from '../lib/floating-menu';
import { GroupColorPicker } from './GroupColorPicker';
import { GroupFolderIcon } from './GroupFolderIcon';
import { Modal } from './Modal';
import { OverflowTooltipRegion } from './OverflowTooltip';

export interface GroupTreeItem {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  sortOrder: number;
  projectCount?: number;
  documentCount?: number;
}

interface GroupTreeProps {
  groups: GroupTreeItem[];
  title?: string;
  allLabel?: string;
  totalCount: number;
  ungroupedCount: number;
  selectedGroupId: string;
  usedBytes?: number;
  quotaBytes?: number;
  onSelect: (groupId: string) => void;
  onCreate: (input: { name: string; parentId: string | null; color: string }) => Promise<void>;
  onUpdate: (id: string, input: { name?: string; color?: string }) => Promise<void>;
  onReorder: (id: string, direction: 'up' | 'down') => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function GroupTree({
  groups,
  title = '原型分组',
  allLabel = '全部原型',
  totalCount,
  ungroupedCount,
  selectedGroupId,
  usedBytes = 0,
  quotaBytes = 500 * 1024 * 1024,
  onSelect,
  onCreate,
  onUpdate,
  onReorder,
  onDelete,
}: GroupTreeProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [openMenu, setOpenMenu] = useState<{
    node: TreeNode<GroupTreeItem>;
    siblingIndex: number;
    siblingCount: number;
    triggerEl: HTMLButtonElement;
  } | null>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });

  const [createModal, setCreateModal] = useState<{
    open: boolean;
    parentId: string | null;
    parentName?: string;
  }>({ open: false, parentId: null });
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('');

  const [renameModal, setRenameModal] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });

  const [colorModal, setColorModal] = useState<{
    open: boolean;
    id: string;
    name: string;
    color: string;
  }>({ open: false, id: '', name: '', color: '' });

  const [submitting, setSubmitting] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const tree = useMemo(() => buildTree(groups), [groups]);
  const counts = useMemo(
    () => computeSubtreeCounts(tree, (node) => node.projectCount ?? node.documentCount ?? 0),
    [tree],
  );

  useEffect(() => {
    if (groups.length > 0 && expandedIds.size === 0) {
      setExpandedIds(new Set(groups.filter((g) => !g.parentId).map((g) => g.id)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups.length]);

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
      const menuWidth = menuEl?.offsetWidth || 192;
      const menuHeight = menuEl?.offsetHeight || 224;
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

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: newName.trim(),
        parentId: createModal.parentId,
        color: newColor,
      });
      if (createModal.parentId) {
        setExpandedIds((prev) => new Set(prev).add(createModal.parentId!));
      }
      setCreateModal({ open: false, parentId: null });
      setNewName('');
      setNewColor('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameModal.name.trim()) return;
    setSubmitting(true);
    try {
      await onUpdate(renameModal.id, { name: renameModal.name.trim() });
      setRenameModal({ open: false, id: '', name: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleColorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onUpdate(colorModal.id, { color: colorModal.color });
      setColorModal({ open: false, id: '', name: '', color: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const usagePercent = Math.min(100, Math.round((usedBytes / Math.max(1, quotaBytes)) * 100));

  const renderNode = (
    node: TreeNode<GroupTreeItem>,
    siblingIndex: number,
    siblingCount: number,
  ) => {
    const isExpanded = expandedIds.has(node.id);
    const hasChildren = node.children.length > 0;
    const isSelected = selectedGroupId === node.id;
    const isMenuOpen = openMenu?.node.id === node.id;
    const nodeCounts = counts.get(node.id) ?? {
      selfCount: node.projectCount,
      totalCount: node.projectCount,
    };

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${8 + node.depth * 14}px` }}
          className={`group relative flex items-center gap-1.5 pr-2 h-[36px] rounded-[10px] text-[13.5px] transition-colors cursor-pointer ${
            isSelected
              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-medium'
              : 'text-[#292524] hover:bg-[#efede8]'
          }`}
          onClick={() => onSelect(node.id)}
        >
          <button
            type="button"
            data-no-cooldown
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpand(node.id);
            }}
            className={`w-3.5 h-3.5 flex items-center justify-center shrink-0 rounded ${
              hasChildren
                ? 'text-[#78716c] hover:text-[#1c1917] cursor-pointer'
                : 'opacity-0 pointer-events-none'
            }`}
            aria-label={isExpanded ? '折叠' : '展开'}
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
                <GroupFolderIcon color={node.color} size={16} />
                <span ref={measureRef} className="flex-1 min-w-0 truncate">
                  {node.name}
                </span>
              </div>
            )}
          </OverflowTooltipRegion>

          {/* Circular Count Badge matching reference screenshot */}
          <span
            className={`shrink-0 min-w-[22px] h-[22px] px-1.5 rounded-full items-center justify-center text-[11.5px] tabular-nums ${
              isMenuOpen ? 'hidden' : 'inline-flex group-hover:hidden'
            } ${
              isSelected
                ? 'bg-white text-[#0f766e] font-semibold shadow-2xs'
                : 'bg-[#efede8] text-[#78716c]'
            }`}
          >
            {nodeCounts.totalCount}
          </span>

          {/* Hover-only actions matching screenshot: FolderPlus + More (...) */}
          <div
            className={`shrink-0 items-center gap-0.5 ${
              isMenuOpen ? 'flex' : 'hidden group-hover:flex'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-no-cooldown
              onClick={() => {
                setOpenMenu(null);
                setNewName('');
                setNewColor('');
                setCreateModal({ open: true, parentId: node.id, parentName: node.name });
              }}
              className="w-6 h-6 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-white/90 hover:text-[#0f766e] cursor-pointer"
              title="新建子分组"
            >
              <FolderPlus className="w-[14px] h-[14px]" />
            </button>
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
              className="w-6 h-6 rounded-[7px] flex items-center justify-center text-[#57534e] hover:bg-white/90 hover:text-[#0f766e] cursor-pointer"
              title="更多操作"
            >
              <MoreHorizontal className="w-[14px] h-[14px]" />
            </button>
          </div>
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
        <span className="text-[13.5px] font-semibold text-[#1c1917]">{title}</span>
        <button
          type="button"
          onClick={() => {
            setNewName('');
            setNewColor('');
            setCreateModal({ open: true, parentId: null });
          }}
          className="w-7 h-7 rounded-[8px] flex items-center justify-center text-[#57534e] hover:text-[#0f766e] hover:bg-[rgba(15,118,110,0.09)] transition-colors cursor-pointer"
          title="新增分组"
        >
          <FolderPlus className="w-[16px] h-[16px]" />
        </button>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-2 pt-2.5 pb-2 space-y-1"
      >
        <button
          type="button"
          data-no-cooldown
          onClick={() => onSelect('all')}
          className={`w-full h-[36px] flex items-center gap-2 px-2.5 rounded-[10px] text-[13.5px] transition-colors cursor-pointer ${
            selectedGroupId === 'all' || !selectedGroupId
              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-medium'
              : 'text-[#292524] hover:bg-[#efede8]'
          }`}
        >
          <Folder className="w-[16px] h-[16px] shrink-0 text-[#0f766e]" />
          <span className="flex-1 text-left truncate">{allLabel}</span>
          <span
            className={`min-w-[22px] h-[22px] px-1.5 rounded-full inline-flex items-center justify-center text-[11.5px] tabular-nums ${
              selectedGroupId === 'all' || !selectedGroupId
                ? 'bg-white text-[#0f766e] font-semibold shadow-2xs'
                : 'bg-[#efede8] text-[#78716c]'
            }`}
          >
            {totalCount}
          </span>
        </button>

        {ungroupedCount > 0 && (
          <button
            type="button"
            data-no-cooldown
            onClick={() => onSelect('ungrouped')}
            className={`w-full h-[36px] flex items-center gap-2 px-2.5 rounded-[10px] text-[13.5px] transition-colors cursor-pointer ${
              selectedGroupId === 'ungrouped'
                ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-medium'
                : 'text-[#57534e] hover:bg-[#efede8]'
            }`}
          >
            <Inbox className="w-[16px] h-[16px] shrink-0 text-[#9a948a]" />
            <span className="flex-1 text-left truncate">未分组</span>
            <span
              className={`min-w-[22px] h-[22px] px-1.5 rounded-full inline-flex items-center justify-center text-[11.5px] tabular-nums ${
                selectedGroupId === 'ungrouped'
                  ? 'bg-white text-[#0f766e] font-semibold shadow-2xs'
                  : 'bg-[#efede8] text-[#78716c]'
              }`}
            >
              {ungroupedCount}
            </span>
          </button>
        )}

        {tree.length > 0 && <div className="my-2 border-t border-[#ece9e1]" />}

        <div className="space-y-0.5">
          {tree.map((root, idx) => renderNode(root, idx, tree.length))}
        </div>

        {tree.length === 0 && (
          <p className="px-3 py-4 text-[12px] text-[#9a948a] text-center">
            点击右上角图标创建多级分组
          </p>
        )}
      </div>

      {/* Bottom Storage Budget Widget */}
      <div className="mx-3 mb-3 mt-1 p-3 rounded-[12px] border border-[#e5e2da] bg-white space-y-2 shrink-0">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-[#57534e] font-medium">存储用量</span>
          <span className="text-[#1c1917] font-semibold tabular-nums">
            {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
          </span>
        </div>
        <div className="h-[6px] w-full rounded-full bg-[#efede8] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.max(2, usagePercent)}%`,
              background:
                usagePercent >= 90
                  ? '#c4320a'
                  : 'linear-gradient(90deg, #0f766e 0%, #14b8a6 100%)',
            }}
          />
        </div>
      </div>

      {/* Portal Context Menu with Viewport-Aware Flip */}
      {openMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            data-no-cooldown
            onClick={(e) => e.stopPropagation()}
            className="w-48 bg-white rounded-[12px] shadow-[0_18px_40px_-14px_rgba(28,25,23,0.18),0_2px_8px_rgba(28,25,23,0.06)] border border-[#e5e2da] p-1.5 text-[12.5px] text-[#292524]"
          >
            <div className="flex items-center justify-between px-2 py-1 border-b border-[#ece9e1] mb-1">
              <span className="text-[11.5px] text-[#9a948a]">同级排序</span>
              <div className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={openMenu.siblingIndex === 0}
                  onClick={async () => {
                    const targetId = openMenu.node.id;
                    setOpenMenu(null);
                    await onReorder(targetId, 'up');
                  }}
                  className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] disabled:opacity-30 cursor-pointer"
                  title="同级上移"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={openMenu.siblingIndex >= openMenu.siblingCount - 1}
                  onClick={async () => {
                    const targetId = openMenu.node.id;
                    setOpenMenu(null);
                    await onReorder(targetId, 'down');
                  }}
                  className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] disabled:opacity-30 cursor-pointer"
                  title="同级下移"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const { id, name } = openMenu.node;
                setOpenMenu(null);
                setNewName('');
                setNewColor('');
                setCreateModal({ open: true, parentId: id, parentName: name });
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#57534e]" />
              <span>新建子分组</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const { id, name } = openMenu.node;
                setOpenMenu(null);
                setRenameModal({ open: true, id, name });
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[#57534e]" />
              <span>重命名</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const { id, name, color } = openMenu.node;
                setOpenMenu(null);
                setColorModal({
                  open: true,
                  id,
                  name,
                  color: color || '',
                });
              }}
              className="w-full h-8 flex items-center justify-between px-2 rounded-[8px] hover:bg-[#efede8] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Palette className="w-3.5 h-3.5 text-[#57534e]" />
                <span>图标颜色</span>
              </span>
              <GroupFolderIcon color={openMenu.node.color} size={14} />
            </button>

            <div className="my-1 border-t border-[#ece9e1]" />

            <button
              type="button"
              onClick={async () => {
                const { id, name } = openMenu.node;
                setOpenMenu(null);
                if (
                  window.confirm(
                    `确定删除分组「${name}」吗？子分组将自动提升到上一级，已关联项目将变为未分组。`,
                  )
                ) {
                  await onDelete(id);
                }
              }}
              className="w-full h-8 flex items-center gap-2 px-2 rounded-[8px] text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除分组</span>
            </button>
          </div>,
          document.body,
        )}

      {/* Create Group Modal with Full 20-Preset + HSV Color Picker */}
      <Modal
        open={createModal.open}
        onClose={() => setCreateModal({ open: false, parentId: null })}
        title={createModal.parentId ? `新建子分组（归属：${createModal.parentName}）` : '新增原型分组'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateModal({ open: false, parentId: null })}
              className="btn-paper"
            >
              取消
            </button>
            <button
              type="submit"
              form="create-group-form"
              disabled={submitting || !newName.trim()}
              className="btn-primary"
            >
              {submitting ? '创建中...' : '确定'}
            </button>
          </>
        }
      >
        <form id="create-group-form" onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[12.5px] font-semibold text-[#1c1917]">分组名称</label>
            <div className="flex items-center gap-2.5">
              <span className="w-[34px] h-[34px] rounded-[9px] border border-[#e5e2da] bg-[#fcfbf9] flex items-center justify-center shrink-0">
                <GroupFolderIcon color={newColor} size={18} />
              </span>
              <input
                type="text"
                autoFocus
                required
                maxLength={64}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例如：桌面收银机 / 售卖 / 订单"
                className="input-paper flex-1"
              />
            </div>
          </div>

          <GroupColorPicker value={newColor} onChange={setNewColor} disabled={submitting} />
        </form>
      </Modal>

      {/* Rename Group Modal */}
      <Modal
        open={renameModal.open}
        onClose={() => setRenameModal({ open: false, id: '', name: '' })}
        title="重命名分组"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRenameModal({ open: false, id: '', name: '' })}
              className="btn-paper"
            >
              取消
            </button>
            <button
              type="submit"
              form="rename-group-form"
              disabled={submitting || !renameModal.name.trim()}
              className="btn-primary"
            >
              保存
            </button>
          </>
        }
      >
        <form id="rename-group-form" onSubmit={handleRenameSubmit} className="space-y-1.5">
          <label className="block text-[12.5px] font-semibold text-[#1c1917]">新分组名称</label>
          <input
            type="text"
            autoFocus
            required
            maxLength={64}
            value={renameModal.name}
            onChange={(e) => setRenameModal((prev) => ({ ...prev, name: e.target.value }))}
            className="input-paper w-full"
          />
        </form>
      </Modal>

      {/* Edit Group Color Modal with Full 20-Preset + HSV Color Picker */}
      <Modal
        open={colorModal.open}
        onClose={() => setColorModal({ open: false, id: '', name: '', color: '' })}
        title={`设置图标颜色 · ${colorModal.name}`}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setColorModal({ open: false, id: '', name: '', color: '' })}
              className="btn-paper"
            >
              取消
            </button>
            <button
              type="submit"
              form="group-color-form"
              disabled={submitting}
              className="btn-primary"
            >
              {submitting ? '保存中...' : '保存颜色'}
            </button>
          </>
        }
      >
        <form id="group-color-form" onSubmit={handleColorSubmit} className="space-y-4">
          <div className="flex items-center gap-2.5 p-3 rounded-[10px] bg-[#fcfbf9] border border-[#e5e2da]">
            <GroupFolderIcon color={colorModal.color} size={20} />
            <span className="text-[13.5px] font-medium text-[#1c1917]">{colorModal.name}</span>
            <span className="ml-auto text-[12px] font-mono text-[#9a948a]">
              {colorModal.color || '默认'}
            </span>
          </div>
          <GroupColorPicker
            key={colorModal.id}
            value={colorModal.color}
            onChange={(nextHex) => setColorModal((prev) => ({ ...prev, color: nextHex }))}
            disabled={submitting}
          />
        </form>
      </Modal>
    </div>
  );
}
