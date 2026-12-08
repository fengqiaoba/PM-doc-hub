import React from 'react';
import { DOCUMENT_FORMAT_LABELS, type DocumentFileFormat } from '@pm-doc-hub/shared';

interface FormatTheme {
  short: string;
  label: string;
  badgeClass: string;
  accentText: string;
  accentBg: string;
}

const FORMAT_THEMES: Record<DocumentFileFormat, FormatTheme> = {
  md: {
    short: 'MD',
    label: DOCUMENT_FORMAT_LABELS.md,
    badgeClass: 'border-[#0f766e]/25 bg-[#e6f4f1] text-[#0f766e]',
    accentText: 'text-[#0f766e]',
    accentBg: 'bg-[#0f766e]',
  },
  txt: {
    short: 'TXT',
    label: DOCUMENT_FORMAT_LABELS.txt,
    badgeClass: 'border-[#78716c]/25 bg-[#f2f0eb] text-[#57534e]',
    accentText: 'text-[#57534e]',
    accentBg: 'bg-[#78716c]',
  },
  doc: {
    short: 'DOC',
    label: DOCUMENT_FORMAT_LABELS.doc,
    badgeClass: 'border-[#2563eb]/25 bg-[#eff6ff] text-[#1d4ed8]',
    accentText: 'text-[#1d4ed8]',
    accentBg: 'bg-[#2563eb]',
  },
  docx: {
    short: 'DOCX',
    label: DOCUMENT_FORMAT_LABELS.docx,
    badgeClass: 'border-[#2563eb]/25 bg-[#eff6ff] text-[#1d4ed8]',
    accentText: 'text-[#1d4ed8]',
    accentBg: 'bg-[#2563eb]',
  },
  xls: {
    short: 'XLS',
    label: DOCUMENT_FORMAT_LABELS.xls,
    badgeClass: 'border-[#15803d]/25 bg-[#f0fdf4] text-[#15803d]',
    accentText: 'text-[#15803d]',
    accentBg: 'bg-[#16a34a]',
  },
  xlsx: {
    short: 'XLSX',
    label: DOCUMENT_FORMAT_LABELS.xlsx,
    badgeClass: 'border-[#15803d]/25 bg-[#f0fdf4] text-[#15803d]',
    accentText: 'text-[#15803d]',
    accentBg: 'bg-[#16a34a]',
  },
  ppt: {
    short: 'PPT',
    label: DOCUMENT_FORMAT_LABELS.ppt,
    badgeClass: 'border-[#c2410c]/25 bg-[#fff7ed] text-[#c2410c]',
    accentText: 'text-[#c2410c]',
    accentBg: 'bg-[#ea580c]',
  },
  pptx: {
    short: 'PPTX',
    label: DOCUMENT_FORMAT_LABELS.pptx,
    badgeClass: 'border-[#c2410c]/25 bg-[#fff7ed] text-[#c2410c]',
    accentText: 'text-[#c2410c]',
    accentBg: 'bg-[#ea580c]',
  },
};

export function getDocumentFormatTheme(format: DocumentFileFormat): FormatTheme {
  return FORMAT_THEMES[format] || FORMAT_THEMES.txt;
}

export function DocumentFormatBadge({
  format,
  className = '',
}: {
  format: DocumentFileFormat;
  className?: string;
}) {
  const theme = getDocumentFormatTheme(format);
  return (
    <span
      title={theme.label}
      className={`inline-flex items-center justify-center h-[20px] px-1.5 rounded-[5px] border text-[10.5px] font-semibold tracking-[0.02em] font-mono leading-none whitespace-nowrap ${theme.badgeClass} ${className}`}
    >
      {theme.short}
    </span>
  );
}
