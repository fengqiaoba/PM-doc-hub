import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Grid2X2,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  UploadCloud,
} from 'lucide-react';
import type { DocumentGroupItem, DocumentItem, PaginatedResult } from '@pm-doc-hub/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';
import { useAuth } from '../lib/auth';
import { DocumentCard } from '../components/DocumentCard';
import { DocumentRevisionsModal } from '../components/DocumentRevisionsModal';
import { DocumentShareModal } from '../components/DocumentShareModal';
import { DocumentTable } from '../components/DocumentTable';
import { DocumentUploadModal } from '../components/DocumentUploadModal';
import { EditDocumentModal } from '../components/EditDocumentModal';
import { GroupTree } from '../components/GroupTree';
import { OverflowTooltip } from '../components/OverflowTooltip';
import { useToast } from '../components/Toast';

export function DocumentsPage() {
  const { user, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const groupId = searchParams.get('groupId') || 'all';
  const search = searchParams.get('search') || '';
  const format = searchParams.get('format') || 'all';
  const shareStatus = searchParams.get('shareStatus') || 'all';
  const sortBy = searchParams.get('sortBy') || 'updatedAt';
  const viewMode = (searchParams.get('view') === 'list' ? 'list' : 'card') as 'card' | 'list';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);
  const [filtersOpen, setFiltersOpen] = useState(
    () => format !== 'all' || shareStatus !== 'all' || sortBy !== 'updatedAt',
  );
  const [groups, setGroups] = useState<DocumentGroupItem[]>([]);
  const [totalGroupDocs, setTotalGroupDocs] = useState(0);
  const [ungroupedCount, setUngroupedCount] = useState(0);

  const [data, setData] = useState<PaginatedResult<DocumentItem>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [uploadMode, setUploadMode] = useState<'create' | 'update'>('create');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [updatingDoc, setUpdatingDoc] = useState<DocumentItem | null>(null);
  const [metaEditingDoc, setMetaEditingDoc] = useState<DocumentItem | null>(null);
  const [revisionsDoc, setRevisionsDoc] = useState<DocumentItem | null>(null);
  const [shareDoc, setShareDoc] = useState<DocumentItem | null>(null);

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
        items: DocumentGroupItem[];
        totalCount: number;
        ungroupedCount: number;
      }>('/api/document-groups');
      setGroups(res.items);
      setTotalGroupDocs(res.totalCount);
      setUngroupedCount(res.ungroupedCount);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载文档分组失败');
    }
  }, [toast]);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (groupId && groupId !== 'all') qs.set('groupId', groupId);
      if (search) qs.set('search', search);
      if (format !== 'all') qs.set('format', format);
      if (shareStatus !== 'all') qs.set('shareStatus', shareStatus);
      qs.set('sortBy', sortBy);
      qs.set('page', String(page));
      qs.set('pageSize', viewMode === 'list' ? '15' : '12');

      const res = await apiGet<PaginatedResult<DocumentItem>>(`/api/documents?${qs.toString()}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载文档列表失败');
    } finally {
      setLoading(false);
    }
  }, [groupId, search, format, shareStatus, sortBy, page, viewMode, toast]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const activeGroupTitle = useMemo(() => {
    if (groupId === 'ungrouped') return '未分组';
    if (groupId && groupId !== 'all') {
      return groups.find((g) => g.id === groupId)?.name ?? '全部文档';
    }
    return '全部文档';
  }, [groupId, groups]);

  const activeFilterCount =
    (format !== 'all' ? 1 : 0) +
    (shareStatus !== 'all' ? 1 : 0) +
    (sortBy !== 'updatedAt' ? 1 : 0);

  const handleRefreshAll = () => {
    void loadGroups();
    void loadDocuments();
    void refreshUser();
  };

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`确认删除文档「${doc.name}」及其全部历史版本？删除后不可恢复。`)) {
      return;
    }
    try {
      await apiDelete(`/api/documents/${doc.id}`);
      toast.success('文档已删除');
      handleRefreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section className="h-full min-h-0 paper-card grid grid-cols-1 md:grid-cols-[264px_minmax(0,1fr)] overflow-hidden">
      {/* Left Document Group Tree */}
      <aside className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1]">
        <GroupTree
          groups={groups}
          title="文档分组"
          allLabel="全部文档"
          totalCount={totalGroupDocs}
          ungroupedCount={ungroupedCount}
          selectedGroupId={groupId}
          usedBytes={user?.usedBytes}
          quotaBytes={user?.quotaBytes}
          onSelect={(id) => updateQuery({ groupId: id === 'all' ? null : id })}
          onCreate={async (input) => {
            await apiPost('/api/document-groups', input);
            toast.success('文档分组已创建');
            await loadGroups();
          }}
          onUpdate={async (id, input) => {
            await apiPatch(`/api/document-groups/${id}`, input);
            toast.success('文档分组已更新');
            await loadGroups();
          }}
          onReorder={async (id, direction) => {
            await apiPost(`/api/document-groups/${id}/reorder`, { direction });
            await loadGroups();
          }}
          onDelete={async (id) => {
            await apiDelete(`/api/document-groups/${id}`);
            toast.success('文档分组已删除');
            if (groupId === id) updateQuery({ groupId: null });
            await loadGroups();
            await loadDocuments();
          }}
        />
      </aside>

      {/* Main Content */}
      <div className="flex flex-col min-w-0 min-h-0 bg-white">
        {/* Top Toolbar */}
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
                placeholder="搜索文档名称、文件名或内容"
                className="input-paper w-[210px] !pr-8"
              />
              <button
                type="submit"
                aria-label="搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#1c1917] cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`btn-paper !px-3 ${
                filtersOpen || activeFilterCount > 0
                  ? '!border-[#0f766e]/40 !text-[#0f766e] !bg-[#f0fdfa]'
                  : ''
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>筛选</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#0f766e] text-white text-[10.5px] font-semibold tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <div className="inline-flex items-center p-0.5 rounded-[9px] bg-[#efede8] border border-[#e5e2da]">
              <button
                type="button"
                onClick={() => updateQuery({ view: 'card' }, false)}
                title="卡片视图"
                className={`w-[30px] h-[28px] rounded-[7px] flex items-center justify-center cursor-pointer ${
                  viewMode === 'card'
                    ? 'bg-white text-[#1c1917] shadow-2xs'
                    : 'text-[#78716c] hover:text-[#1c1917]'
                }`}
              >
                <Grid2X2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => updateQuery({ view: 'list' }, false)}
                title="列表视图"
                className={`w-[30px] h-[28px] rounded-[7px] flex items-center justify-center cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-[#1c1917] shadow-2xs'
                    : 'text-[#78716c] hover:text-[#1c1917]'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setUploadMode('create');
                setUpdatingDoc(null);
                setUploadModalOpen(true);
              }}
              className="btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>上传文档</span>
            </button>
          </div>
        </header>

        {/* Collapsible Filter Bar */}
        {filtersOpen && (
          <div className="shrink-0 px-5 py-2.5 border-b border-[#ece9e1] bg-[#fcfbf9] flex flex-wrap items-center gap-3 text-[12.5px]">
            <div className="flex items-center gap-1.5">
              <span className="text-[#78716c]">格式：</span>
              <select
                value={format}
                onChange={(e) => updateQuery({ format: e.target.value })}
                className="input-paper !h-[30px] !text-[12.5px] !py-0"
              >
                <option value="all">全部格式</option>
                <option value="md">Markdown (.md)</option>
                <option value="txt">纯文本 (.txt)</option>
                <option value="docx">Word (.docx)</option>
                <option value="doc">Word (.doc)</option>
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="xls">Excel (.xls)</option>
                <option value="pptx">PPT (.pptx)</option>
                <option value="ppt">PPT (.ppt)</option>
                <option value="office">全部 Office 文档</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#78716c]">分享状态：</span>
              <select
                value={shareStatus}
                onChange={(e) => updateQuery({ shareStatus: e.target.value })}
                className="input-paper !h-[30px] !text-[12.5px] !py-0"
              >
                <option value="all">全部</option>
                <option value="enabled">已开启外链</option>
                <option value="password">已设密码保护</option>
                <option value="disabled">未开启分享</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#78716c]">排序：</span>
              <select
                value={sortBy}
                onChange={(e) => updateQuery({ sortBy: e.target.value })}
                className="input-paper !h-[30px] !text-[12.5px] !py-0"
              >
                <option value="updatedAt">最近更新</option>
                <option value="createdAt">最新创建</option>
                <option value="pv">阅读量最高</option>
              </select>
            </div>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => updateQuery({ format: null, shareStatus: null, sortBy: null })}
                className="text-[12px] text-[#0f766e] hover:underline cursor-pointer ml-auto"
              >
                重置筛选
              </button>
            )}
          </div>
        )}

        {/* Content List / Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 @container">
          {loading ? (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">正在加载文档...</div>
          ) : data.items.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-12 h-12 rounded-[14px] bg-[#f5f4f0] border border-[#e5e2da] flex items-center justify-center text-[#9a948a]">
                <FileText className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="text-[14.5px] font-semibold text-[#1c1917]">
                  {search || activeFilterCount > 0 ? '没有找到符合条件的文档' : '当前分组还没有文档'}
                </div>
                <p className="text-[12.5px] text-[#9a948a]">
                  支持上传 Markdown、TXT、Word、Excel、PPT 等常用文档并在线预览
                </p>
              </div>
              {!search && activeFilterCount === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadMode('create');
                    setUpdatingDoc(null);
                    setUploadModalOpen(true);
                  }}
                  className="btn-primary mt-1"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>上传第一份文档</span>
                </button>
              )}
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[780px]:grid-cols-3 @[1020px]:grid-cols-4 gap-[14px]">
              {data.items.map((doc) => (
                <DocumentCard
                  key={doc.id}
                  document={doc}
                  returnTo={returnTo}
                  canManage={true}
                  onEditMeta={(d) => setMetaEditingDoc(d)}
                  onUpdateFile={(d) => {
                    setUploadMode('update');
                    setUpdatingDoc(d);
                    setUploadModalOpen(true);
                  }}
                  onOpenRevisions={(d) => setRevisionsDoc(d)}
                  onOpenShare={(d) => setShareDoc(d)}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          ) : (
            <DocumentTable
              documents={data.items}
              returnTo={returnTo}
              canManageFn={() => true}
              onEditMeta={(d) => setMetaEditingDoc(d)}
              onUpdateFile={(d) => {
                setUploadMode('update');
                setUpdatingDoc(d);
                setUploadModalOpen(true);
              }}
              onOpenRevisions={(d) => setRevisionsDoc(d)}
              onOpenShare={(d) => setShareDoc(d)}
              onDelete={handleDelete}
            />
          )}
        </div>

        {/* Footer Pagination */}
        <footer className="h-[46px] shrink-0 px-5 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-between text-[12.5px] text-[#78716c]">
          <span>共 {data.total} 条记录</span>
          {data.totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => updateQuery({ page: String(data.page - 1) }, false)}
                className="btn-paper !h-[28px] !px-2"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 tabular-nums">
                {data.page} / {data.totalPages}
              </span>
              <button
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => updateQuery({ page: String(data.page + 1) }, false)}
                className="btn-paper !h-[28px] !px-2"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </footer>
      </div>

      {/* Modals */}
      <DocumentUploadModal
        open={uploadModalOpen}
        mode={uploadMode}
        document={updatingDoc}
        defaultGroupId={groupId}
        groups={groups}
        onClose={() => setUploadModalOpen(false)}
        onSuccess={handleRefreshAll}
      />

      <EditDocumentModal
        open={metaEditingDoc !== null}
        document={metaEditingDoc}
        groups={groups}
        onClose={() => setMetaEditingDoc(null)}
        onSuccess={handleRefreshAll}
      />

      <DocumentRevisionsModal
        open={revisionsDoc !== null}
        document={revisionsDoc}
        canManage={true}
        returnTo={returnTo}
        onClose={() => setRevisionsDoc(null)}
        onRestored={handleRefreshAll}
      />

      <DocumentShareModal
        open={shareDoc !== null}
        document={shareDoc}
        onClose={() => setShareDoc(null)}
        onUpdated={handleRefreshAll}
      />
    </section>
  );
}
