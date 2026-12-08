import React from 'react';
import { Clock, Eye, FileSpreadsheet, FileText, Presentation } from 'lucide-react';
import { formatDateTime, type DocumentItem } from '@pm-doc-hub/shared';
import { getDocumentFormatTheme } from './DocumentFormatBadge';

function renderMarkdownMiniLine(line: string, idx: number) {
  if (/^#{1,3}\s+/.test(line)) {
    const clean = line.replace(/^#{1,3}\s+/, '');
    const isH1 = line.startsWith('# ');
    return (
      <div
        key={idx}
        className={`truncate ${
          isH1
            ? 'text-[12px] font-bold text-[#1c1917] pb-0.5 border-b border-[#ece9e1]/80 mb-0.5'
            : 'text-[11px] font-semibold text-[#0f766e] mt-0.5'
        }`}
      >
        {clean}
      </div>
    );
  }
  if (/^[-*+]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
    return (
      <div key={idx} className="flex items-start gap-1.5 text-[10.5px] leading-[1.45] text-[#57534e]">
        <span className="text-[#0f766e] shrink-0">•</span>
        <span className="truncate">{line.replace(/^([-*+]|\d+\.)\s+/, '')}</span>
      </div>
    );
  }
  if (line.startsWith('>')) {
    return (
      <div
        key={idx}
        className="pl-2 border-l-2 border-[#0f766e]/40 text-[10.5px] leading-[1.45] text-[#78716c] truncate"
      >
        {line.replace(/^>\s*/, '')}
      </div>
    );
  }
  if (line.startsWith('|')) {
    return (
      <div
        key={idx}
        className="font-mono text-[10px] leading-[1.4] text-[#57534e] bg-[#f5f4f0] px-1.5 py-0.5 rounded-[4px] truncate"
      >
        {line}
      </div>
    );
  }
  return (
    <div key={idx} className="text-[10.5px] leading-[1.45] text-[#57534e] truncate">
      {line}
    </div>
  );
}

export function DocumentFirstScreenPreview({ document: doc }: { document: DocumentItem }) {
  const meta = doc.previewMeta;
  const theme = getDocumentFormatTheme(doc.format);
  const fallbackLines = doc.previewExcerpt
    ? doc.previewExcerpt
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const renderPaperContent = () => {
    // Spreadsheet mini-grid preview
    if (meta?.kind === 'table' && (meta.headers?.length || meta.rows?.length)) {
      const cols = Math.max(meta.headers?.length ?? 0, 1);
      return (
        <div className="h-full flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-[10px] text-[#15803d]">
            <span className="inline-flex items-center gap-1 font-semibold truncate">
              <FileSpreadsheet className="w-3 h-3 shrink-0" />
              <span className="truncate">{meta.sheetName || 'Sheet1'}</span>
            </span>
            {meta.sheetCount && meta.sheetCount > 1 && (
              <span className="shrink-0 text-[#78716c]">共 {meta.sheetCount} 表</span>
            )}
          </div>
          <div className="flex-1 overflow-hidden rounded-[6px] border border-[#e5e2da] bg-white">
            <table className="w-full border-collapse table-fixed text-[10px]">
              {meta.headers && meta.headers.length > 0 && (
                <thead>
                  <tr className="bg-[#f0fdf4] text-[#166534] border-b border-[#e5e2da]">
                    {meta.headers.slice(0, cols).map((h, i) => (
                      <th key={i} className="px-1.5 py-1 text-left font-semibold truncate border-r last:border-r-0 border-[#ece9e1]">
                        {h || '-'}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody className="divide-y divide-[#f0eee8] text-[#57534e]">
                {(meta.rows || []).slice(0, 4).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {Array.from({ length: cols }, (_, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-1.5 py-1 truncate border-r last:border-r-0 border-[#f0eee8]"
                      >
                        {row[cIdx] || ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    // Presentation slide mini-preview
    if (meta?.kind === 'slides' && (meta.firstSlideTitle || meta.firstSlideBullets?.length)) {
      return (
        <div className="h-full flex flex-col justify-between rounded-[7px] border border-[#fed7aa]/80 bg-gradient-to-br from-white to-[#fff7ed]/60 p-2.5">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#c2410c]">
                <Presentation className="w-3 h-3" />
                第 1 页
              </span>
              {meta.slideCount ? (
                <span className="text-[10px] text-[#9a948a] tabular-nums">
                  共 {meta.slideCount} 页
                </span>
              ) : null}
            </div>
            <div className="text-[12px] font-bold text-[#1c1917] leading-snug line-clamp-2">
              {meta.firstSlideTitle || doc.name}
            </div>
            {(meta.firstSlideBullets || []).slice(0, 3).map((b, i) => (
              <div key={i} className="flex items-start gap-1 text-[10.5px] text-[#57534e]">
                <span className="text-[#ea580c] shrink-0">▪</span>
                <span className="truncate">{b}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Plain text with line numbers
    if (meta?.kind === 'text' && meta.lines && meta.lines.length > 0) {
      return (
        <div className="space-y-0.5 font-mono text-[10.5px] leading-[1.45] text-[#44403c]">
          {meta.lines.slice(0, 7).map((line, i) => (
            <div key={i} className="flex items-baseline gap-2 min-w-0">
              <span className="w-3.5 text-right text-[9.5px] text-[#b0a99d] shrink-0 select-none">
                {i + 1}
              </span>
              <span className="truncate">{line || ' '}</span>
            </div>
          ))}
        </div>
      );
    }

    // Markdown or Word structured first-screen lines
    const lines = meta?.lines?.length ? meta.lines : fallbackLines;
    if (lines.length > 0) {
      return (
        <div className="space-y-0.5">
          {lines.slice(0, 7).map((line, idx) =>
            doc.format === 'md' ? (
              renderMarkdownMiniLine(line, idx)
            ) : (
              <div
                key={idx}
                className={`truncate ${
                  idx === 0
                    ? 'text-[11.5px] font-semibold text-[#1c1917] pb-0.5'
                    : 'text-[10.5px] leading-[1.48] text-[#57534e]'
                }`}
              >
                {line}
              </div>
            ),
          )}
        </div>
      );
    }

    // Empty / unextractable fallback
    return (
      <div className="h-full flex flex-col items-center justify-center gap-1.5 text-[#9a948a]">
        <FileText className={`w-7 h-7 opacity-60 ${theme.accentText}`} />
        <span className="text-[11.5px] truncate max-w-full px-2">{doc.fileName}</span>
      </div>
    );
  };

  return (
    <div className="relative w-full aspect-[16/10] rounded-t-[13px] overflow-hidden bg-[#f5f4f0] border-b border-[#ece9e1] p-2.5 select-none">
      {/* Subtle top format accent bar */}
      <div className={`absolute top-0 inset-x-0 h-[3px] opacity-75 ${theme.accentBg}`} />

      {/* Miniature paper sheet */}
      <div className="w-full h-full rounded-[8px] border border-[#e8e5dd] bg-white shadow-[0_2px_8px_-4px_rgba(28,25,23,0.1)] px-3 py-2.5 overflow-hidden relative">
        {renderPaperContent()}
        {/* Bottom soft paper fade so frosted pills stay legible */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-white via-white/80 to-transparent" />
      </div>

      {/* Bottom-Left Frosted Update Time Pill (aligned with ProjectCard) */}
      <span
        className="absolute left-2 bottom-2 z-10 inline-flex items-center gap-1 h-[22px] max-w-[calc(100%-74px)] px-2 rounded-full bg-[#1c1917]/72 backdrop-blur-xs text-white text-[11px] font-medium tabular-nums truncate"
        title={`更新时间：${formatDateTime(doc.updatedAt)}`}
      >
        <Clock className="w-[11px] h-[11px] shrink-0 opacity-90" />
        <span className="truncate">{formatDateTime(doc.updatedAt)}</span>
      </span>

      {/* Bottom-Right Frosted Visit Count Pill */}
      <span
        className="absolute right-2 bottom-2 z-10 inline-flex items-center gap-1 h-[22px] px-2 rounded-full bg-[#1c1917]/72 backdrop-blur-xs text-white text-[11px] font-medium tabular-nums"
        title={`累计阅读 ${doc.pv} 次`}
      >
        <Eye className="w-3 h-3 shrink-0 opacity-90" />
        <span>{doc.pv}</span>
      </span>
    </div>
  );
}
