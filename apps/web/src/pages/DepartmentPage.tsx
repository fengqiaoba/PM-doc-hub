import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Grid2X2, List, Search } from 'lucide-react';
import type {
  CategoryItem,
  DepartmentItem,
  PaginatedResult,
  ProjectItem,
  PrototypeGroupItem,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPost, withBasePath } from '../lib/api';
import { DepartmentTree } from '../components/DepartmentTree';
import { OverflowTooltip } from '../components/OverflowTooltip';
import { ProjectCard } from '../components/ProjectCard';
import { ProjectTable } from '../components/ProjectTable';
import { ProjectModal } from '../components/ProjectModal';
import { EditProjectModal } from '../components/EditProjectModal';
import { RevisionsModal } from '../components/RevisionsModal';
import { ShareModal } from '../components/ShareModal';
import { VisibilityConfirmModal } from '../components/VisibilityConfirmModal';
import { useToast } from '../components/Toast';

type ScopedProject = ProjectItem & { canManage: boolean };

export function DepartmentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const departmentId = searchParams.get('departmentId') || 'all';
  const search = searchParams.get('search') || '';
  const visibility = searchParams.get('visibility') || 'all';
  const sortBy = searchParams.get('sortBy') === 'pv' ? 'pv' : 'updatedAt';
  const viewMode = (searchParams.get('view') === 'list' ? 'list' : 'card') as 'card' | 'list';

  const [searchInput, setSearchInput] = useState(search);
  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [groups, setGroups] = useState<PrototypeGroupItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [data, setData] = useState<PaginatedResult<ScopedProject>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [editingProject, setEditingProject] = useState<ScopedProject | null>(null);
  const [metaEditingProject, setMetaEditingProject] = useState<ScopedProject | null>(null);
  const [revisionsProject, setRevisionsProject] = useState<ScopedProject | null>(null);
  const [shareProject, setShareProject] = useState<ScopedProject | null>(null);
  const [visibilityProject, setVisibilityProject] = useState<ScopedProject | null>(null);

  const updateQuery = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === 'all') next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: true });
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (departmentId !== 'all') qs.set('departmentId', departmentId);
      if (search) qs.set('search', search);
      if (visibility !== 'all') qs.set('visibility', visibility);
      qs.set('sortBy', sortBy);

      const [deptRes, projRes, groupRes, catRes] = await Promise.all([
        apiGet<{ items: DepartmentItem[] }>('/api/department/tree'),
        apiGet<PaginatedResult<ScopedProject>>(`/api/department/projects?${qs.toString()}`),
        apiGet<{ items: PrototypeGroupItem[] }>('/api/groups'),
        apiGet<{ items: CategoryItem[] }>('/api/admin/categories'),
      ]);
      setDepts(deptRes.items);
      setData(projRes);
      setGroups(groupRes.items);
      setCategories(catRes.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载部门原型库失败');
    } finally {
      setLoading(false);
    }
  }, [departmentId, search, visibility, sortBy, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeDeptName =
    departmentId === 'all'
      ? '全部部门原型'
      : depts.find((d) => d.id === departmentId)?.name ?? '部门原型';

  const handleToggleVisibility = (project: ProjectItem) => {
    setVisibilityProject(project as ScopedProject);
  };

  const handleCopyShareLink = async (project: ProjectItem) => {
    const url = `${window.location.origin}${withBasePath(`/s/${project.shareCode}/`)}`;
    await navigator.clipboard.writeText(url);
    toast.success('已复制分享链接');
  };

  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section className="h-full min-h-0 paper-card grid grid-cols-1 md:grid-cols-[232px_minmax(0,1fr)] overflow-hidden">
      <aside className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1]">
        <DepartmentTree
          departments={depts}
          selectedId={departmentId}
          onSelect={(id) => updateQuery({ departmentId: id === 'all' ? null : id })}
          countMode="projects"
        />
      </aside>

      <div className="flex flex-col min-w-0 min-h-0 bg-white">
        <header className="min-h-[56px] shrink-0 px-5 border-b border-[#ece9e1] flex flex-wrap items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <OverflowTooltip
              as="h1"
              className="text-[16px] font-semibold tracking-[-0.015em] text-[#1c1917] truncate"
            >
              {activeDeptName}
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
                placeholder="搜索原型或上传人"
                className="input-paper w-[180px] !pr-8"
              />
              <button
                type="submit"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            <select
              value={visibility}
              onChange={(e) => updateQuery({ visibility: e.target.value })}
              className="input-paper !px-2.5"
            >
              <option value="all">全部可见性</option>
              <option value="public">已公开</option>
              <option value="private">未公开</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => updateQuery({ sortBy: e.target.value })}
              className="input-paper !px-2.5"
            >
              <option value="updatedAt">最近更新</option>
              <option value="pv">访问最多</option>
            </select>

            <div className="inline-flex h-[34px] p-0.5 rounded-[9px] border border-[#e5e2da] bg-[#faf9f6]">
              <button
                type="button"
                onClick={() => updateQuery({ view: null })}
                className={`w-[30px] h-full rounded-[7px] flex items-center justify-center cursor-pointer ${
                  viewMode === 'card' ? 'bg-white text-[#0f766e] shadow-2xs' : 'text-[#9a948a]'
                }`}
              >
                <Grid2X2 className="w-[15px] h-[15px]" />
              </button>
              <button
                type="button"
                onClick={() => updateQuery({ view: 'list' })}
                className={`w-[30px] h-full rounded-[7px] flex items-center justify-center cursor-pointer ${
                  viewMode === 'list' ? 'bg-white text-[#0f766e] shadow-2xs' : 'text-[#9a948a]'
                }`}
              >
                <List className="w-[15px] h-[15px]" />
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 @container">
          {loading ? (
            <div className="h-full flex items-center justify-center text-[13.5px] text-[#9a948a]">
              正在加载部门原型库...
            </div>
          ) : data.items.length === 0 ? (
            <div className="h-full min-h-[280px] flex items-center justify-center text-[13.5px] text-[#9a948a]">
              当前部门范围内暂无原型项目
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[780px]:grid-cols-3 @[1020px]:grid-cols-4 gap-[14px]">
              {data.items.map((p) => (
                <ProjectCard
                  key={p.id}
                  project={p}
                  returnTo={returnTo}
                  canManage={p.canManage}
                  onEditProject={(proj) => setMetaEditingProject(proj as ScopedProject)}
                  onUpdateProject={(proj) => setEditingProject(proj as ScopedProject)}
                  onOpenRevisions={(proj) => setRevisionsProject(proj as ScopedProject)}
                  onOpenShare={(proj) => setShareProject(proj as ScopedProject)}
                  onToggleVisibility={handleToggleVisibility}
                  onRefreshPreview={async (proj) => {
                    await apiPost(`/api/projects/${proj.id}/preview/refresh`);
                    toast.info('已触发重新截图');
                    void loadData();
                  }}
                  onDelete={async (proj) => {
                    if (!window.confirm(`确定删除部门项目「${proj.name}」吗？`)) return;
                    await apiDelete(`/api/projects/${proj.id}`);
                    toast.success('项目已删除');
                    void loadData();
                  }}
                />
              ))}
            </div>
          ) : (
            <ProjectTable
              projects={data.items}
              page={data.page}
              pageSize={data.pageSize}
              returnTo={returnTo}
              canManageFn={(proj) => Boolean((proj as ScopedProject).canManage)}
              onEditProject={(proj) => setMetaEditingProject(proj as ScopedProject)}
              onUpdateProject={(proj) => setEditingProject(proj as ScopedProject)}
              onOpenRevisions={(proj) => setRevisionsProject(proj as ScopedProject)}
              onOpenShare={(proj) => setShareProject(proj as ScopedProject)}
              onCopyShareLink={handleCopyShareLink}
              onToggleVisibility={handleToggleVisibility}
              onRefreshPreview={async (proj) => {
                await apiPost(`/api/projects/${proj.id}/preview/refresh`);
                toast.info('已触发重新截图');
                void loadData();
              }}
              onDelete={async (proj) => {
                if (!window.confirm(`确定删除部门项目「${proj.name}」吗？`)) return;
                await apiDelete(`/api/projects/${proj.id}`);
                toast.success('项目已删除');
                void loadData();
              }}
            />
          )}
        </div>
      </div>

      <ProjectModal
        open={Boolean(editingProject)}
        onClose={() => setEditingProject(null)}
        mode="update"
        project={editingProject}
        groups={groups}
        categories={categories}
        onSuccess={() => void loadData()}
      />

      <EditProjectModal
        open={Boolean(metaEditingProject)}
        onClose={() => setMetaEditingProject(null)}
        project={metaEditingProject}
        groups={groups}
        onSuccess={() => void loadData()}
      />

      <RevisionsModal
        open={Boolean(revisionsProject)}
        onClose={() => setRevisionsProject(null)}
        project={revisionsProject}
        canManage={Boolean(revisionsProject?.canManage)}
        onRestored={() => void loadData()}
      />

      <ShareModal
        open={Boolean(shareProject)}
        onClose={() => setShareProject(null)}
        project={shareProject}
        onUpdated={() => void loadData()}
      />

      <VisibilityConfirmModal
        open={Boolean(visibilityProject)}
        onClose={() => setVisibilityProject(null)}
        project={visibilityProject}
        categories={categories}
        onUpdated={(updated) =>
          setData((prev) => ({
            ...prev,
            items: prev.items.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)),
          }))
        }
      />
    </section>
  );
}
