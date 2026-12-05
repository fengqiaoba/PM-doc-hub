import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CategoryItem } from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from '../../lib/api';
import {
  buildCategoryTree,
  getInitialExpandedIds,
  toggleAccordionExpand,
  type CategoryTreeOption,
} from '../../lib/category-tree';
import { Modal } from '../../components/Modal';
import { OverflowTooltip } from '../../components/OverflowTooltip';
import { useToast } from '../../components/Toast';

export function AdminCategoriesPage() {
  const toast = useToast();
  const [tree, setTree] = useState(() => buildCategoryTree([]));
  const [expandedIds, setExpandedIds] = useState<Set<string> | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryTreeOption | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (revealParentId?: string | null) => {
    setLoading(true);
    try {
      const res = await apiGet<{ items: CategoryItem[] }>('/api/admin/categories');
      const nextTree = buildCategoryTree(res.items);
      setTree(nextTree);
      setExpandedIds((current) => {
        const next = current === null
          ? getInitialExpandedIds(nextTree, '')
          : new Set([...current].filter((id) => nextTree.byId.get(id)?.hasChildren));

        // Show a newly created child even if its parent was collapsed or a leaf.
        return revealParentId && !next.has(revealParentId)
          ? toggleAccordionExpand(next, revealParentId, nextTree)
          : next;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载分类失败');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = (pId: string | null) => {
    setEditing(null);
    setParentId(pId);
    setName('');
    setModalOpen(true);
  };

  const openEdit = (item: CategoryTreeOption) => {
    setEditing(item);
    setParentId(item.parentId);
    setName(item.name);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      if (editing) {
        await apiPatch(`/api/admin/categories/${editing.id}`, { name: name.trim() });
        toast.success('分类已更新');
      } else {
        await apiPost('/api/admin/categories', { name: name.trim(), parentId });
        toast.success('分类已创建');
      }
      setModalOpen(false);
      await load(editing ? null : parentId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleCategory = (id: string) => {
    setExpandedIds((current) => current && toggleAccordionExpand(current, id, tree));
  };

  const renderNode = (
    node: CategoryTreeOption,
    siblingIndex: number,
    siblingCount: number,
  ) => {
    const isExpanded = node.hasChildren && (expandedIds?.has(node.id) ?? false);
    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${16 + node.depth * 24}px` }}
          className="group flex items-center justify-between pr-4 py-2.5 hover:bg-[#faf9f6] border-b border-[#ece9e1]"
        >
          <div className="flex items-center gap-2 min-w-0">
            {node.hasChildren ? (
              <button
                type="button"
                data-no-cooldown
                onClick={() => toggleCategory(node.id)}
                title={isExpanded ? '收起子分类' : '展开子分类'}
                aria-label={`${isExpanded ? '收起' : '展开'}${node.name}`}
                aria-expanded={isExpanded}
                className="w-6 h-6 rounded-[6px] inline-flex items-center justify-center shrink-0 text-[#78716c] hover:text-[#1c1917] hover:bg-[#e5e2da]/70 transition-colors cursor-pointer"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-6 h-6 shrink-0" aria-hidden="true" />
            )}
            <FolderTree className="w-4 h-4 text-[#0f766e] shrink-0" />
            <OverflowTooltip as="span" className="text-[13.5px] font-medium text-[#1c1917] truncate">
              {node.name}
            </OverflowTooltip>
            <span className="text-[12px] text-[#9a948a] shrink-0">({node.selfCount ?? 0} 个项目)</span>
          </div>

          <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => openCreate(node.id)}
              className="h-7 px-2 rounded-[7px] inline-flex items-center gap-1 text-[12px] text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>子分类</span>
            </button>
            <button
              type="button"
              onClick={() => openEdit(node)}
              className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] cursor-pointer"
              title="重命名"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={siblingIndex === 0}
              onClick={async () => {
                await apiPost(`/api/admin/categories/${node.id}/reorder`, { direction: 'up' });
                await load();
              }}
              className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:bg-[#efede8] disabled:opacity-30 cursor-pointer"
              title="上移"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={siblingIndex >= siblingCount - 1}
              onClick={async () => {
                await apiPost(`/api/admin/categories/${node.id}/reorder`, { direction: 'down' });
                await load();
              }}
              className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#57534e] hover:bg-[#efede8] disabled:opacity-30 cursor-pointer"
              title="下移"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(`确定删除分类「${node.name}」吗？`)) return;
                await apiDelete(`/api/admin/categories/${node.id}`);
                toast.success('分类已删除');
                await load();
              }}
              className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-[#c4320a] hover:bg-[#fee2e2] cursor-pointer"
              title="删除"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {isExpanded && node.children.map((c, i) => renderNode(c, i, node.children.length))}
      </div>
    );
  };

  return (
    <section className="h-full min-h-0 paper-card flex flex-col overflow-hidden">
      <header className="h-[56px] shrink-0 px-5 border-b border-[#ece9e1] flex items-center justify-between">
        <div>
          <h1 className="text-[16px] font-semibold text-[#1c1917]">业务分类</h1>
        </div>
        <button type="button" onClick={() => openCreate(null)} className="btn-primary">
          <Plus className="w-4 h-4" />
          <span>新建根分类</span>
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading ? (
          <div className="py-16 text-center text-[13.5px] text-[#9a948a]">正在加载业务分类...</div>
        ) : tree.roots.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] text-[#9a948a]">暂无业务分类</div>
        ) : (
          tree.roots.map((root, idx) => renderNode(root, idx, tree.roots.length))
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '重命名业务分类' : parentId ? '新建子分类' : '新建根分类'}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-paper">
              取消
            </button>
            <button type="submit" form="cat-form" disabled={submitting} className="btn-primary">
              保存
            </button>
          </>
        }
      >
        <form id="cat-form" onSubmit={handleSubmit} className="space-y-1.5">
          <label className="block text-[12.5px] font-medium text-[#1c1917]">分类名称</label>
          <input
            type="text"
            required
            autoFocus
            maxLength={64}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：交易履约"
            className="input-paper w-full"
          />
        </form>
      </Modal>
    </section>
  );
}
