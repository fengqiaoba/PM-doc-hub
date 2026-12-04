import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  History,
  X,
} from 'lucide-react';
import {
  formatDateTimeSeconds,
  type LineDiffSummary,
  type ProjectItem,
  type ProjectRevisionItem,
  type RevisionAction,
} from '@pm-doc-hub/shared';
import { apiGet, apiPost, withBasePath } from '../lib/api';
import { OverflowTooltip } from './OverflowTooltip';
import { useToast } from './Toast';

interface DiffResponse {
  from: ProjectRevisionItem;
  to: ProjectRevisionItem;
  metadataChanges: Array<{ field: string; label: string; before: string; after: string }>;
  prdDiff: LineDiffSummary;
  changelogDiff: LineDiffSummary;
}

interface RevisionsModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectItem | null;
  canManage: boolean;
  onRestored: (item: ProjectItem) => void;
}

function actionVerb(action: RevisionAction): string {
  if (action === 'create') return '创建于';
  if (action === 'restore') return '恢复于';
  return '更新于';
}

function revisionLabel(rev: ProjectRevisionItem, latestId: string | undefined): string {
  return rev.id === latestId
    ? `当前修订 (v.${rev.revisionNumber})`
    : `修订 v.${rev.revisionNumber}`;
}

export function RevisionsModal({
  open,
  onClose,
  project,
  canManage,
  onRestored,
}: RevisionsModalProps) {
  const toast = useToast();
  const [revisions, setRevisions] = useState<ProjectRevisionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const [selectedId, setSelectedId] = useState('');
  const [compareMode, setCompareMode] = useState(false);
  const [compareId, setCompareId] = useState('');
  const [refId, setRefId] = useState('');

  const [diffData, setDiffData] = useState<DiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [expandedDiffDoc, setExpandedDiffDoc] = useState<'prd' | 'changelog' | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !project) return;
    setCompareMode(false);
    setExpandedDiffDoc(null);
    setDiffData(null);
    setLoading(true);
    apiGet<{ items: ProjectRevisionItem[] }>(`/api/projects/${project.id}/revisions`)
      .then((res) => {
        setRevisions(res.items);
        if (res.items.length > 0) {
          setSelectedId(res.items[0]!.id);
          setCompareId(res.items[0]!.id);
          setRefId(res.items[1]?.id ?? res.items[0]!.id);
        } else {
          setSelectedId('');
          setCompareId('');
          setRefId('');
        }
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : '获取历史版本失败'))
      .finally(() => setLoading(false));
  }, [open, project, toast]);

  useEffect(() => {
    if (!compareMode || !project || !refId || !compareId) return;
    setDiffLoading(true);
    apiGet<DiffResponse>(
      `/api/projects/${project.id}/revisions/diff?from=${encodeURIComponent(refId)}&to=${encodeURIComponent(compareId)}`,
    )
      .then(setDiffData)
      .catch((err) => toast.error(err instanceof Error ? err.message : '加载差异对比失败'))
      .finally(() => setDiffLoading(false));
  }, [compareMode, project, refId, compareId, toast]);

  const latestId = revisions[0]?.id;
  const selectedRev = useMemo(
    () => revisions.find((r) => r.id === selectedId) ?? revisions[0] ?? null,
    [revisions, selectedId],
  );
  const compareRev = useMemo(
    () => revisions.find((r) => r.id === compareId) ?? revisions[0] ?? null,
    [revisions, compareId],
  );
  const refRev = useMemo(
    () => revisions.find((r) => r.id === refId) ?? revisions[1] ?? revisions[0] ?? null,
    [revisions, refId],
  );

  if (!open || !project) return null;

  const restoreTarget = compareMode ? refRev : selectedRev;
  const canRestoreTarget =
    canManage && Boolean(restoreTarget) && restoreTarget!.id !== latestId && !restoring;

  const handleRestore = async () => {
    if (!restoreTarget || !canRestoreTarget) return;
    if (
      !window.confirm(
        `确定将当前线上版本恢复至 修订 v.${restoreTarget.revisionNumber} 吗？\n恢复后将生成一条新的历史版本记录（v.${project.currentRevisionNumber + 1}），不会覆盖已有历史。`,
      )
    ) {
      return;
    }
    setRestoring(true);
    try {
      const res = await apiPost<{ item: ProjectItem }>(
        `/api/projects/${project.id}/revisions/${restoreTarget.id}/restore`,
        {},
      );
      toast.success(
        `已恢复至 修订 v.${restoreTarget.revisionNumber}（生成新版本 v.${res.item.currentRevisionNumber}）`,
      );
      onRestored(res.item);
      const revList = await apiGet<{ items: ProjectRevisionItem[] }>(
        `/api/projects/${project.id}/revisions`,
      );
      setRevisions(revList.items);
      if (revList.items.length > 0) {
        setSelectedId(revList.items[0]!.id);
        setCompareId(revList.items[0]!.id);
        setRefId(revList.items[1]?.id ?? revList.items[0]!.id);
      }
      setCompareMode(false);
      setExpandedDiffDoc(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复失败');
    } finally {
      setRestoring(false);
    }
  };

  const prdTextChanged = Boolean(
    diffData && (diffData.prdDiff.added > 0 || diffData.prdDiff.removed > 0),
  );
  const changelogTextChanged = Boolean(
    diffData && (diffData.changelogDiff.added > 0 || diffData.changelogDiff.removed > 0),
  );

  const protoNameDiff = Boolean(
    compareRev && refRev && compareRev.prototypeFileName !== refRev.prototypeFileName,
  );
  const protoVerDiff = Boolean(
    compareRev &&
      refRev &&
      (compareRev.prototypeVersion || `v.${compareRev.revisionNumber}`) !==
        (refRev.prototypeVersion || `v.${refRev.revisionNumber}`),
  );

  const prdNameDiff = Boolean(
    compareRev &&
      refRev &&
      (compareRev.hasPrd !== refRev.hasPrd || compareRev.prdFileName !== refRev.prdFileName),
  );
  const prdVerDiff = Boolean(
    compareRev &&
      refRev &&
      (compareRev.hasPrd !== refRev.hasPrd || compareRev.prdVersion !== refRev.prdVersion),
  );

  const changelogNameDiff = Boolean(
    compareRev &&
      refRev &&
      (compareRev.hasChangelog !== refRev.hasChangelog ||
        compareRev.changelogFileName !== refRev.changelogFileName),
  );
  const changelogVerDiff = Boolean(
    compareRev &&
      refRev &&
      (compareRev.hasChangelog !== refRev.hasChangelog ||
        compareRev.changelogVersion !== refRev.changelogVersion),
  );

  const activeLineDiff =
    expandedDiffDoc === 'prd'
      ? diffData?.prdDiff ?? null
      : expandedDiffDoc === 'changelog'
        ? diffData?.changelogDiff ?? null
        : null;

  const addedChipClass =
    'inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#99f6e4]/75 border border-[#0f766e]/55 border-b-[2px] border-b-[#0f766e] text-[#064e3b] font-semibold';
  const removedChipClass =
    'inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#fecaca]/85 border border-dashed border-[#dc2626] text-[#991b1b] font-semibold line-through';
  const neutralVerClass =
    'inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#f5f4f0] border border-[#e5e2da] text-[12px] font-medium text-[#44403c] tabular-nums shrink-0';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1c1917]/38 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[960px] min-h-[540px] max-h-[86vh] rounded-[16px] border border-[#e5e2da] bg-white shadow-[0_24px_60px_-20px_rgba(28,25,23,0.28)] flex flex-col overflow-hidden">
        {/* Top Bar: Matches Image 2 (single) & Image 3 (compare with legend pills + toggle) */}
        <div className="h-[56px] px-5 border-b border-[#ece9e1] bg-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="w-[18px] h-[18px] text-[#0f766e] shrink-0" />
            <h3 className="text-[15.5px] font-semibold text-[#1c1917] shrink-0">历史版本</h3>
            <span className="h-4 w-px bg-[#e5e2da] shrink-0" />
            <OverflowTooltip as="span" className="text-[13.5px] text-[#78716c] truncate">
              {project.name}
            </OverflowTooltip>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {compareMode && (
              <div className="hidden sm:flex items-center gap-1.5 mr-1">
                <span className="inline-flex items-center h-[24px] px-2.5 rounded-[6px] bg-[#0f766e] text-white text-[12px] font-semibold">
                  新增
                </span>
                <span className="inline-flex items-center h-[24px] px-2.5 rounded-[6px] bg-[#b91c1c] text-white text-[12px] font-semibold">
                  删除
                </span>
              </div>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={compareMode}
              disabled={revisions.length < 2}
              title={revisions.length < 2 ? '至少需要 2 个历史版本才可开启对比' : '切换版本对比模式'}
              onClick={() => {
                setCompareMode((v) => !v);
                setExpandedDiffDoc(null);
              }}
              className="inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed select-none"
            >
              <span
                className={`relative inline-flex items-center w-[40px] h-[22px] rounded-full transition-colors duration-150 ${
                  compareMode ? 'bg-[#0f766e]' : 'bg-[#d6d3cb]'
                }`}
              >
                <span
                  className={`inline-block w-[18px] h-[18px] rounded-full bg-white shadow-xs transform transition-transform duration-150 ${
                    compareMode ? 'translate-x-[20px]' : 'translate-x-[2px]'
                  }`}
                />
              </span>
              <span className="text-[13px] font-medium text-[#292524]">版本对比</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭弹窗"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[#78716c] hover:bg-[#efede8] hover:text-[#1c1917] transition-colors cursor-pointer"
            >
              <X className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#9a948a]">
            正在加载历史版本...
          </div>
        ) : revisions.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-[#9a948a]">
            暂无历史修订记录
          </div>
        ) : !compareMode && selectedRev ? (
          /* Single Revision View (Image 2) */
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Left Revision List */}
            <aside className="w-[196px] shrink-0 border-r border-[#ece9e1] bg-[#fcfbf9]/65 p-3 overflow-y-auto space-y-1">
              {revisions.map((rev) => {
                const isSelected = rev.id === selectedRev.id;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => setSelectedId(rev.id)}
                    title={
                      rev.restoredFromRevisionNumber
                        ? `由 v.${rev.restoredFromRevisionNumber} 恢复 · ${formatDateTimeSeconds(rev.createdAt)}`
                        : `${rev.operatorName} ${actionVerb(rev.action)} ${formatDateTimeSeconds(rev.createdAt)}`
                    }
                    className={`w-full text-left px-3.5 py-2.5 rounded-[10px] text-[13.5px] transition-colors cursor-pointer truncate ${
                      isSelected
                        ? 'bg-[#dfece9] text-[#0f766e] font-semibold'
                        : 'text-[#44403c] hover:bg-[#efede8]'
                    }`}
                  >
                    {revisionLabel(rev, latestId)}
                  </button>
                );
              })}
            </aside>

            {/* Right Detail Panel */}
            <div className="flex-1 min-w-0 p-6 overflow-y-auto bg-white">
              <div className="flex items-center justify-between gap-3 flex-wrap text-[12.5px] text-[#78716c]">
                <span className="tabular-nums">
                  {selectedRev.operatorName} {actionVerb(selectedRev.action)}{' '}
                  {formatDateTimeSeconds(selectedRev.createdAt)}
                </span>
                {selectedRev.note && (
                  <OverflowTooltip as="span" className="text-[12px] text-[#9a948a] truncate max-w-[320px]">
                    备注：{selectedRev.note}
                  </OverflowTooltip>
                )}
              </div>

              <div className="mt-4 rounded-[12px] border border-[#e5e2da] bg-white divide-y divide-[#ece9e1]">
                {/* Row 1: Prototype */}
                <div className="min-h-[68px] px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <span className="w-[76px] shrink-0 text-[13px] text-[#78716c]">原型</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <OverflowTooltip
                        as="span"
                        className="text-[13.5px] font-semibold text-[#1c1917] truncate"
                      >
                        {selectedRev.prototypeFileName}
                      </OverflowTooltip>
                      <span className={neutralVerClass}>
                        {selectedRev.prototypeVersion || `v.${selectedRev.revisionNumber}`}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedRev.hasPrototypeSnapshot && (
                      <>
                        <a
                          href={withBasePath(`/r/${selectedRev.id}/`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>新窗口预览</span>
                        </a>
                        <a
                          href={withBasePath(
                            `/api/projects/${project.id}/revisions/${selectedRev.id}/download?type=prototype`,
                          )}
                          className="h-[30px] px-3 rounded-[8px] border border-[#e5e2da] bg-white text-[#292524] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#f5f4f0] transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>下载</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {/* Row 2: PRD */}
                <div className="min-h-[68px] px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <span className="w-[76px] shrink-0 text-[13px] text-[#78716c]">需求说明书</span>
                    {selectedRev.hasPrd ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <OverflowTooltip
                          as="span"
                          className="text-[13.5px] font-semibold text-[#1c1917] truncate"
                        >
                          {selectedRev.prdFileName}
                        </OverflowTooltip>
                        {selectedRev.prdVersion && (
                          <span className={neutralVerClass}>{selectedRev.prdVersion}</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[13px] text-[#9a948a]">未收录</span>
                    )}
                  </div>
                  {selectedRev.hasPrd && (
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={withBasePath(
                          `/projects/${project.id}/documents/prd?revisionId=${encodeURIComponent(selectedRev.id)}`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>预览</span>
                      </a>
                      <a
                        href={withBasePath(
                          `/api/projects/${project.id}/revisions/${selectedRev.id}/download?type=prd`,
                        )}
                        className="h-[30px] px-3 rounded-[8px] border border-[#e5e2da] bg-white text-[#292524] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#f5f4f0] transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>下载</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* Row 3: Changelog */}
                <div className="min-h-[68px] px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <span className="w-[76px] shrink-0 text-[13px] text-[#78716c]">迭代记录</span>
                    {selectedRev.hasChangelog ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <OverflowTooltip
                          as="span"
                          className="text-[13.5px] font-semibold text-[#1c1917] truncate"
                        >
                          {selectedRev.changelogFileName}
                        </OverflowTooltip>
                        {selectedRev.changelogVersion && (
                          <span className={neutralVerClass}>{selectedRev.changelogVersion}</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[13px] text-[#9a948a]">未收录</span>
                    )}
                  </div>
                  {selectedRev.hasChangelog && (
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={withBasePath(
                          `/projects/${project.id}/documents/changelog?revisionId=${encodeURIComponent(selectedRev.id)}`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>预览</span>
                      </a>
                      <a
                        href={withBasePath(
                          `/api/projects/${project.id}/revisions/${selectedRev.id}/download?type=changelog`,
                        )}
                        className="h-[30px] px-3 rounded-[8px] border border-[#e5e2da] bg-white text-[#292524] text-[12.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#f5f4f0] transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>下载</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : compareRev && refRev ? (
          /* Side-by-Side Comparison View (Image 3 + Optional Expandable Markdown Line Diff) */
          <div className="flex-1 min-h-0 overflow-y-auto bg-white flex flex-col">
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#ece9e1] flex-1">
              {/* Left Column: 对比版本 */}
              <div className="p-5 space-y-3.5 min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="text-[13px] font-medium text-[#57534e] shrink-0">对比版本</span>
                  <select
                    value={compareRev.id}
                    onChange={(e) => setCompareId(e.target.value)}
                    className="h-[36px] min-w-[200px] px-3 rounded-[10px] border border-[#e5e2da] bg-[#fcfbf9] text-[13.5px] font-medium text-[#1c1917] outline-none focus:border-[#0f766e]"
                  >
                    {revisions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {revisionLabel(r, latestId)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[12.5px] text-[#78716c] tabular-nums">
                  {compareRev.operatorName} {actionVerb(compareRev.action)}{' '}
                  {formatDateTimeSeconds(compareRev.createdAt)}
                </div>

                {/* Prototype Card (Left) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="text-[12px] text-[#78716c]">原型</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <OverflowTooltip
                        as="span"
                        className={`text-[13px] max-w-full truncate ${
                          protoNameDiff ? addedChipClass : 'font-semibold text-[#1c1917]'
                        }`}
                      >
                        {compareRev.prototypeFileName}
                      </OverflowTooltip>
                      <span
                        className={`text-[12px] tabular-nums shrink-0 ${
                          protoVerDiff ? addedChipClass : neutralVerClass
                        }`}
                      >
                        {compareRev.prototypeVersion || `v.${compareRev.revisionNumber}`}
                      </span>
                    </div>
                  </div>
                  {compareRev.hasPrototypeSnapshot && (
                    <a
                      href={withBasePath(`/r/${compareRev.id}/`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      新窗口预览
                    </a>
                  )}
                </div>

                {/* PRD Card (Left) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] text-[#78716c]">需求说明书</span>
                      {prdTextChanged && diffData && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDiffDoc((cur) => (cur === 'prd' ? null : 'prd'))
                          }
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] bg-[#e6f4f1] text-[#0f766e] text-[11px] font-medium hover:bg-[#0f766e] hover:text-white transition-colors cursor-pointer"
                        >
                          <span>
                            +{diffData.prdDiff.added} / -{diffData.prdDiff.removed} 文本差异
                          </span>
                          {expandedDiffDoc === 'prd' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    {compareRev.hasPrd ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <OverflowTooltip
                          as="span"
                          className={`text-[13px] max-w-full truncate ${
                            prdNameDiff || prdTextChanged
                              ? addedChipClass
                              : 'font-semibold text-[#1c1917]'
                          }`}
                        >
                          {compareRev.prdFileName}
                        </OverflowTooltip>
                        {compareRev.prdVersion && (
                          <span
                            className={`text-[12px] tabular-nums shrink-0 ${
                              prdVerDiff ? addedChipClass : neutralVerClass
                            }`}
                          >
                            {compareRev.prdVersion}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#9a948a]">未收录</div>
                    )}
                  </div>
                  {compareRev.hasPrd && (
                    <a
                      href={withBasePath(
                        `/projects/${project.id}/documents/prd?revisionId=${encodeURIComponent(compareRev.id)}`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      预览
                    </a>
                  )}
                </div>

                {/* Changelog Card (Left) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] text-[#78716c]">迭代记录</span>
                      {changelogTextChanged && diffData && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDiffDoc((cur) => (cur === 'changelog' ? null : 'changelog'))
                          }
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] bg-[#e6f4f1] text-[#0f766e] text-[11px] font-medium hover:bg-[#0f766e] hover:text-white transition-colors cursor-pointer"
                        >
                          <span>
                            +{diffData.changelogDiff.added} / -{diffData.changelogDiff.removed}{' '}
                            文本差异
                          </span>
                          {expandedDiffDoc === 'changelog' ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    {compareRev.hasChangelog ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <OverflowTooltip
                          as="span"
                          className={`text-[13px] max-w-full truncate ${
                            changelogNameDiff || changelogTextChanged
                              ? addedChipClass
                              : 'font-semibold text-[#1c1917]'
                          }`}
                        >
                          {compareRev.changelogFileName}
                        </OverflowTooltip>
                        {compareRev.changelogVersion && (
                          <span
                            className={`text-[12px] tabular-nums shrink-0 ${
                              changelogVerDiff ? addedChipClass : neutralVerClass
                            }`}
                          >
                            {compareRev.changelogVersion}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#9a948a]">未收录</div>
                    )}
                  </div>
                  {compareRev.hasChangelog && (
                    <a
                      href={withBasePath(
                        `/projects/${project.id}/documents/changelog?revisionId=${encodeURIComponent(compareRev.id)}`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      预览
                    </a>
                  )}
                </div>
              </div>

              {/* Right Column: 参照版本 */}
              <div className="p-5 space-y-3.5 min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="text-[13px] font-medium text-[#57534e] shrink-0">参照版本</span>
                  <select
                    value={refRev.id}
                    onChange={(e) => setRefId(e.target.value)}
                    className="h-[36px] min-w-[200px] px-3 rounded-[10px] border border-[#e5e2da] bg-[#fcfbf9] text-[13.5px] font-medium text-[#1c1917] outline-none focus:border-[#0f766e]"
                  >
                    {revisions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {revisionLabel(r, latestId)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[12.5px] text-[#78716c] tabular-nums">
                  {refRev.operatorName} {actionVerb(refRev.action)}{' '}
                  {formatDateTimeSeconds(refRev.createdAt)}
                </div>

                {/* Prototype Card (Right) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="text-[12px] text-[#78716c]">原型</div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <OverflowTooltip
                        as="span"
                        className={`text-[13px] max-w-full truncate ${
                          protoNameDiff ? removedChipClass : 'font-semibold text-[#1c1917]'
                        }`}
                      >
                        {refRev.prototypeFileName}
                      </OverflowTooltip>
                      <span
                        className={`text-[12px] tabular-nums shrink-0 ${
                          protoVerDiff ? removedChipClass : neutralVerClass
                        }`}
                      >
                        {refRev.prototypeVersion || `v.${refRev.revisionNumber}`}
                      </span>
                    </div>
                  </div>
                  {refRev.hasPrototypeSnapshot && (
                    <a
                      href={withBasePath(`/r/${refRev.id}/`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      新窗口预览
                    </a>
                  )}
                </div>

                {/* PRD Card (Right) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="text-[12px] text-[#78716c]">需求说明书</div>
                    {refRev.hasPrd ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <OverflowTooltip
                          as="span"
                          className={`text-[13px] max-w-full truncate ${
                            prdNameDiff || prdTextChanged
                              ? removedChipClass
                              : 'font-semibold text-[#1c1917]'
                          }`}
                        >
                          {refRev.prdFileName}
                        </OverflowTooltip>
                        {refRev.prdVersion && (
                          <span
                            className={`text-[12px] tabular-nums shrink-0 ${
                              prdVerDiff ? removedChipClass : neutralVerClass
                            }`}
                          >
                            {refRev.prdVersion}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#9a948a]">未收录</div>
                    )}
                  </div>
                  {refRev.hasPrd && (
                    <a
                      href={withBasePath(
                        `/projects/${project.id}/documents/prd?revisionId=${encodeURIComponent(refRev.id)}`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      预览
                    </a>
                  )}
                </div>

                {/* Changelog Card (Right) */}
                <div className="rounded-[12px] border border-[#e5e2da] bg-white p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-2">
                    <div className="text-[12px] text-[#78716c]">迭代记录</div>
                    {refRev.hasChangelog ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <OverflowTooltip
                          as="span"
                          className={`text-[13px] max-w-full truncate ${
                            changelogNameDiff || changelogTextChanged
                              ? removedChipClass
                              : 'font-semibold text-[#1c1917]'
                          }`}
                        >
                          {refRev.changelogFileName}
                        </OverflowTooltip>
                        {refRev.changelogVersion && (
                          <span
                            className={`text-[12px] tabular-nums shrink-0 ${
                              changelogVerDiff ? removedChipClass : neutralVerClass
                            }`}
                          >
                            {refRev.changelogVersion}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#9a948a]">未收录</div>
                    )}
                  </div>
                  {refRev.hasChangelog && (
                    <a
                      href={withBasePath(
                        `/projects/${project.id}/documents/changelog?revisionId=${encodeURIComponent(refRev.id)}`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-[30px] px-3 rounded-[8px] border border-[#0f766e]/35 bg-white text-[#0f766e] text-[12.5px] font-medium inline-flex items-center hover:bg-[rgba(15,118,110,0.08)] transition-colors whitespace-nowrap shrink-0"
                    >
                      预览
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Optional Expandable Markdown Line-by-Line Diff Drawer */}
            {expandedDiffDoc && (
              <div className="px-5 pb-5 border-t border-[#ece9e1] pt-4 bg-[#fcfbf9]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12.5px] font-semibold text-[#1c1917]">
                    {expandedDiffDoc === 'prd' ? '需求说明书' : '迭代记录'} · 行级文本差异
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedDiffDoc(null)}
                    className="text-[12px] text-[#78716c] hover:text-[#1c1917] cursor-pointer"
                  >
                    收起
                  </button>
                </div>
                {diffLoading || !activeLineDiff ? (
                  <div className="py-6 text-center text-[12.5px] text-[#9a948a]">正在计算文本差异...</div>
                ) : (
                  <div className="border border-[#e5e2da] rounded-[10px] overflow-hidden font-mono text-[12px] bg-white">
                    <div className="grid grid-cols-2 bg-[#faf9f6] border-b border-[#e5e2da] text-[11.5px] font-sans font-semibold text-[#57534e]">
                      <div className="px-3 py-1.5 border-r border-[#e5e2da]">
                        对比版本（v.{compareRev.revisionNumber}）
                      </div>
                      <div className="px-3 py-1.5">参照版本（v.{refRev.revisionNumber}）</div>
                    </div>
                    <div className="max-h-[260px] overflow-y-auto divide-y divide-[#ece9e1]">
                      {activeLineDiff.sideBySide.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-2 leading-5">
                          {/* Left shows compareRev (to / added) */}
                          <div
                            className={`flex border-r border-[#e5e2da] ${
                              row.rightType === 'add'
                                ? 'bg-[#99f6e4]/35 text-[#064e3b]'
                                : row.rightType === 'empty'
                                  ? 'bg-[#fcfbf9]'
                                  : 'bg-white text-[#292524]'
                            }`}
                          >
                            <span className="w-9 shrink-0 text-right pr-2 py-0.5 text-[11px] text-[#9a948a] select-none border-r border-[#ece9e1]">
                              {row.rightLineNumber ?? ''}
                            </span>
                            <span className="px-2 py-0.5 whitespace-pre-wrap break-all flex-1">
                              {row.rightType === 'add'
                                ? `+ ${row.rightContent}`
                                : (row.rightContent ?? '')}
                            </span>
                          </div>
                          {/* Right shows refRev (from / removed) */}
                          <div
                            className={`flex ${
                              row.leftType === 'remove'
                                ? 'bg-[#fecaca]/45 text-[#991b1b] line-through'
                                : row.leftType === 'empty'
                                  ? 'bg-[#fcfbf9]'
                                  : 'bg-white text-[#292524]'
                            }`}
                          >
                            <span className="w-9 shrink-0 text-right pr-2 py-0.5 text-[11px] text-[#9a948a] select-none border-r border-[#ece9e1]">
                              {row.leftLineNumber ?? ''}
                            </span>
                            <span className="px-2 py-0.5 whitespace-pre-wrap break-all flex-1">
                              {row.leftType === 'remove'
                                ? `- ${row.leftContent}`
                                : (row.leftContent ?? '')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}

        {/* Bottom Bar: Matches Image 2 & Image 3 */}
        <div className="h-[62px] px-5 border-t border-[#ece9e1] bg-[#faf9f6] flex items-center justify-between gap-4 shrink-0">
          <span className="text-[12.5px] text-[#9a948a]">恢复后将生成一条新的历史版本记录</span>

          <button
            type="button"
            disabled={!canRestoreTarget}
            onClick={handleRestore}
            className={`h-[36px] px-4 rounded-[9px] text-[13px] font-medium transition-colors ${
              canRestoreTarget
                ? 'bg-[#0f766e] text-white hover:bg-[#115e59] shadow-xs cursor-pointer'
                : 'border border-[#e5e2da] bg-white text-[#c7c2b8] cursor-not-allowed'
            }`}
          >
            {restoring
              ? '恢复中...'
              : canRestoreTarget && restoreTarget
                ? `恢复至 修订 v.${restoreTarget.revisionNumber}`
                : '恢复版本'}
          </button>
        </div>
      </div>
    </div>
  );
}
