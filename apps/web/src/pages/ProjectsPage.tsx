import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  FileCode2,
  Grid2X2,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  UploadCloud,
} from 'lucide-react';
import type {
  CategoryItem,
  PaginatedResult,
  ProjectItem,
  PrototypeGroupItem,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost, withBasePath } from '../lib/api';
import { useAuth } from '../lib/auth';
import { GroupTree } from '../components/GroupTree';
import { OverflowTooltip } from '../components/OverflowTooltip';
import { ProjectCard } from '../components/ProjectCard';
import { ProjectTable } from '../components/ProjectTable';
import { ProjectModal } from '../components/ProjectModal';
import { EditProjectModal } from '../components/EditProjectModal';
import { RevisionsModal } from '../components/RevisionsModal';
import { ShareModal } from '../components/ShareModal';
import { VisibilityConfirmModal } from '../components/VisibilityConfirmModal';
import { useToast } from '../components/Toast';

export function ProjectsPage() {
  const { user, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  // Persistent filter context bound to URL Query
  const groupId = searchParams.get('groupId') || 'all';
  const search = searchParams.get('search') || '';
  const visibility = searchParams.get('visibility') || 'all';
  const shareStatus = searchParams.get('shareStatus') || 'all';
  const docStatus = searchParams.get('docStatus') || 'all';
  const sortBy = searchParams.get('sortBy') || 'updatedAt';
  const viewMode = (searchParams.get('view') === 'list' ? 'list' : 'card') as 'card' | 'list';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);
  const [filtersOpen, setFiltersOpen] = useState(
    () => visibility !== 'all' || shareStatus !== 'all' || docStatus !== 'all' || sortBy !== 'updatedAt',
  );
  const [groups, setGroups] = useState<PrototypeGroupItem[]>([]);
  const [totalGroupProjects, setTotalGroupProjects] = useState(0);
  const [ungroupedCount, setUngroupedCount] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);

  const [data, setData] = useState<PaginatedResult<ProjectItem>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [modalMode, setModalMode] = useState<'create' | 'update'>('create');
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [metaEditingProject, setMetaEditingProject] = useState<ProjectItem | null>(null);
  const [revisionsProject, setRevisionsProject] = useState<ProjectItem | null>(null);
  const [shareProject, setShareProject] = useState<ProjectItem | null>(null);
  const [visibilityProject, setVisibilityProject] = useState<ProjectItem | null>(null);

  const updateQuery = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams);
      for (const [k, v] of Object.entries(patch)) {
        if (
          !v ||
          v === 'all' ||
          (k === 'view' && v === 'card') ||
          (k === 'sortBy' && v === 'updatedAt')
        ) {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      if (resetPage) next.delete('page');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const loadGroups = useCallback(async () => {
    try {
      const res = await apiGet<{
        items: PrototypeGroupItem[];
        totalCount: number;
        ungroupedCount: number;
      }>('/api/groups');
      setGroups(res.items);
      setTotalGroupProjects(res.totalCount);
      setUngroupedCount(res.ungroupedCount);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载分组失败');
    }
  }, [toast]);

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiGet<{ items: CategoryItem[] }>('/api/admin/categories');
      setCategories(res.items);
    } catch {
      // ignore
    }
  }, []);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (groupId && groupId !== 'all') qs.set('groupId', groupId);
      if (search) qs.set('search', search);
      if (visibility !== 'all') qs.set('visibility', visibility);
      if (shareStatus !== 'all') qs.set('shareStatus', shareStatus);
      if (docStatus !== 'all') qs.set('docStatus', docStatus);
      qs.set('sortBy', sortBy);
      qs.set('page', String(page));
      qs.set('pageSize', viewMode === 'list' ? '15' : '12');

      const res = await apiGet<PaginatedResult<ProjectItem>>(`/api/projects?${qs.toString()}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载项目列表失败');
    } finally {
      setLoading(false);
    }
  }, [groupId, search, visibility, shareStatus, docStatus, sortBy, page, viewMode, toast]);

  useEffect(() => {
    void loadGroups();
    void loadCategories();
  }, [loadGroups, loadCategories]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const activeGroupTitle = useMemo(() => {
    if (groupId === 'ungrouped') return '未分组';
    if (groupId && groupId !== 'all') {
      return groups.find((g) => g.id === groupId)?.name ?? '全部原型';
    }
    return '全部原型';
  }, [groupId, groups]);

  const hasActiveFilter =
    visibility !== 'all' || shareStatus !== 'all' || docStatus !== 'all' || sortBy !== 'updatedAt';

  const handleToggleVisibility = (project: ProjectItem) => {
    setVisibilityProject(project);
  };

  const handleCopyShareLink = async (project: ProjectItem) => {
    const url = `${window.location.origin}${withBasePath(`/s/${project.shareCode}/`)}`;
    await navigator.clipboard.writeText(url);
    toast.success('已复制分享链接');
  };

  const handleDeleteProject = async (project: ProjectItem) => {
    if (!window.confirm(`确定彻底删除「${project.name}」及其所有历史版本吗？此操作不可撤销。`)) {
      return;
    }
    try {
      await apiDelete(`/api/projects/${project.id}`);
      toast.success('原型已删除');
      await Promise.all([loadProjects(), loadGroups(), refreshUser()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleRefreshPreview = async (project: ProjectItem) => {
    try {
      await apiPost(`/api/projects/${project.id}/preview/refresh`);
      setData((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === project.id ? { ...item, previewStatus: 'queued' } : item,
        ),
      }));
      toast.info('已重新提交首页预览图截图');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '触发重新截图失败');
    }
  };

  const currentReturnUrl = `${location.pathname}${location.search}`;

  return (
    <section className="h-full min-h-0 paper-card grid grid-cols-1 md:grid-cols-[264px_minmax(0,1fr)] overflow-hidden">
      {/* Left Warm-Paper Group Tree + Storage Budget */}
      <aside className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1]">
        <GroupTree
          groups={groups}
          totalCount={totalGroupProjects}
          ungroupedCount={ungroupedCount}
          selectedGroupId={groupId}
          usedBytes={user?.usedBytes ?? 0}
          quotaBytes={user?.quotaBytes ?? 500 * 1024 * 1024}
          onSelect={(nextId) => updateQuery({ groupId: nextId === 'all' ? null : nextId })}
          onCreate={async (input) => {
            await apiPost('/api/groups', input);
            toast.success('分组已创建');
            await loadGroups();
          }}
          onUpdate={async (id, input) => {
            await apiPatch(`/api/groups/${id}`, input);
            toast.success('分组已更新');
            await loadGroups();
          }}
          onReorder={async (id, direction) => {
            await apiPost(`/api/groups/${id}/reorder`, { direction });
            await loadGroups();
          }}
          onDelete={async (id) => {
            await apiDelete(`/api/groups/${id}`);
            toast.success('分组已删除');
            if (groupId === id) updateQuery({ groupId: null });
            await Promise.all([loadGroups(), loadProjects()]);
          }}
        />
      </aside>

      {/* Right Main White Workspace Panel */}
      <div className="flex flex-col min-w-0 min-h-0 bg-white">
        {/* 56px Top Toolbar Matching Left Group Header */}
        <header className="min-h-[56px] shrink-0 px-5 border-b border-[#ece9e1] flex flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <OverflowTooltip
              as="h1"
              className="text-[16px] font-semibold tracking-[-0.015em] text-[#1c1917] truncate"
            >
              {activeGroupTitle}
            </OverflowTooltip>
            <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-2 rounded-full bg-[#efede8] text-[#57534e] text-[12px] font-medium tabular-nums shrink-0">
              {data.total}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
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
                placeholder="搜索原型名称"
                className="input-paper w-[180px] sm:w-[210px] !pr-8"
              />
              <button
                type="submit"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#0f766e] cursor-pointer"
                aria-label="搜索"
              >
                <Search className="w-[15px] h-[15px]" />
              </button>
            </form>

            <button
              type="button"
              data-no-cooldown
              onClick={() => setFiltersOpen((v) => !v)}
              className={`btn-paper !px-2.5 ${
                hasActiveFilter || filtersOpen
                  ? '!border-[#0f766e]/40 !bg-[rgba(15,118,110,0.09)] !text-[#0f766e]'
                  : ''
              }`}
              title="高级筛选与排序"
            >
              <SlidersHorizontal className="w-[14px] h-[14px]" />
              <span className="hidden sm:inline">筛选</span>
            </button>

            {/* Segmented Card / List Toggle */}
            <div
              data-no-cooldown
              className="inline-flex h-[34px] p-0.5 rounded-[9px] border border-[#e5e2da] bg-[#faf9f6]"
            >
              <button
                type="button"
                title="卡片视图"
                onClick={() => updateQuery({ view: 'card' }, false)}
                className={`w-[30px] h-full rounded-[7px] flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === 'card'
                    ? 'bg-white text-[#0f766e] shadow-2xs'
                    : 'text-[#9a948a] hover:text-[#1c1917]'
                }`}
              >
                <Grid2X2 className="w-[15px] h-[15px]" />
              </button>
              <button
                type="button"
                title="列表视图"
                onClick={() => updateQuery({ view: 'list' }, false)}
                className={`w-[30px] h-full rounded-[7px] flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-[#0f766e] shadow-2xs'
                    : 'text-[#9a948a] hover:text-[#1c1917]'
                }`}
              >
                <List className="w-[15px] h-[15px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setModalMode('create');
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
              className="btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>上传原型</span>
            </button>
          </div>
        </header>

        {/* Collapsible Secondary Filter Strip */}
        {filtersOpen && (
          <div className="px-5 py-2.5 bg-[#fcfbf9] border-b border-[#ece9e1] flex flex-wrap items-center gap-2 text-[12px]">
            <select
              value={visibility}
              onChange={(e) => updateQuery({ visibility: e.target.value })}
              className="input-paper !h-[28px] !text-[12px] !px-2.5"
            >
              <option value="all">全部公开状态</option>
              <option value="public">已公开</option>
              <option value="private">未公开（私有）</option>
            </select>
            <select
              value={shareStatus}
              onChange={(e) => updateQuery({ shareStatus: e.target.value })}
              className="input-paper !h-[28px] !text-[12px] !px-2.5"
            >
              <option value="all">全部分享状态</option>
              <option value="enabled">已分享</option>
              <option value="password">加密分享</option>
              <option value="disabled">未分享</option>
            </select>
            <select
              value={docStatus}
              onChange={(e) => updateQuery({ docStatus: e.target.value })}
              className="input-paper !h-[28px] !text-[12px] !px-2.5"
            >
              <option value="all">全部文档状态</option>
              <option value="has_prd">已收录 PRD</option>
              <option value="has_changelog">已收录迭代记录</option>
              <option value="has_any">含任一文档</option>
              <option value="no_docs">未收录文档</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => updateQuery({ sortBy: e.target.value })}
              className="input-paper !h-[28px] !text-[12px] !px-2.5"
            >
              <option value="updatedAt">按最近更新</option>
              <option value="pv">按访问最多</option>
              <option value="createdAt">按创建时间</option>
            </select>
            {(search || hasActiveFilter) && (
              <button
                type="button"
                onClick={() =>
                  updateQuery({
                    search: null,
                    visibility: null,
                    shareStatus: null,
                    docStatus: null,
                    sortBy: null,
                  })
                }
                className="text-[#0f766e] hover:underline ml-1 cursor-pointer font-medium"
              >
                重置筛选
              </button>
            )}
          </div>
        )}

        {/* Scrollable Content Region */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 @container">
          {loading ? (
            <div className="h-full flex items-center justify-center text-[13.5px] text-[#9a948a]">
              正在加载原型项目...
            </div>
          ) : data.items.length === 0 ? (
            <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-2.5 text-center">
              <FileCode2 className="w-11 h-11 text-[#0f766e]/80" />
              <div className="text-[15.5px] font-semibold text-[#1c1917]">暂无原型</div>
              <p className="text-[13px] text-[#57534e]">支持 HTML、ZIP、RAR 或完整项目文件夹</p>
              <button
                type="button"
                onClick={() => {
                  setModalMode('create');
                  setEditingProject(null);
                  setProjectModalOpen(true);
                }}
                className="btn-primary mt-1"
              >
                <UploadCloud className="w-4 h-4" />
                <span>上传原型</span>
              </button>
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[780px]:grid-cols-3 @[1020px]:grid-cols-4 gap-[14px]">
              {data.items.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  returnTo={currentReturnUrl}
                  canManage={true}
                  onEditProject={setMetaEditingProject}
                  onUpdateProject={(p) => {
                    setModalMode('update');
                    setEditingProject(p);
                    setProjectModalOpen(true);
                  }}
                  onOpenRevisions={setRevisionsProject}
                  onOpenShare={setShareProject}
                  onToggleVisibility={handleToggleVisibility}
                  onRefreshPreview={handleRefreshPreview}
                  onDelete={handleDeleteProject}
                  onProjectPatched={(updated) =>
                    setData((prev) => ({
                      ...prev,
                      items: prev.items.map((i) => (i.id === updated.id ? updated : i)),
                    }))
                  }
                />
              ))}
            </div>
          ) : (
            <ProjectTable
              projects={data.items}
              page={data.page}
              pageSize={data.pageSize}
              returnTo={currentReturnUrl}
              canManageFn={() => true}
              onEditProject={setMetaEditingProject}
              onUpdateProject={(p) => {
                setModalMode('update');
                setEditingProject(p);
                setProjectModalOpen(true);
              }}
              onOpenRevisions={setRevisionsProject}
              onOpenShare={setShareProject}
              onCopyShareLink={handleCopyShareLink}
              onToggleVisibility={handleToggleVisibility}
              onRefreshPreview={handleRefreshPreview}
              onDelete={handleDeleteProject}
            />
          )}
        </div>

        {/* Clean Warm Pagination Footer */}
        {data.total > 0 && (
          <footer className="h-[46px] shrink-0 px-5 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-between text-[12.5px] text-[#57534e]">
            <span>共 {data.total} 条记录</span>
            {data.totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => updateQuery({ page: String(data.page - 1) }, false)}
                  className="btn-paper !h-[28px] !px-2 !text-[12px]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>上一页</span>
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
                  <span>下一页</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </footer>
        )}
      </div>

      <ProjectModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        mode={modalMode}
        project={editingProject}
        groups={groups}
        categories={categories}
        defaultGroupId={groupId}
        onSuccess={() => {
          void loadProjects();
          void loadGroups();
          void refreshUser();
        }}
      />

      <EditProjectModal
        open={Boolean(metaEditingProject)}
        onClose={() => setMetaEditingProject(null)}
        project={metaEditingProject}
        groups={groups}
        onSuccess={() => {
          void loadProjects();
          void loadGroups();
        }}
      />

      <RevisionsModal
        open={Boolean(revisionsProject)}
        onClose={() => setRevisionsProject(null)}
        project={revisionsProject}
        canManage={true}
        onRestored={(updated) => {
          setRevisionsProject(updated);
          void loadProjects();
        }}
      />

      <ShareModal
        open={Boolean(shareProject)}
        onClose={() => setShareProject(null)}
        project={shareProject}
        onUpdated={() => void loadProjects()}
      />

      <VisibilityConfirmModal
        open={Boolean(visibilityProject)}
        onClose={() => setVisibilityProject(null)}
        project={visibilityProject}
        categories={categories}
        onUpdated={(updated) =>
          setData((prev) => ({
            ...prev,
            items: prev.items.map((i) => (i.id === updated.id ? updated : i)),
          }))
        }
      />
    </section>
  );
}
