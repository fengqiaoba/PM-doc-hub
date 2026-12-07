import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { BookOpen, Check, ChevronDown, Copy, FileCode2 } from 'lucide-react';
import type { DocumentKind, ProjectDocumentResponse } from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  beginDocumentRequest,
  buildDocumentRequestKey,
  createInitialDocumentReaderState,
  rejectDocumentRequest,
  resolveDocumentRequest,
  selectActiveDocument,
  type DocumentReaderState,
  type DocumentRequestTarget,
} from '../lib/document-reader-state';
import { extractMarkdownHeadings } from '../lib/markdown-utils';
import { useTopnavHeader } from '../lib/topnav-context';
import { MarkdownViewer } from '../components/MarkdownViewer';
import { MarkdownSourceViewer } from '../components/MarkdownSourceViewer';
import { OverflowTooltipRegion } from '../components/OverflowTooltip';
import { useToast } from '../components/Toast';

type DocumentViewMode = 'preview' | 'source';

const VIEW_MODE_OPTIONS: Array<{
  mode: DocumentViewMode;
  label: string;
  description: string;
}> = [
  {
    mode: 'preview',
    label: 'Markdown 预览',
    description: '排版渲染视图 · 只读',
  },
  {
    mode: 'source',
    label: 'Markdown 源码',
    description: '纯文本源码 · 只读',
  },
];

function splitDateHeading(text: string): { date?: string; label: string } {
  const match = text.match(/^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\s*[-–—:：|·]?\s*(.*)$/);
  if (match && match[1]) {
    return {
      date: match[1],
      label: match[2]?.trim() || match[1],
    };
  }
  return { label: text };
}

interface DocumentViewActionsProps {
  content: string;
  disabled: boolean;
  viewMode: DocumentViewMode;
  onViewModeChange: (mode: DocumentViewMode) => void;
}

