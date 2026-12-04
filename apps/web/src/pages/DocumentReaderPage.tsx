import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import type { DocumentKind, ProjectDocumentResponse } from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { useTopnavHeader } from '../lib/topnav-context';
import { MarkdownViewer, type TocHeading } from '../components/MarkdownViewer';
import { OverflowTooltipRegion } from '../components/OverflowTooltip';
import { useToast } from '../components/Toast';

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

export function DocumentReaderPage() {
  const { id, kind } = useParams<{ id: string; kind: string }>();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { setDocHeader } = useTopnavHeader();

  const docKind: DocumentKind = kind === 'changelog' ? 'changelog' : 'prd';
  const revisionId = searchParams.get('revisionId') || '';
  const returnTo = searchParams.get('from') || `/projects/${id}/documents`;

  const [doc, setDoc] = useState<ProjectDocumentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadDocument = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const qs = revisionId ? `?revisionId=${encodeURIComponent(revisionId)}` : '';
      const res = await apiGet<ProjectDocumentResponse>(
        `/api/projects/${id}/documents/${docKind}${qs}`,
      );
      setDoc(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载文档失败');
    } finally {
      setLoading(false);
    }
  }, [id, docKind, revisionId, toast]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  const hasToc = headings.length > 0;
  const isChangelog = docKind === 'changelog';

  // Inject sticky topbar header aligned 1:1 with the reading card below
  useEffect(() => {
    const title = isChangelog ? '迭代记录' : '需求说明书';
    const meta = doc
      ? [
          doc.projectName,
          doc.version ? `(${doc.version})` : '',
          revisionId ? `修订 v.${doc.revisionNumber}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : undefined;

    setDocHeader({
      backHref: returnTo,
      backLabel: '返回',
      title,
      meta,
      hasToc,
    });
    return () => setDocHeader(null);
  }, [doc, isChangelog, revisionId, returnTo, hasToc, setDocHeader]);

  // Scroll spy for left sticky TOC card
  useEffect(() => {
    if (headings.length === 0) {
      setActiveHeadingId('');
      return;
    }
    setActiveHeadingId(headings[0]!.id);
    const container = scrollRef.current;
    if (!container) return;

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

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [headings]);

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
            <MarkdownViewer content={doc.content} onHeadingsExtracted={setHeadings} />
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
