import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder,
  Search,
  X,
} from 'lucide-react';
import {
  buildTree,
  type CategoryItem,
  type PaginatedResult,
  type ProjectItem,
  type TreeNode,
} from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { OverflowTooltip, OverflowTooltipRegion } from '../components/OverflowTooltip';
import { ProjectCard } from '../components/ProjectCard';
import { RevisionsModal } from '../components/RevisionsModal';
import { useToast } from '../components/Toast';

export function SquarePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const categoryId = searchParams.get('categoryId') || 'all';
  const search = searchParams.get('search') || '';
  const sortBy = searchParams.get('sortBy') === 'pv' ? 'pv' : 'updatedAt';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);
  const [treeFilter, setTreeFilter] = useState('');
  const [activeRootEndId, setActiveRootEndId] = useState<string>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [totalPublic, setTotalPublic] = useState(0);
  const [data, setData] = useState<PaginatedResult<ProjectItem>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [revisionsProject, setRevisionsProject] = useState<ProjectItem | null>(null);

  const tree = useMemo(() => buildTree(categories), [categories]);
  const rootEnds = tree;

  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  useEffect(() => {
    if (categories.length > 0 && expanded.size === 0) {
      setExpanded(new Set(categories.map((c) => c.id)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories.length]);

  const updateQuery = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === 'all') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryId !== 'all') qs.set('categoryId', categoryId);
      if (search) qs.set('search', search);
      qs.set('sortBy', sortBy);
      qs.set('page', String(page));

      const [catRes, projRes] = await Promise.all([
        apiGet<{ items: CategoryItem[]; totalPublic: number }>('/api/square/categories'),
        apiGet<PaginatedResult<ProjectItem>>(`/api/square/projects?${qs.toString()}`),
      ]);
      setCategories(catRes.items);
      setTotalPublic(catRes.totalPublic);
      setData(projRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载公开广场失败');
    } finally {
      setLoading(false);
    }
  }, [categoryId, search, sortBy, page, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectRootEnd = (endId: string) => {
    setActiveRootEndId(endId);
    updateQuery({ categoryId: endId === 'all' ? null : endId });
  };

  const activeEndNode = useMemo(
    () => (activeRootEndId === 'all' ? null : rootEnds.find((r) => r.id === activeRootEndId) ?? null),
    [activeRootEndId, rootEnds],
  );

  const visibleBranches = activeEndNode ? activeEndNode.children : rootEnds;

  const matchesTreeFilter = useCallback(
    (node: TreeNode<CategoryItem>): boolean => {
      if (!treeFilter.trim()) return true;
      const needle = treeFilter.trim().toLowerCase();
      if (node.name.toLowerCase().includes(needle)) return true;
      return node.children.some((c) => matchesTreeFilter(c));
    },
    [treeFilter],
  );

  const currentPath = useMemo(() => {
    if (!categoryId || categoryId === 'all') return [];
    const chain: CategoryItem[] = [];
    let cursor = byId.get(categoryId);
    while (cursor) {
      chain.unshift(cursor);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return chain;
  }, [categoryId, byId]);

  const renderBranch = (node: TreeNode<CategoryItem>, depth: number) => {
    if (!matchesTreeFilter(node)) return null;
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(node.id) || Boolean(treeFilter.trim());
    const isSelected = categoryId === node.id;

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => updateQuery({ categoryId: node.id })}
          className={`flex items-center gap-1.5 pr-2.5 h-[33px] rounded-[9px] text-[13px] transition-colors cursor-pointer ${
            isSelected
              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
              : 'text-[#292524] hover:bg-[#efede8]'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!hasChildren) return;
              setExpanded((prev) => {
                const next = new Set(prev);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                return next;
              });
            }}
            className={`w-4 h-4 flex items-center justify-center shrink-0 ${
              hasChildren ? 'text-[#9a948a] cursor-pointer' : 'opacity-0 pointer-events-none'
            }`}
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          <OverflowTooltipRegion text={node.name}>
            {({ measureRef, triggerHandlers }) => (
              <div
                className="flex-1 min-w-0 flex items-center gap-1.5"
                {...triggerHandlers}
              >
                <Folder className="w-[14px] h-[14px] text-[#0f766e]/75 shrink-0" />
                <span ref={measureRef} className="flex-1 min-w-0 truncate">
                  {node.name}
                </span>
              </div>
            )}
          </OverflowTooltipRegion>
          <span className="shrink-0 text-[11.5px] tabular-nums text-[#9a948a]">
            {node.totalCount ?? node.selfCount ?? 0}
          </span>
        </div>
        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {node.children.map((child) => renderBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section className="h-full min-h-0 paper-card flex flex-col overflow-hidden">
      {/* Row 1: Top Product-End Switcher Bar (S1b) */}
      <header className="min-h-[56px] shrink-0 px-5 py-2 border-b border-[#ece9e1] flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="flex items-center gap-4 min-w-0 flex-wrap">
          <h1 className="text-[16px] font-semibold tracking-[-0.015em] text-[#1c1917] shrink-0">
            公开广场
          </h1>
          <div
            className="flex items-center gap-1.5 flex-wrap"
            role="tablist"
            aria-label="业务端切换"
            data-no-cooldown
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeRootEndId === 'all'}
              onClick={() => selectRootEnd('all')}
              className={`h-[30px] px-3 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeRootEndId === 'all'
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-[#efede8] text-[#57534e] hover:text-[#1c1917]'
              }`}
            >
              <span>全部</span>
              <span className="opacity-80 tabular-nums">{totalPublic}</span>
            </button>
            {rootEnds.map((end) => (
              <button
                key={end.id}
                type="button"
                role="tab"
                aria-selected={activeRootEndId === end.id}
                onClick={() => selectRootEnd(end.id)}
                className={`h-[30px] px-3 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeRootEndId === end.id
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-[#efede8] text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                <span>{end.name}</span>
                <span className="opacity-80 tabular-nums">
                  {end.totalCount ?? end.selfCount ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
        <span className="text-[12px] text-[#9a948a] shrink-0">共 {totalPublic} 个公开原型</span>
      </header>

      {/* Row 2: Two-Column Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[264px_minmax(0,1fr)] overflow-hidden">
        <aside
          data-no-cooldown
          className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1] bg-[#fcfbf9]"
        >
          <div className="h-[48px] shrink-0 px-2.5 border-b border-[#ece9e1] flex items-center">
            <div className="relative w-full">
              <Search className="w-[13px] h-[13px] text-[#9a948a] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={treeFilter}
                onChange={(e) => setTreeFilter(e.target.value)}
                placeholder="筛选分类 / 功能点"
                className="input-paper w-full !h-[30px] !pl-7 !pr-7 !text-[12px]"
              />
              {treeFilter && (
                <button
                  type="button"
                  onClick={() => setTreeFilter('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#1c1917] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-0.5">
            <button
              type="button"
              onClick={() =>
                updateQuery({ categoryId: activeEndNode ? activeEndNode.id : null })
              }
              className={`w-full h-[34px] flex items-center gap-2 px-2.5 rounded-[10px] text-[13px] transition-colors cursor-pointer ${
                (activeEndNode ? categoryId === activeEndNode.id : categoryId === 'all')
                  ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                  : 'text-[#292524] hover:bg-[#efede8]'
              }`}
            >
              <Folder className="w-[15px] h-[15px] text-[#0f766e] shrink-0" />
              <OverflowTooltip as="span" className="flex-1 text-left truncate">
                {activeEndNode ? `全部 · ${activeEndNode.name}` : '全部公开原型'}
              </OverflowTooltip>
              <span className="shrink-0 text-[11.5px] tabular-nums text-[#9a948a]">
                {activeEndNode ? (activeEndNode.totalCount ?? 0) : totalPublic}
              </span>
            </button>

            <div className="pt-1 space-y-0.5">
              {visibleBranches.map((branch) => renderBranch(branch, 0))}
            </div>
          </div>
        </aside>

        {/* Right Gallery */}
        <div className="flex flex-col min-w-0 min-h-0 bg-white">
          <div className="h-[48px] shrink-0 px-5 border-b border-[#ece9e1] flex items-center justify-between gap-3">
            <div
              data-no-cooldown
              className="flex items-center gap-1.5 text-[13px] text-[#57534e] min-w-0 overflow-hidden"
            >
              {currentPath.length === 0 ? (
                <span className="font-semibold text-[#1c1917] truncate">全部公开原型</span>
              ) : (
                currentPath.map((c, idx) => (
                  <React.Fragment key={c.id}>
                    {idx > 0 && <span className="text-[#c2bcb0] shrink-0">/</span>}
                    <OverflowTooltip
                      as="button"
                      type="button"
                      text={c.name}
                      onClick={() => updateQuery({ categoryId: c.id })}
                      className={`hover:text-[#0f766e] cursor-pointer truncate min-w-0 ${
                        idx === currentPath.length - 1 ? 'font-semibold text-[#1c1917]' : ''
                      }`}
                    >
                      {c.name}
                    </OverflowTooltip>
                  </React.Fragment>
                ))
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateQuery({ search: searchInput.trim() || null });
                }}
                className="relative"
              >
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索公开原型或作者"
                  className="input-paper !h-[30px] w-[180px] !pr-7 !text-[12.5px]"
                />
                <button
                  type="submit"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9a948a] cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </form>
              <select
                value={sortBy}
                onChange={(e) => updateQuery({ sortBy: e.target.value })}
                className="input-paper !h-[30px] !text-[12px] !px-2.5"
              >
                <option value="updatedAt">最近更新</option>
                <option value="pv">访问最多</option>
              </select>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 @container">
            {loading ? (
              <div className="h-full flex items-center justify-center text-[13.5px] text-[#9a948a]">
                正在加载公开广场...
              </div>
            ) : data.items.length === 0 ? (
              <div className="h-full min-h-[280px] flex items-center justify-center text-[13.5px] text-[#9a948a]">
                当前分类下暂无公开原型
              </div>
            ) : (
              <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[780px]:grid-cols-3 @[1020px]:grid-cols-4 gap-[14px]">
                {data.items.map((p) => (
                  <ProjectCard
                    key={p.id}
                    project={p}
                    returnTo={returnTo}
                    canManage={false}
                    onOpenRevisions={setRevisionsProject}
                  />
                ))}
              </div>
            )}
          </div>

          {data.totalPages > 1 && (
            <footer className="h-[46px] shrink-0 px-5 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-between text-[12.5px] text-[#57534e]">
              <span>共 {data.total} 个公开原型</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => updateQuery({ page: String(data.page - 1) }, false)}
                  className="btn-paper !h-[28px] !px-2 !text-[12px]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  上一页
                </button>
                <span className="px-2 tabular-nums">
                  {data.page} / {data.totalPages}
                </span>
                <button
                  type="button"
                  disabled={data.page >= data.totalPages}
                  onClick={() => updateQuery({ page: String(data.page + 1) }, false)}
                  className="btn-paper !h-[28px] !px-2 !text-[12px]"
                >
                  下一页
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </footer>
          )}
        </div>
      </div>

      <RevisionsModal
        open={Boolean(revisionsProject)}
        onClose={() => setRevisionsProject(null)}
        project={revisionsProject}
        canManage={false}
        onRestored={() => undefined}
      />
    </section>
  );
}