function DocumentViewActions({
  content,
  disabled,
  viewMode,
  onViewModeChange,
}: DocumentViewActionsProps) {
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const activeOption =
    VIEW_MODE_OPTIONS.find((opt) => opt.mode === viewMode) || VIEW_MODE_OPTIONS[0]!;

  useEffect(() => {
    setCopied(false);
    setMenuOpen(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [content]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const handleCopy = async () => {
    if (disabled || !content) return;
    const ok = await copyTextToClipboard(content);
    if (!ok) {
      toast.error('复制失败，请手动选中文本复制');
      return;
    }
    setCopied(true);
    toast.success('已复制 Markdown 内容');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  return (
    <div className="flex items-center gap-2 shrink-0" data-no-cooldown>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void handleCopy()}
        title="复制完整 Markdown 内容"
        className={`inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full border text-[13px] font-medium shadow-[0_1px_3px_rgba(28,25,23,0.05)] transition-colors shrink-0 ${
          disabled
            ? 'border-[#e5e2da] bg-[#faf9f6] text-[#9a948a] opacity-55 cursor-not-allowed'
            : copied
              ? 'border-[#0f766e]/35 bg-[rgba(15,118,110,0.09)] text-[#0f766e] cursor-pointer'
              : 'border-[#e5e2da] bg-white text-[#1c1917] hover:text-[#0f766e] hover:border-[#0f766e]/35 hover:bg-[rgba(15,118,110,0.09)] cursor-pointer'
        }`}
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[#0f766e]" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
        <span>{copied ? '已复制' : '复制'}</span>
      </button>

      <div className="relative" ref={menuRef}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          className={`inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full border text-[13px] font-medium shadow-[0_1px_3px_rgba(28,25,23,0.05)] transition-colors shrink-0 cursor-pointer ${
            menuOpen
              ? 'border-[#0f766e]/35 bg-[rgba(15,118,110,0.09)] text-[#0f766e]'
              : 'border-[#e5e2da] bg-white text-[#1c1917] hover:text-[#0f766e] hover:border-[#0f766e]/35 hover:bg-[rgba(15,118,110,0.09)]'
          }`}
        >
          {viewMode === 'preview' ? (
            <BookOpen className="w-3.5 h-3.5 text-[#0f766e]" />
          ) : (
            <FileCode2 className="w-3.5 h-3.5 text-[#0f766e]" />
          )}
          <span className="whitespace-nowrap">{activeOption.label}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#9a948a] transition-transform duration-150 ${
              menuOpen ? 'rotate-180 text-[#0f766e]' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div
            role="menu"
            aria-label="切换文档视图"
            className="absolute right-0 mt-1.5 w-[212px] bg-white border border-[#e5e2da] rounded-[12px] shadow-[0_18px_40px_-14px_rgba(28,25,23,0.16),0_2px_8px_rgba(28,25,23,0.05)] p-1.5 z-50"
          >
            {VIEW_MODE_OPTIONS.map((option) => {
              const selected = option.mode === viewMode;
              return (
                <button
                  key={option.mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    onViewModeChange(option.mode);
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-start gap-2 px-2.5 py-2 rounded-[8px] text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e]'
                      : 'text-[#292524] hover:bg-[#efede8]'
                  }`}
                >
                  <span className="w-4 h-4 mt-0.5 flex items-center justify-center shrink-0">
                    {selected && <Check className="w-3.5 h-3.5 text-[#0f766e]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium leading-tight">
                      {option.label}
                    </span>
                    <span
                      className={`block mt-0.5 text-[11.5px] leading-tight ${
                        selected ? 'text-[#0f766e]/80' : 'text-[#9a948a]'
                      }`}
                    >
                      {option.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function DocumentReaderPage() {
  const { id, kind } = useParams<{ id: string; kind: string }>();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { setDocHeader } = useTopnavHeader();

  const docKind: DocumentKind = kind === 'changelog' ? 'changelog' : 'prd';
  const revisionId = searchParams.get('revisionId') || '';
  const returnTo = searchParams.get('from') || `/projects/${id}/documents`;

  const requestTarget = useMemo<DocumentRequestTarget>(
    () => ({ projectId: id || '', kind: docKind, revisionId }),
    [id, docKind, revisionId],
  );
  const requestKey = buildDocumentRequestKey(requestTarget);

  const [readerState, setReaderState] = useState<DocumentReaderState>(() =>
    createInitialDocumentReaderState(),
  );
  const [viewMode, setViewMode] = useState<DocumentViewMode>('preview');
  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    if (!requestTarget.projectId) {
      setReaderState({
        requestId: ++requestSeqRef.current,
        requestKey,
        loading: false,
        doc: null,
        error: '缺少项目标识',
      });
      return;
    }

    const controller = new AbortController();
    const currentRequestId = ++requestSeqRef.current;

    setReaderState((prev) => ({
      ...beginDocumentRequest(prev, requestTarget),
      requestId: currentRequestId,
    }));

    const qs = requestTarget.revisionId
      ? `?revisionId=${encodeURIComponent(requestTarget.revisionId)}`
      : '';

    void apiGet<ProjectDocumentResponse>(
      `/api/projects/${requestTarget.projectId}/documents/${requestTarget.kind}${qs}`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted || requestSeqRef.current !== currentRequestId) return;
        setReaderState((prev) => resolveDocumentRequest(prev, currentRequestId, requestTarget, res));
      })
      .catch((err) => {
        if (controller.signal.aborted || requestSeqRef.current !== currentRequestId) return;
        const message = err instanceof Error ? err.message : '加载文档失败';
        setReaderState((prev) =>
          rejectDocumentRequest(prev, currentRequestId, requestTarget, message),
        );
        toast.error(message);
      });

    return () => {
      controller.abort();
    };
  }, [requestTarget, requestKey, toast]);

  const doc = selectActiveDocument(readerState, requestTarget);
  const loading = readerState.loading || readerState.requestKey !== requestKey;
  const loadError = readerState.requestKey === requestKey ? readerState.error : null;

  const headings = useMemo(
    () => (doc?.content ? extractMarkdownHeadings(doc.content) : []),
    [doc?.content],
  );

  const hasToc = headings.length > 0;
  const hasContent = Boolean(doc?.content?.trim());
  const isChangelog = docKind === 'changelog';

  // Inject sticky topbar header aligned 1:1 with the reading card below
  useEffect(() => {
    const title = isChangelog ? '迭代记录' : '需求说明书';

    setDocHeader({
      backHref: returnTo,
      backLabel: '返回',
      title,
      hasToc,
      rightSlot: (
        <DocumentViewActions
          content={doc?.content ?? ''}
          disabled={loading || !hasContent}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
        />
      ),
    });
    return () => setDocHeader(null);
  }, [doc?.content, loading, hasContent, isChangelog, returnTo, hasToc, viewMode, setDocHeader]);

  // Scroll spy for left sticky TOC card
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    if (headings.length === 0) {
      setActiveHeadingId('');
      return;
    }

    setActiveHeadingId(headings[0]!.id);

    const onScroll = () => {
      const containerTop = container.getBoundingClientRect().top;
      let current = headings[0]!.id;
      for (const h of headings) {
        const el = document.getElementById(h.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - containerTop <= 76) {
          current = h.id;
        } else {
          break;
        }
      }
      setActiveHeadingId(current);
    };

    onScroll();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [headings, viewMode]);

  const scrollToHeading = (headingId: string) => {
    const el = document.getElementById(headingId);
    if (!el) return;
    setActiveHeadingId(headingId);
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 overflow-y-auto px-3 pr-[56px] sm:pr-[152px] xl:pr-3 pb-10"
    >
      <div className="w-full grid grid-cols-1 xl:grid-cols-[196px_minmax(0,980px)_minmax(144px,196px)] xl:justify-center xl:gap-4 items-start">
        {/* Col 1: Sticky TOC card near left nav (empty spacer when no headings) */}
        <div className="hidden xl:block sticky top-0">
          {hasToc && (
            <aside
              className="flex flex-col w-[196px] max-h-[calc(100dvh-76px)] rounded-[14px] border border-[#e5e2da] bg-[#fcfbf9] p-[12px_10px] shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)] overflow-hidden"
              aria-label={isChangelog ? '迭代记录目录' : '文档目录'}
            >
              <div className="px-2 pb-2 mb-1 border-b border-[#ece9e1] text-[12px] font-semibold text-[#9a948a]">
                {isChangelog ? '变更目录' : '目录'}
              </div>
              <nav className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-0.5">
                {headings.map((h) => {
                  const active = activeHeadingId === h.id;
                  const parsed = isChangelog ? splitDateHeading(h.text) : { label: h.text };
                  return (
                    <OverflowTooltipRegion key={h.id} text={h.text}>
                      {({ measureRef, triggerHandlers }) => (
                        <button
                          type="button"
                          data-no-cooldown
                          onClick={() => scrollToHeading(h.id)}
                          {...triggerHandlers}
                          className={`w-full text-left flex flex-col gap-0.5 py-1.5 rounded-[8px] leading-[1.4] transition-colors cursor-pointer ${
                            h.level >= 3 ? 'pl-[18px] pr-2 text-[12px]' : 'px-2 text-[12.5px]'
                          } ${
                            active
                              ? 'bg-[rgba(15,118,110,0.09)] text-[#0f766e] font-semibold'
                              : h.level >= 3
                                ? 'text-[#9a948a] hover:bg-[#efede8] hover:text-[#1c1917]'
                                : 'text-[#57534e] hover:bg-[#efede8] hover:text-[#1c1917]'
                          }`}
                        >
                          {parsed.date && (
                            <span className="text-[11px] leading-tight font-medium text-[#9a948a] tabular-nums">
                              {parsed.date}
                            </span>
                          )}
                          <span ref={measureRef} className="w-full truncate">
                            {parsed.label}
                          </span>
                        </button>
                      )}
                    </OverflowTooltipRegion>
                  );
                })}
              </nav>
            </aside>
          )}
        </div>

        {/* Col 2: Main White Reading Card (identical width & X-position to ProjectDocumentsIndexPage) */}
        <article className="w-full max-w-[980px] mx-auto xl:max-w-none min-w-0 rounded-[16px] border border-[#e5e2da] bg-white p-[clamp(18px,4vw,32px)] shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)]">
          {loading ? (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">正在加载文档内容...</div>
          ) : doc ? (
            viewMode === 'preview' ? (
              <MarkdownViewer content={doc.content} />
            ) : (
              <MarkdownSourceViewer content={doc.content} headings={headings} />
            )
          ) : loadError ? (
            <div className="py-20 text-center text-[13.5px] text-[#c4320a]">{loadError}</div>
          ) : (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">未找到文档内容</div>
          )}
        </article>

        {/* Col 3: Right balance track */}
        <div className="hidden xl:block" aria-hidden="true" />
      </div>
    </div>
  );
}
