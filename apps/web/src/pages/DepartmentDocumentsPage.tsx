import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, FileText, Grid2X2, List, Search } from 'lucide-react';
import type {
  DepartmentItem,
  DocumentGroupItem,
  DocumentItem,
  PaginatedResult,
} from '@pm-doc-hub/shared';
import { apiDelete, apiGet } from '../lib/api';
import { DepartmentTree } from '../components/DepartmentTree';
import { DocumentCard } from '../components/DocumentCard';
import { DocumentRevisionsModal } from '../components/DocumentRevisionsModal';
import { DocumentShareModal } from '../components/DocumentShareModal';
import { DocumentTable } from '../components/DocumentTable';
import { DocumentUploadModal } from '../components/DocumentUploadModal';
import { EditDocumentModal } from '../components/EditDocumentModal';
import { OverflowTooltip } from '../components/OverflowTooltip';
import { useToast } from '../components/Toast';

type ScopedDocument = DocumentItem & { canManage: boolean };

export function DepartmentDocumentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();

  const departmentId = searchParams.get('departmentId') || 'all';
  const search = searchParams.get('search') || '';
  const format = searchParams.get('format') || 'all';
  const sortBy = searchParams.get('sortBy') === 'pv' ? 'pv' : 'updatedAt';
  const viewMode = (searchParams.get('view') === 'list' ? 'list' : 'card') as 'card' | 'list';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);
  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [groups, setGroups] = useState<DocumentGroupItem[]>([]);
  const [data, setData] = useState<PaginatedResult<ScopedDocument>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);

  const [updatingDoc, setUpdatingDoc] = useState<ScopedDocument | null>(null);
  const [metaEditingDoc, setMetaEditingDoc] = useState<ScopedDocument | null>(null);
  const [revisionsDoc, setRevisionsDoc] = useState<ScopedDocument | null>(null);
  const [shareDoc, setShareDoc] = useState<ScopedDocument | null>(null);

  const updateQuery = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === 'all') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (departmentId !== 'all') qs.set('departmentId', departmentId);
      if (search) qs.set('search', search);
      if (format !== 'all') qs.set('format', format);
      qs.set('sortBy', sortBy);
      qs.set('page', String(page));
      qs.set('pageSize', viewMode === 'list' ? '15' : '12');

      const [deptRes, docRes, groupRes] = await Promise.all([
        apiGet<{ items: DepartmentItem[] }>('/api/department/documents/tree'),
        apiGet<PaginatedResult<ScopedDocument>>(`/api/department/documents?${qs.toString()}`),
        apiGet<{ items: DocumentGroupItem[] }>('/api/document-groups'),
      ]);
      setDepts(deptRes.items);
      setData(docRes);
      setGroups(groupRes.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载部门文档库失败');
    } finally {
      setLoading(false);
    }
  }, [departmentId, search, format, sortBy, page, viewMode, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeDeptName =
    departmentId === 'all'
      ? '全部部门文档'
      : depts.find((d) => d.id === departmentId)?.name ?? '部门文档';

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`确认删除文档「${doc.name}」及其全部历史版本？`)) return;
    try {
      await apiDelete(`/api/documents/${doc.id}`);
      toast.success('文档已删除');
      void loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section className="h-full min-h-0 paper-card grid grid-cols-1 md:grid-cols-[264px_minmax(0,1fr)] overflow-hidden">
      <aside className="hidden md:flex flex-col min-h-0 border-r border-[#ece9e1]">
        <DepartmentTree
          departments={depts}
          selectedId={departmentId}
          onSelect={(id) => updateQuery({ departmentId: id === 'all' ? null : id })}
          countMode="documents"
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
                placeholder="搜索文档或上传人"
                className="input-paper w-[180px] !pr-8"
              />
              <button
                type="submit"
                aria-label="搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9a948a] hover:text-[#1c1917] cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            <select
              value={format}
              onChange={(e) => updateQuery({ format: e.target.value })}
              className="input-paper !text-[12.5px]"
            >
              <option value="all">全部格式</option>
              <option value="md">Markdown</option>
              <option value="txt">TXT</option>
              <option value="docx">DOCX</option>
              <option value="doc">DOC</option>
              <option value="xlsx">XLSX</option>
              <option value="xls">XLS</option>
              <option value="pptx">PPTX</option>
              <option value="ppt">PPT</option>
              <option value="office">Office 文档</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => updateQuery({ sortBy: e.target.value === 'updatedAt' ? null : e.target.value })}
              className="input-paper !text-[12.5px]"
            >
              <option value="updatedAt">最近更新</option>
              <option value="pv">阅读最多</option>
            </select>

            <div className="inline-flex items-center p-0.5 rounded-[9px] bg-[#efede8] border border-[#e5e2da]">
              <button
                type="button"
                onClick={() => updateQuery({ view: null }, false)}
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
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 @container">
          {loading ? (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">正在加载部门文档...</div>
          ) : data.items.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center text-center gap-2.5 text-[#9a948a]">
              <FileText className="w-9 h-9 opacity-60" />
              <div className="text-[14px] font-medium text-[#57534e]">暂无部门文档</div>
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[780px]:grid-cols-3 @[1020px]:grid-cols-4 gap-[14px]">
              {data.items.map((doc) => (
                <DocumentCard
                  key={doc.id}
                  document={doc}
                  returnTo={returnTo}
                  canManage={doc.canManage}
                  showDepartment={true}
                  onEditMeta={(d) => setMetaEditingDoc(d as ScopedDocument)}
                  onUpdateFile={(d) => setUpdatingDoc(d as ScopedDocument)}
                  onOpenRevisions={(d) => setRevisionsDoc(d as ScopedDocument)}
                  onOpenShare={(d) => setShareDoc(d as ScopedDocument)}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          ) : (
            <DocumentTable
              documents={data.items}
              returnTo={returnTo}
              canManageFn={(d) => (d as ScopedDocument).canManage}
              showOwner={true}
              onEditMeta={(d) => setMetaEditingDoc(d as ScopedDocument)}
              onUpdateFile={(d) => setUpdatingDoc(d as ScopedDocument)}
              onOpenRevisions={(d) => setRevisionsDoc(d as ScopedDocument)}
              onOpenShare={(d) => setShareDoc(d as ScopedDocument)}
              onDelete={handleDelete}
            />
          )}
        </div>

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

      <DocumentUploadModal
        open={updatingDoc !== null}
        mode="update"
        document={updatingDoc}
        groups={groups}
        onClose={() => setUpdatingDoc(null)}
        onSuccess={() => void loadData()}
      />

      <EditDocumentModal
        open={metaEditingDoc !== null}
        document={metaEditingDoc}
        groups={groups}
        onClose={() => setMetaEditingDoc(null)}
        onSuccess={() => void loadData()}
      />

      <DocumentRevisionsModal
        open={revisionsDoc !== null}
        document={revisionsDoc}
        canManage={revisionsDoc?.canManage ?? false}
        returnTo={returnTo}
        onClose={() => setRevisionsDoc(null)}
        onRestored={() => void loadData()}
      />

      <DocumentShareModal
        open={shareDoc !== null}
        document={shareDoc}
        onClose={() => setShareDoc(null)}
        onUpdated={() => void loadData()}
      />
    </section>
  );
}
