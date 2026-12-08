import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  BookOpen,
  Download,
  GitCompareArrows,
  RotateCcw,
} from 'lucide-react';
import {
  REVISION_ACTION_LABELS,
  formatBytes,
  formatDateTime,
  type DiffLine,
  type DocumentItem,
  type DocumentRevisionItem,
} from '@pm-doc-hub/shared';
import { apiGet, apiPost, withBasePath } from '../lib/api';
import { DocumentFormatBadge } from './DocumentFormatBadge';
import { Modal } from './Modal';
import { useToast } from './Toast';

interface DocumentRevisionsModalProps {
  open: boolean;
  document: DocumentItem | null;
  canManage: boolean;
  returnTo: string;
  onClose: () => void;
  onRestored: () => void;
}

interface DiffPayload {
  fromRevisionNumber: number | null;
  toRevisionNumber: number;
  hasTextDiff: boolean;
  diff: {
    added: number;
    removed: number;
    lines: DiffLine[];
  };
}

export function DocumentRevisionsModal({
  open,
  document: doc,
  canManage,
  returnTo,
  onClose,
  onRestored,
}: DocumentRevisionsModalProps) {
  const toast = useToast();
  const [revisions, setRevisions] = useState<DocumentRevisionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [diffLoadingId, setDiffLoadingId] = useState<string | null>(null);
  const [activeDiff, setActiveDiff] = useState<{
    revId: string;
    payload: DiffPayload;
  } | null>(null);

  useEffect(() => {
    if (!open || !doc) return;
    setLoading(true);
    setActiveDiff(null);
    apiGet<{ items: DocumentRevisionItem[] }>(`/api/documents/${doc.id}/revisions`)
      .then((res) => setRevisions(res.items))
      .catch((err) => toast.error(err instanceof Error ? err.message : '加载历史版本失败'))
      .finally(() => setLoading(false));
  }, [open, doc, toast]);

  if (!doc) return null;

  const handleRestore = async (rev: DocumentRevisionItem) => {
    if (!window.confirm(`确认将文档恢复至历史版本 R${rev.revisionNumber}（${rev.version || rev.fileName}）？系统会自动保留当前版本记录。`)) {
      return;
    }
    setRestoringId(rev.id);
    try {
      await apiPost(`/api/documents/${doc.id}/revisions/${rev.id}/restore`, {});
      toast.success(`已恢复至 R${rev.revisionNumber}`);
      onRestored();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复版本失败');
    } finally {
      setRestoringId(null);
    }
  };

  const handleToggleDiff = async (rev: DocumentRevisionItem) => {
    if (activeDiff?.revId === rev.id) {
      setActiveDiff(null);
      return;
    }
    setDiffLoadingId(rev.id);
    try {
      const payload = await apiGet<DiffPayload>(
        `/api/documents/${doc.id}/revisions/${rev.id}/diff`,
      );
      setActiveDiff({ revId: rev.id, payload });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载文本对比失败');
    } finally {
      setDiffLoadingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`历史版本 · ${doc.name}`}
      size="lg"
    >
      <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
        {loading ? (
          <div className="py-12 text-center text-[13px] text-[#9a948a]">正在加载版本记录...</div>
        ) : revisions.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[#9a948a]">暂无历史版本</div>
        ) : (
          revisions.map((rev, idx) => {
            const isCurrent = idx === 0;
            const supportsTextDiff = rev.format === 'md' || rev.format === 'txt';
            const previewUrl = `/documents/${doc.id}?revisionId=${encodeURIComponent(rev.id)}&from=${encodeURIComponent(returnTo)}`;
            const downloadUrl = withBasePath(
              `/api/documents/${doc.id}/file?revisionId=${encodeURIComponent(rev.id)}&download=1`,
            );

            return (
              <div
                key={rev.id}
                className="rounded-[12px] border border-[#e5e2da] bg-[#fcfbf9] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#1c1917] text-white text-[11.5px] font-semibold tabular-nums">
                      R{rev.revisionNumber}
                    </span>
                    <DocumentFormatBadge format={rev.format} />
                    {rev.version && (
                      <span className="text-[12.5px] font-semibold text-[#1c1917]">{rev.version}</span>
                    )}
                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[#efede8] text-[#57534e] text-[11px]">
                      {REVISION_ACTION_LABELS[rev.action] || rev.action}
                    </span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[#e6f4f1] text-[#0f766e] text-[11px] font-medium">
                        当前生效
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Link
                      to={previewUrl}
                      onClick={onClose}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px]"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>预览</span>
                    </Link>
                    <a
                      href={downloadUrl}
                      className="btn-paper !h-[28px] !px-2.5 !text-[12px]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>下载</span>
                    </a>
                    {supportsTextDiff && rev.revisionNumber > 1 && (
                      <button
                        type="button"
                        disabled={diffLoadingId === rev.id}
                        onClick={() => handleToggleDiff(rev)}
                        className="btn-paper !h-[28px] !px-2.5 !text-[12px]"
                      >
                        <GitCompareArrows className="w-3.5 h-3.5" />
                        <span>{activeDiff?.revId === rev.id ? '收起对比' : '文本对比'}</span>
                      </button>
                    )}
                    {canManage && !isCurrent && (
                      <button
                        type="button"
                        disabled={restoringId === rev.id}
                        onClick={() => handleRestore(rev)}
                        className="btn-paper !h-[28px] !px-2.5 !text-[12px] hover:!text-[#0f766e]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{restoringId === rev.id ? '恢复中...' : '恢复此版'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#78716c]">
                  <span>文件：{rev.fileName}</span>
                  <span>大小：{formatBytes(rev.sizeBytes)}</span>
                  <span>操作人：{rev.operatorName}</span>
                  <span>时间：{formatDateTime(rev.createdAt)}</span>
                </div>

                {rev.note && (
                  <div className="text-[12.5px] text-[#57534e] bg-white rounded-[8px] border border-[#ece9e1] px-2.5 py-1.5">
                    {rev.note}
                  </div>
                )}

                {activeDiff?.revId === rev.id && (
                  <div className="rounded-[10px] border border-[#e5e2da] bg-white overflow-hidden">
                    <div className="px-3 py-1.5 bg-[#f5f4f0] border-b border-[#ece9e1] flex items-center justify-between text-[11.5px] text-[#57534e]">
                      <span>
                        对比 R{activeDiff.payload.fromRevisionNumber ?? 0} → R
                        {activeDiff.payload.toRevisionNumber}
                      </span>
                      <span className="tabular-nums">
                        <span className="text-[#15803d] font-medium">
                          +{activeDiff.payload.diff.added}
                        </span>{' '}
                        /{' '}
                        <span className="text-[#c4320a] font-medium">
                          -{activeDiff.payload.diff.removed}
                        </span>
                      </span>
                    </div>
                    <div className="max-h-[260px] overflow-auto font-mono text-[12px] leading-[1.6]">
                      {activeDiff.payload.diff.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`px-3 whitespace-pre-wrap break-all ${
                            line.type === 'add'
                              ? 'bg-[#dcfce7]/65 text-[#14532d]'
                              : line.type === 'remove'
                                ? 'bg-[#fee2e2]/65 text-[#7f1d1d]'
                                : 'text-[#57534e]'
                          }`}
                        >
                          <span className="inline-block w-4 select-none opacity-70">
                            {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                          </span>
                          {line.content}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
