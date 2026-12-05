import React, { useMemo } from 'react';
import {
  tokenizeMarkdownSourceLines,
  type SourceInlineToken,
  type SourceLineKind,
  type TocHeading,
} from '../lib/markdown-utils';

interface MarkdownSourceViewerProps {
  content: string;
  headings?: TocHeading[];
}

function getLineTextClass(kind: SourceLineKind): string {
  switch (kind) {
    case 'heading':
      return 'text-[#0f766e] font-semibold';
    case 'fence':
      return 'text-[#0f766e]/80 font-medium';
    case 'code':
      return 'text-[#44403c]';
    case 'blockquote':
      return 'text-[#6b655c]';
    case 'hr':
      return 'text-[#a8a29e]';
    default:
      return 'text-[#292524]';
  }
}

function renderInlineToken(token: SourceInlineToken, idx: number) {
  switch (token.kind) {
    case 'marker':
      return (
        <span key={idx} className="text-[#0f766e]/80 font-medium">
          {token.text}
        </span>
      );
    case 'code':
      return (
        <span key={idx} className="text-[#134e4a] bg-[#efede8]/90 rounded-[4px]">
          {token.text}
        </span>
      );
    case 'link':
      return (
        <span key={idx} className="text-[#0f766e] underline decoration-[#0f766e]/35 underline-offset-2">
          {token.text}
        </span>
      );
    case 'strong':
      return (
        <span key={idx} className="font-semibold text-[#1c1917]">
          {token.text}
        </span>
      );
    default:
      return <React.Fragment key={idx}>{token.text}</React.Fragment>;
  }
}

export function MarkdownSourceViewer({ content, headings = [] }: MarkdownSourceViewerProps) {
  const lines = useMemo(() => tokenizeMarkdownSourceLines(content), [content]);

  const headingIdByLine = useMemo(() => {
    const map = new Map<number, string>();
    for (const h of headings) {
      if (!map.has(h.line)) {
        map.set(h.line, h.id);
      }
    }
    return map;
  }, [headings]);

  if (!content.trim()) {
    return (
      <div className="py-16 text-center text-[13.5px] text-[#9a948a]">
        当前版本暂无该文档内容
      </div>
    );
  }

  const gutterWidthClass =
    lines.length >= 1000 ? 'grid-cols-[3.5rem_minmax(0,1fr)]' : 'grid-cols-[2.75rem_minmax(0,1fr)]';

  return (
    <div
      role="region"
      aria-label="Markdown 源码（只读）"
      aria-readonly="true"
      className="rounded-[10px] border border-[#ece9e1] bg-[#fcfbf9]/65 py-2.5 select-text"
    >
      {lines.map((line) => {
        const headingId = headingIdByLine.get(line.lineIndex);
        const isCodeLine = line.kind === 'code' || line.kind === 'fence';
        return (
          <div
            key={line.lineNumber}
            id={headingId}
            className={`grid ${gutterWidthClass} items-baseline px-1 hover:bg-[#efede8]/55 transition-colors scroll-mt-[72px] ${
              isCodeLine ? 'bg-[#f5f3ee]/65' : ''
            }`}
          >
            <span
              aria-hidden="true"
              className="select-none text-right pr-3.5 text-[12px] leading-[1.75] text-[#b0a99d] tabular-nums border-r border-[#ece9e1]"
            >
              {line.lineNumber}
            </span>
            <div
              className={`pl-4 pr-3 font-mono text-[13.5px] leading-[1.75] whitespace-pre-wrap break-words min-w-0 ${getLineTextClass(
                line.kind,
              )}`}
            >
              {line.tokens.length > 0 ? (
                line.tokens.map((token, idx) => renderInlineToken(token, idx))
              ) : (
                <br />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
