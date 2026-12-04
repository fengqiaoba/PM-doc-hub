import React, { useEffect, useMemo, useState } from 'react';
import MarkdownIt from 'markdown-it';
import { Maximize2, X } from 'lucide-react';

export interface TocHeading {
  id: string;
  level: number;
  text: string;
}

interface MarkdownSegment {
  type: 'html' | 'mermaid';
  content: string;
  index: number;
}

let mermaidInitialized = false;

async function renderMermaidSvg(id: string, code: string): Promise<string> {
  const mermaidModule = await import('mermaid');
  const mermaid = mermaidModule.default;
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      suppressErrorRendering: true,
      fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
    });
    mermaidInitialized = true;
  }
  const { svg } = await mermaid.render(id, code);
  return svg;
}

function MermaidDiagramBlock({ code, index }: { code: string; index: number }) {
  const [svgSrc, setSvgSrc] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let active = true;
    const renderId = `pm-mermaid-${index}-${Math.random().toString(36).slice(2, 8)}`;
    renderMermaidSvg(renderId, code)
      .then((svg) => {
        if (!active) return;
        const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        setSvgSrc(dataUri);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '流程图无法渲染，请查看下方源码。');
      });
    return () => {
      active = false;
    };
  }, [code, index]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  return (
    <div className="my-4 space-y-2">
      {svgSrc && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              setLightboxOpen(true);
            }}
            className="btn-paper !h-[26px] !px-2.5 !text-[12px] !rounded-[7px]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>查看大图</span>
          </button>
        </div>
      )}

      {error ? (
        <div className="p-3 rounded-[8px] text-[12.5px] text-[#c4320a] bg-[#fee2e2]/60">{error}</div>
      ) : svgSrc ? (
        <div className="overflow-x-auto py-1">
          <img
            src={svgSrc}
            alt="Mermaid 流程图"
            title="点击查看大图"
            onClick={() => {
              setZoomed(false);
              setLightboxOpen(true);
            }}
            className="block max-w-full h-auto mx-auto cursor-zoom-in rounded-[8px]"
          />
        </div>
      ) : (
        <div className="py-6 text-center text-[12.5px] text-[#9a948a]">正在渲染流程图...</div>
      )}

      <details className="text-[12.5px] text-[#57534e]">
        <summary className="w-fit cursor-pointer select-none hover:text-[#0f766e]">
          查看 Mermaid 源码
        </summary>
        <pre className="!mt-2">{code}</pre>
      </details>

      {lightboxOpen && svgSrc && (
        <div
          className="fixed inset-0 z-[100] bg-[#1c1917]/88 backdrop-blur-xs flex items-center justify-center p-6 overflow-auto"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            title="关闭 (Esc)"
            aria-label="关闭大图"
            className="fixed top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={svgSrc}
            alt="Mermaid 流程图大图"
            title={zoomed ? '点击适应屏幕' : '点击放大至原始尺寸'}
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((v) => !v);
            }}
            className={`bg-white rounded-[12px] p-5 shadow-2xl transition-all ${
              zoomed
                ? 'max-w-none cursor-zoom-out'
                : 'max-w-[92vw] max-h-[88dvh] object-contain cursor-zoom-in'
            }`}
          />
        </div>
      )}
    </div>
  );
}

interface MarkdownViewerProps {
  content: string;
  onHeadingsExtracted?: (headings: TocHeading[]) => void;
}

export function MarkdownViewer({ content, onHeadingsExtracted }: MarkdownViewerProps) {
  const { segments, headings } = useMemo(() => {
    const md = new MarkdownIt({
      html: false,
      linkify: true,
      typographer: true,
      breaks: true,
    });

    const extractedHeadings: TocHeading[] = [];
    const seenIds = new Map<string, number>();

    const makeHeadingId = (text: string) => {
      const base =
        text
          .trim()
          .toLowerCase()
          .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'section';
      const count = seenIds.get(base) ?? 0;
      seenIds.set(base, count + 1);
      return count === 0 ? base : `${base}-${count}`;
    };

    const tokens = md.parse(content || '', {});
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]!;
      if (token.type === 'heading_open') {
        const level = Number(token.tag.slice(1));
        const inline = tokens[i + 1];
        const text = inline?.content?.trim() || '';
        if (level >= 2 && level <= 3 && text) {
          const id = makeHeadingId(text);
          token.attrSet('id', id);
          extractedHeadings.push({ id, level, text });
        }
      }
    }

    const segs: MarkdownSegment[] = [];
    let htmlTokenBuffer: typeof tokens = [];
    let mermaidCounter = 0;

    const flushHtml = () => {
      if (htmlTokenBuffer.length === 0) return;
      const html = md.renderer.render(htmlTokenBuffer, md.options, {});
      segs.push({ type: 'html', content: html, index: segs.length });
      htmlTokenBuffer = [];
    };

    for (const token of tokens) {
      if (token.type === 'fence' && token.info.trim().toLowerCase() === 'mermaid') {
        flushHtml();
        segs.push({ type: 'mermaid', content: token.content.trim(), index: mermaidCounter++ });
      } else {
        htmlTokenBuffer.push(token);
      }
    }
    flushHtml();

    return { segments: segs, headings: extractedHeadings };
  }, [content]);

  useEffect(() => {
    onHeadingsExtracted?.(headings);
  }, [headings, onHeadingsExtracted]);

  if (!content.trim()) {
    return (
      <div className="py-16 text-center text-[13.5px] text-[#9a948a]">
        当前版本暂无该文档内容
      </div>
    );
  }

  return (
    <div className="pm-markdown">
      {segments.map((seg, idx) =>
        seg.type === 'mermaid' ? (
          <MermaidDiagramBlock key={`m-${idx}`} code={seg.content} index={seg.index} />
        ) : (
          <div key={`h-${idx}`} dangerouslySetInnerHTML={{ __html: seg.content }} />
        ),
      )}
    </div>
  );
}
