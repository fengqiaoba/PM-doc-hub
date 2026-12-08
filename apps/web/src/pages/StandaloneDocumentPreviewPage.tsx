import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  Download,
  History,
  RefreshCw,
  Share2,
} from 'lucide-react';
import {
  formatBytes,
  formatDateTime,
  type DocumentDetailResponse,
  type DocumentGroupItem,
} from '@pm-doc-hub/shared';
import { apiGet, withBasePath } from '../lib/api';
import { useTopnavHeader } from '../lib/topnav-context';
import { DocumentFormatBadge } from '../components/DocumentFormatBadge';
import { DocumentRevisionsModal } from '../components/DocumentRevisionsModal';
import { DocumentShareModal } from '../components/DocumentShareModal';
import { DocumentUploadModal } from '../components/DocumentUploadModal';
import { OfficeDocumentPreview } from '../components/OfficeDocumentPreview';
import { useToast } from '../components/Toast';

export function StandaloneDocumentPreviewPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { setDocHeader } = useTopnavHeader();
  const toast = useToast();

  const revisionId = searchParams.get('revisionId') || '';
  const fromParam = searchParams.get('from') || '/documents';

  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [groups, setGroups] = useState<DocumentGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [updateOpen, setUpdateOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const trackedKeyRef = useRef<string>('');

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const key = `${id}:${revisionId}`;
      const shouldTrack = trackedKeyRef.current !== key;
      const qs = new URLSearchParams();
      if (revisionId) qs.set('revisionId', revisionId);
      if (shouldTrack) qs.set('track', '1');
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';

      const res = await apiGet<DocumentDetailResponse>(`/api/documents/${id}${queryStr}`);
      trackedKeyRef.current = key;
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载文档失败');
    } finally {
      setLoading(false);
    }
  }, [id, revisionId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    apiGet<{ items: DocumentGroupItem[] }>('/api/document-groups')
      .then((res) => setGroups(res.items))
      .catch(() => undefined);
  }, []);

  // Configure top header bar
  useEffect(() => {
    if (!detail) {
      setDocHeader({
        backHref: fromParam,
        backLabel: '返回文档列表',
        title: '文档预览',
      });
      return () => setDocHeader(null);
    }

    const doc = detail.document;
    const isHistoryView =
      Boolean(detail.activeRevisionId) &&
      detail.activeRevisionNumber !== doc.currentRevisionNumber;

    setDocHeader({
      backHref: fromParam,
      backLabel: '返回',
      title: doc.name,
      meta: `${detail.activeVersion || `R${detail.activeRevisionNumber}`} · ${formatBytes(detail.activeSizeBytes)} · 更新于 ${formatDateTime(detail.activeUpdatedAt)}`,
      rightSlot: (
        <div className="flex items-center gap-1.5">
          <DocumentFormatBadge format={detail.activeFormat} />

          {detail.revisions.length > 1 && (
            <select
              value={detail.activeRevisionId || ''}
              onChange={(e) => {
                const next = new URLSearchParams(searchParams);
                if (e.target.value) next.set('revisionId', e.target.value);
                else next.delete('revisionId');
                setSearchParams(next, { replace: true });
              }}
              aria-label="切换文档版本"
              className="input-paper !h-[30px] !text-[12px] !py-0 max-w-[140px]"
            >
              <option value="">
                当前版 R{doc.currentRevisionNumber} ({doc.version})
              </option>
              {detail.revisions
                .filter((r) => r.revisionNumber !== doc.currentRevisionNumber)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    R{r.revisionNumber} {r.version ? `(${r.version})` : ''}
                  </option>
                ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setRevisionsOpen(true)}
            className="btn-paper !h-[30px] !px-2.5 !text-[12px]"
            title="历史版本"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">历史</span>
          </button>

          {detail.canManage && !isHistoryView && (
            <>
              <button
                type="button"
                onClick={() => setUpdateOpen(true)}
                className="btn-paper !h-[30px] !px-2.5 !text-[12px]"
                title="上传新版本"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">更新</span>
              </button>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className={`btn-paper !h-[30px] !px-2.5 !text-[12px] ${
                  doc.shareEnabled ? '!border-[#0f766e]/40 !text-[#0f766e] !bg-[#f0fdfa]' : ''
                }`}
                title="外链分享"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">分享</span>
              </button>
            </>
          )}

          <a
            href={withBasePath(detail.downloadUrl)}
            className="btn-primary !h-[30px] !px-3 !text-[12px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载</span>
          </a>
        </div>
      ),
    });

    return () => setDocHeader(null);
  }, [detail, fromParam, searchParams, setDocHeader, setSearchParams]);

  return (
    <section className="h-full min-h-0 paper-card flex flex-col overflow-hidden bg-white">
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-[13.5px] text-[#9a948a]">
          正在加载文档预览...
        </div>
      ) : error || !detail ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertTriangle className="w-9 h-9 text-[#b45309]" />
          <div className="text-[14px] font-semibold text-[#1c1917]">{error || '文档不存在'}</div>
        </div>
      ) : (
        <>
          {detail.activeRevisionId &&
            detail.activeRevisionNumber !== detail.document.currentRevisionNumber && (
              <div className="shrink-0 px-5 py-2 bg-[#fef3c7]/75 border-b border-[#fde68a] flex items-center justify-between text-[12.5px] text-[#92400e]">
                <span>
                  当前正在预览历史快照 <strong>R{detail.activeRevisionNumber}</strong>（
                  {detail.activeFileName}），非最新生效版本。
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = new URLSearchParams(searchParams);
                    next.delete('revisionId');
                    setSearchParams(next, { replace: true });
                  }}
                  className="font-semibold text-[#0f766e] hover:underline cursor-pointer"
                >
                  切回最新版本
                </button>
              </div>
            )}

          <div className="flex-1 min-h-0">
            <OfficeDocumentPreview
              format={detail.activeFormat}
              fileName={detail.activeFileName}
              textContent={detail.textContent}
              rawFileUrl={withBasePath(detail.rawFileUrl)}
              pdfPreviewUrl={detail.pdfPreviewUrl ? withBasePath(detail.pdfPreviewUrl) : null}
              downloadUrl={withBasePath(detail.downloadUrl)}
            />
          </div>

          <DocumentUploadModal
            open={updateOpen}
            mode="update"
            document={detail.document}
            groups={groups}
            onClose={() => setUpdateOpen(false)}
            onSuccess={() => {
              trackedKeyRef.current = '';
              void loadDetail();
            }}
          />

          <DocumentRevisionsModal
            open={revisionsOpen}
            document={detail.document}
            canManage={detail.canManage}
            returnTo={fromParam}
            onClose={() => setRevisionsOpen(false)}
            onRestored={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('revisionId');
              setSearchParams(next, { replace: true });
              trackedKeyRef.current = '';
              void loadDetail();
              toast.success('已切换至恢复后的最新版本');
            }}
          />

          <DocumentShareModal
            open={shareOpen}
            document={detail.document}
            onClose={() => setShareOpen(false)}
            onUpdated={() => void loadDetail()}
          />
        </>
      )}
    </section>
  );
}
