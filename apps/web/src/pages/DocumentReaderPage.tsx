import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type { DocumentKind, ProjectDocumentResponse } from '@pm-doc-hub/shared';
import { apiGet } from '../lib/api';
import { MarkdownViewer, type TocHeading } from '../components/MarkdownViewer';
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
        if (el.getBoundingClientRect().top - containerTop <= 88) {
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

  const hasToc = headings.length > 0;
  const isChangelog = docKind === 'changelog';
  const title = isChangelog ? '迭代记录' : '需求说明书';
  const meta = doc
    ? [
        doc.projectName,
        doc.version ? `(${doc.version})` : '',
        revisionId ? `修订 v.${doc.revisionNumber}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div ref={scrollRef} className="h-full min-h-0 overflow-y-auto px-4 pb-10">
      <div
        className={
          hasToc
            ? 'w-full max-w-[1260px] mx-auto grid grid-cols-1 lg:grid-cols-[204px_minmax(0,1040px)] gap-x-4 gap-y-2.5 items-start'
            : 'w-full max-w-[1040px] mx-auto space-y-2.5'
        }
      >
        {hasToc && <div className="hidden lg:block" aria-hidden="true" />}

        {/* 3-Column Header Flush-Aligned with Top-Left & Top-Right Corners of the White Reading Card */}
        <header className="w-full min-w-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 min-h-[34px]">
          <div className="flex items-center justify-start min-w-0">
            <Link
              to={returnTo}
              className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full bg-white border border-[#e5e2da] shadow-[0_1px_3px_rgba(28,25,23,0.05)] text-[13px] font-medium text-[#1c1917] hover:text-[#0f766e] hover:border-[#0f766e]/35 hover:bg-[rgba(15,118,110,0.09)] transition-colors shrink-0"
            >
              <ArrowLeft className="w-[15px] h-[15px]" />
              <span>返回</span>
            </Link>
          </div>
          <h1 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[#1c1917] text-center whitespace-nowrap">
            {title}
          </h1>
          <div className="flex items-center justify-end min-w-0">
            {meta && (
              <span
                className="text-[13px] text-[#57534e] text-right truncate max-w-full"
                title={meta}
              >
                {meta}
              </span>
            )}
          </div>
        </header>

        {hasToc && (
          <aside
            className="hidden lg:flex flex-col sticky top-2 w-[204px] max-h-[calc(100dvh-100px)] rounded-[14px] border border-[#e5e2da] bg-[#fcfbf9] p-[12px_10px] shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)] overflow-hidden"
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
                  <button
                    key={h.id}
                    type="button"
                    title={h.text}
                    onClick={() => scrollToHeading(h.id)}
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
                    <span className="truncate">{parsed.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        )}

        <article className="w-full max-w-[1040px] min-w-0 rounded-[16px] border border-[#e5e2da] bg-white p-[clamp(18px,4vw,32px)] shadow-[0_2px_10px_-6px_rgba(28,25,23,0.06)]">
          {loading ? (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">正在加载文档内容...</div>
          ) : doc ? (
            <MarkdownViewer content={doc.content} onHeadingsExtracted={setHeadings} />
          ) : (
            <div className="py-20 text-center text-[13.5px] text-[#9a948a]">未找到文档内容</div>
          )}
        </article>
      </div>
    </div>
  );
}
