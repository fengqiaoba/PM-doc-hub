import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Info,
  LoaderCircle,
  Presentation,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DocumentFileFormat } from '@pm-doc-hub/shared';
import { copyTextToClipboard } from '../lib/clipboard';
import { extractMarkdownHeadings } from '../lib/markdown-utils';
import { MarkdownSourceViewer } from './MarkdownSourceViewer';
import { MarkdownViewer } from './MarkdownViewer';
import { useToast } from './Toast';

interface OfficeDocumentPreviewProps {
  format: DocumentFileFormat;
  fileName: string;
  textContent: string;
  rawFileUrl: string;
  pdfPreviewUrl: string | null;
  downloadUrl: string;
}

/* ==================== 1. Markdown Viewer with TOC & Source Toggle ==================== */
function MarkdownDocViewer({ content }: { content: string }) {
  const toast = useToast();
  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const headings = useMemo(() => extractMarkdownHeadings(content), [content]);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(content);
    if (ok) {
      setCopied(true);
      toast.success('已复制 Markdown 全文');
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const scrollToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-5 py-2.5 border-b border-[#ece9e1] bg-[#fcfbf9] flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 rounded-[9px] bg-[#efede8] border border-[#e5e2da]">
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`inline-flex items-center gap-1.5 h-[28px] px-3 rounded-[7px] text-[12.5px] font-medium transition-colors cursor-pointer ${
              viewMode === 'preview'
                ? 'bg-white text-[#0f766e] shadow-2xs'
                : 'text-[#57534e] hover:text-[#1c1917]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>排版预览</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('source')}
            className={`inline-flex items-center gap-1.5 h-[28px] px-3 rounded-[7px] text-[12.5px] font-medium transition-colors cursor-pointer ${
              viewMode === 'source'
                ? 'bg-white text-[#0f766e] shadow-2xs'
                : 'text-[#57534e] hover:text-[#1c1917]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Markdown 源码</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={!content}
          className="btn-paper !h-[30px] !px-3 !text-[12.5px]"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#0f766e]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? '已复制' : '复制全文'}</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {headings.length > 0 && (
          <aside className="hidden lg:flex flex-col w-[248px] shrink-0 border-r border-[#ece9e1] bg-[#fcfbf9] min-h-0">
            <div className="px-4 py-2.5 text-[12px] font-semibold text-[#78716c] border-b border-[#ece9e1]">
              目录大纲（{headings.length}）
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
              {headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => scrollToHeading(h.id)}
                  style={{ paddingLeft: `${Math.max(0, h.level - 1) * 12 + 8}px` }}
                  className="w-full text-left py-1.5 pr-2 rounded-[7px] text-[12.5px] text-[#57534e] hover:bg-[#efede8] hover:text-[#0f766e] transition-colors truncate cursor-pointer"
                  title={h.text}
                >
                  {h.text}
                </button>
              ))}
            </div>
          </aside>
        )}

        <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto px-6 sm:px-10 py-6 bg-white">
          <div className="max-w-[860px] mx-auto">
            {viewMode === 'preview' ? (
              <MarkdownViewer content={content} />
            ) : (
              <MarkdownSourceViewer content={content} headings={headings} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== 2. Plain Text Viewer with Line Numbers & Search ==================== */
function PlainTextDocViewer({ content }: { content: string }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => (content ? content.replace(/\r\n/g, '\n').split('\n') : []), [content]);

  const matchCount = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return 0;
    let count = 0;
    for (const line of lines) {
      if (line.toLowerCase().includes(q)) count += 1;
    }
    return count;
  }, [lines, query]);

  const renderHighlighted = (line: string) => {
    const q = query.trim();
    if (!q) return line || '\u00A0';
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = line.split(new RegExp(`(${escaped})`, 'gi'));
    if (parts.length <= 1) return line || '\u00A0';
    return parts.map((p, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} className="bg-[#fef08a] text-[#1c1917] rounded-[3px] px-0.5">
          {p}
        </mark>
      ) : (
        <React.Fragment key={idx}>{p}</React.Fragment>
      ),
    );
  };

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-5 py-2.5 border-b border-[#ece9e1] bg-[#fcfbf9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9a948a] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="在文本中搜索..."
              className="input-paper !h-[30px] !pl-8 !text-[12.5px] w-[220px]"
            />
          </div>
          {query.trim() && (
            <span className="text-[12px] text-[#78716c] tabular-nums">
              命中 {matchCount} 行
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#9a948a] tabular-nums">共 {lines.length} 行</span>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextToClipboard(content);
              if (ok) {
                setCopied(true);
                toast.success('已复制全文');
                window.setTimeout(() => setCopied(false), 1800);
              }
            }}
            className="btn-paper !h-[30px] !px-3 !text-[12.5px]"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#0f766e]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? '已复制' : '复制全文'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-5 bg-white">
        {lines.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] text-[#9a948a]">文档内容为空</div>
        ) : (
          <div className="max-w-[960px] mx-auto rounded-[10px] border border-[#ece9e1] bg-[#fcfbf9] py-2 font-mono text-[13px] leading-[1.75]">
            {lines.map((line, i) => {
              const matched = query.trim() && line.toLowerCase().includes(query.trim().toLowerCase());
              return (
                <div
                  key={i}
                  className={`grid grid-cols-[3.5rem_minmax(0,1fr)] px-1 ${
                    matched ? 'bg-[#fef9c3]/50' : 'hover:bg-[#efede8]/45'
                  }`}
                >
                  <span className="select-none text-right pr-3 text-[11.5px] text-[#b0a99d] border-r border-[#ece9e1] tabular-nums">
                    {i + 1}
                  </span>
                  <div className="pl-3.5 pr-3 whitespace-pre-wrap break-words text-[#292524]">
                    {renderHighlighted(line)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ==================== 3. DOCX High-Fidelity Viewer (docx-preview) ==================== */
function DocxDocViewer({ rawFileUrl, downloadUrl }: { rawFileUrl: string; downloadUrl: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const resp = await fetch(rawFileUrl, { credentials: 'include' });
        if (!resp.ok) throw new Error(`文档加载失败 (${resp.status})`);
        const buffer = await resp.arrayBuffer();
        if (!active) return;

        const docxPreview = await import('docx-preview');
        if (!active || !containerRef.current) return;
        containerRef.current.innerHTML = '';
        await docxPreview.renderAsync(buffer, containerRef.current, undefined, {
          className: 'pm-docx-page',
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          useBase64URL: true,
        });
        if (active) setLoading(false);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Word 文档渲染失败，请下载原文件查看');
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [rawFileUrl]);

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-5 py-2 border-b border-[#ece9e1] bg-[#fcfbf9] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] text-[#57534e]">
          <FileText className="w-3.5 h-3.5 text-[#2563eb]" />
          <span>Word 在线排版预览</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(60, z - 15))}
            className="btn-paper !h-[28px] !px-2"
            title="缩小"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-[46px] text-center text-[12px] text-[#57534e] tabular-nums">
            {zoom}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(160, z + 15))}
            className="btn-paper !h-[28px] !px-2"
            title="放大"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto bg-[#efede8]/75 p-4 sm:p-6">
        {loading && (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#78716c]">
            <LoaderCircle className="w-6 h-6 animate-spin text-[#0f766e]" />
            <span className="text-[13px]">正在解析 Word 文档排版...</span>
          </div>
        )}
        {error && (
          <div className="max-w-[460px] mx-auto my-12 rounded-[12px] border border-[#e5e2da] bg-white p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-[#b45309] mx-auto" />
            <div className="text-[13.5px] font-medium text-[#1c1917]">{error}</div>
            <a href={downloadUrl} className="btn-primary inline-flex">
              <Download className="w-4 h-4" />
              <span>下载原文件查看</span>
            </a>
          </div>
        )}
        <div
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: 'top center',
          }}
          className={loading || error ? 'hidden' : 'mx-auto w-fit'}
        >
          <div ref={containerRef} className="pm-docx-host" />
        </div>
      </div>
    </div>
  );
}

/* ==================== 4. Spreadsheet Viewer (XLS / XLSX via SheetJS) ==================== */
interface ParsedSheet {
  name: string;
  rows: string[][];
  colCount: number;
}

function colIndexToLetter(idx: number): string {
  let n = idx;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function SpreadsheetDocViewer({
  rawFileUrl,
  downloadUrl,
}: {
  rawFileUrl: string;
  downloadUrl: string;
}) {
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const resp = await fetch(rawFileUrl, { credentials: 'include' });
        if (!resp.ok) throw new Error(`表格加载失败 (${resp.status})`);
        const buffer = await resp.arrayBuffer();
        const XLSX = await import('xlsx');
        if (!active) return;

        const workbook = XLSX.read(buffer, { type: 'array' });
        const parsed: ParsedSheet[] = workbook.SheetNames.map((sheetName) => {
          const ws = workbook.Sheets[sheetName];
          if (!ws) return { name: sheetName, rows: [], colCount: 0 };
          const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            defval: '',
            blankrows: false,
          });
          // Cap display at 2000 rows to keep DOM snappy
          const capped = raw.slice(0, 2000).map((r) =>
            r.map((cell) => (cell === null || cell === undefined ? '' : String(cell))),
          );
          const colCount = capped.reduce((m, r) => Math.max(m, r.length), 0);
          return { name: sheetName, rows: capped, colCount };
        });

        setSheets(parsed);
        setActiveSheetIdx(0);
        setLoading(false);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Excel 表格解析失败');
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [rawFileUrl]);

  const currentSheet = sheets[activeSheetIdx] || null;
  const filteredRows = useMemo(() => {
    if (!currentSheet) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return currentSheet.rows.map((cells, idx) => ({ rowNum: idx + 1, cells }));
    return currentSheet.rows
      .map((cells, idx) => ({ rowNum: idx + 1, cells }))
      .filter((row, idx) => idx === 0 || row.cells.some((c) => c.toLowerCase().includes(q)));
  }, [currentSheet, filterQuery]);

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-[#78716c]">
        <LoaderCircle className="w-6 h-6 animate-spin text-[#0f766e]" />
        <span className="text-[13px]">正在解析电子表格...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-[460px] rounded-[12px] border border-[#e5e2da] bg-white p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#b45309] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#1c1917]">{error}</div>
          <a href={downloadUrl} className="btn-primary inline-flex">
            <Download className="w-4 h-4" />
            <span>下载原文件查看</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      {/* Sheet tabs + filter */}
      <div className="shrink-0 px-4 py-2 border-b border-[#ece9e1] bg-[#fcfbf9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          <FileSpreadsheet className="w-4 h-4 text-[#15803d] shrink-0 mr-1" />
          {sheets.map((s, idx) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActiveSheetIdx(idx)}
              className={`h-[28px] px-3 rounded-[7px] text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                idx === activeSheetIdx
                  ? 'bg-[#e6f4f1] text-[#0f766e] border border-[#0f766e]/25'
                  : 'text-[#57534e] hover:bg-[#efede8]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9a948a] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="筛选单元格内容..."
              className="input-paper !h-[28px] !pl-8 !text-[12px] w-[180px]"
            />
          </div>
          {currentSheet && (
            <span className="text-[11.5px] text-[#9a948a] tabular-nums whitespace-nowrap">
              {currentSheet.rows.length} 行 × {currentSheet.colCount} 列
            </span>
          )}
        </div>
      </div>

      {/* Table Canvas */}
      <div className="flex-1 min-h-0 overflow-auto bg-white">
        {!currentSheet || currentSheet.rows.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-[#9a948a]">当前工作表暂无数据</div>
        ) : (
          <table className="border-collapse text-[12.5px] min-w-full">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#f5f4f0] text-[#78716c] border-b border-[#d4d0c5]">
                <th className="w-[46px] py-1.5 px-2 text-center font-mono text-[11px] border-r border-[#e5e2da] sticky left-0 bg-[#f5f4f0]">
                  #
                </th>
                {Array.from({ length: currentSheet.colCount }, (_, cIdx) => (
                  <th
                    key={cIdx}
                    className="py-1.5 px-3 text-left font-mono text-[11px] font-semibold border-r border-[#e5e2da] whitespace-nowrap min-w-[110px]"
                  >
                    {colIndexToLetter(cIdx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece9e1]">
              {filteredRows.map(({ rowNum, cells }, idx) => {
                const isFirstRow = rowNum === 1;
                return (
                  <tr
                    key={`${rowNum}-${idx}`}
                    className={
                      isFirstRow
                        ? 'bg-[#f0fdf4]/75 font-semibold text-[#1c1917]'
                        : idx % 2 === 1
                          ? 'bg-[#fcfbf9]'
                          : 'bg-white'
                    }
                  >
                    <td className="py-1.5 px-2 text-center font-mono text-[11px] text-[#9a948a] border-r border-[#e5e2da] bg-[#faf9f6] sticky left-0">
                      {rowNum}
                    </td>
                    {Array.from({ length: currentSheet.colCount }, (_, cIdx) => (
                      <td
                        key={cIdx}
                        className="py-1.5 px-3 border-r border-[#ece9e1] text-[#292524] align-top max-w-[360px] whitespace-pre-wrap break-words"
                      >
                        {cells[cIdx] ?? ''}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ==================== 5. PPTX Interactive Slide Viewer (jszip + XML/Media) ==================== */
interface ParsedSlide {
  index: number;
  title: string;
  paragraphs: string[];
  tables: string[][][];
  images: string[];
  notes: string;
}

function parseXmlDoc(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const result: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i]!;
    if (el.localName === localName) result.push(el);
  }
  return result;
}

function PptxDocViewer({ rawFileUrl, downloadUrl }: { rawFileUrl: string; downloadUrl: string }) {
  const [slides, setSlides] = useState<ParsedSlide[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const cleanupUrls = () => {
      for (const u of objectUrlsRef.current) URL.revokeObjectURL(u);
      objectUrlsRef.current = [];
    };

    (async () => {
      try {
        const resp = await fetch(rawFileUrl, { credentials: 'include' });
        if (!resp.ok) throw new Error(`演示文稿加载失败 (${resp.status})`);
        const buffer = await resp.arrayBuffer();
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(buffer);
        if (!active) return;

        const slidePaths = Object.keys(zip.files)
          .filter((p) => /^ppt\/slides\/slide(\d+)\.xml$/i.test(p))
          .sort((a, b) => {
            const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
            const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
            return na - nb;
          });

        const parsedSlides: ParsedSlide[] = [];
        for (let i = 0; i < slidePaths.length; i++) {
          const slidePath = slidePaths[i]!;
          const slideNum = Number(slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? i + 1);
          const xmlStr = await zip.file(slidePath)!.async('string');
          const doc = parseXmlDoc(xmlStr);

          // Extract tables first
          const tableEls = getElementsByLocalName(doc, 'tbl');
          const tableSet = new Set<Element>(tableEls);
          const tables: string[][][] = tableEls.map((tbl) =>
            getElementsByLocalName(tbl, 'tr').map((tr) =>
              getElementsByLocalName(tr, 'tc').map((tc) =>
                getElementsByLocalName(tc, 't')
                  .map((t) => t.textContent || '')
                  .join('')
                  .trim(),
              ),
            ),
          );

          // Extract non-table paragraphs
          const paragraphs: string[] = [];
          const pEls = getElementsByLocalName(doc, 'p');
          for (const pEl of pEls) {
            let parent: Element | null = pEl.parentElement;
            let insideTable = false;
            while (parent) {
              if (tableSet.has(parent)) {
                insideTable = true;
                break;
              }
              parent = parent.parentElement;
            }
            if (insideTable) continue;
            const text = getElementsByLocalName(pEl, 't')
              .map((t) => t.textContent || '')
              .join('')
              .trim();
            if (text) paragraphs.push(text);
          }

          // Extract embedded images via rels
          const images: string[] = [];
          const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
          const relsFile = zip.file(relsPath);
          if (relsFile) {
            const relsXml = parseXmlDoc(await relsFile.async('string'));
            const relEls = getElementsByLocalName(relsXml, 'Relationship');
            for (const rel of relEls) {
              const type = rel.getAttribute('Type') || '';
              const target = rel.getAttribute('Target') || '';
              if (type.includes('/image') && target) {
                const resolved = target.startsWith('../')
                  ? `ppt/${target.replace(/^\.\.\//, '')}`
                  : target.replace(/^\/+/, '');
                const mediaFile = zip.file(resolved);
                if (mediaFile) {
                  const blob = await mediaFile.async('blob');
                  const url = URL.createObjectURL(blob);
                  objectUrlsRef.current.push(url);
                  images.push(url);
                }
              }
            }
          }

          // Extract speaker notes if present
          let notes = '';
          const notesFile = zip.file(`ppt/notesSlides/notesSlide${slideNum}.xml`);
          if (notesFile) {
            const notesDoc = parseXmlDoc(await notesFile.async('string'));
            notes = getElementsByLocalName(notesDoc, 'p')
              .map((p) =>
                getElementsByLocalName(p, 't')
                  .map((t) => t.textContent || '')
                  .join('')
                  .trim(),
              )
              .filter((line) => line && !/^\d+$/.test(line))
              .join('\n');
          }

          parsedSlides.push({
            index: i + 1,
            title: paragraphs[0] || `第 ${i + 1} 页`,
            paragraphs: paragraphs.length > 1 ? paragraphs.slice(1) : [],
            tables,
            images,
            notes,
          });
        }

        if (active) {
          setSlides(parsedSlides);
          setCurrentIdx(0);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'PPTX 解析失败，请下载原文件查看');
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      cleanupUrls();
    };
  }, [rawFileUrl]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setCurrentIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setCurrentIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length]);

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-[#78716c]">
        <LoaderCircle className="w-6 h-6 animate-spin text-[#0f766e]" />
        <span className="text-[13px]">正在解析幻灯片内容...</span>
      </div>
    );
  }

  if (error || slides.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-[460px] rounded-[12px] border border-[#e5e2da] bg-white p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#b45309] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#1c1917]">
            {error || '未在演示文稿中检测到可预览的幻灯片'}
          </div>
          <a href={downloadUrl} className="btn-primary inline-flex">
            <Download className="w-4 h-4" />
            <span>下载原文件查看</span>
          </a>
        </div>
      </div>
    );
  }

  const activeSlide = slides[currentIdx]!;

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-5 py-2 border-b border-[#ece9e1] bg-[#fcfbf9] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] text-[#57534e]">
          <Presentation className="w-4 h-4 text-[#c2410c]" />
          <span>幻灯片在线预览（支持键盘 ← / → 翻页）</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            className="btn-paper !h-[28px] !px-2"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-[12.5px] font-medium text-[#1c1917] tabular-nums min-w-[58px] text-center">
            {currentIdx + 1} / {slides.length}
          </span>
          <button
            type="button"
            disabled={currentIdx >= slides.length - 1}
            onClick={() => setCurrentIdx((i) => Math.min(slides.length - 1, i + 1))}
            className="btn-paper !h-[28px] !px-2"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex overflow-hidden bg-[#efede8]/75">
        {/* Left Slide Thumbnails */}
        <aside className="hidden md:flex flex-col w-[210px] shrink-0 border-r border-[#e5e2da] bg-[#fcfbf9] overflow-y-auto p-2.5 space-y-2">
          {slides.map((s, idx) => (
            <button
              key={s.index}
              type="button"
              onClick={() => setCurrentIdx(idx)}
              className={`w-full text-left rounded-[9px] border p-2.5 transition-all cursor-pointer ${
                idx === currentIdx
                  ? 'border-[#0f766e] bg-[#e6f4f1]/60 shadow-2xs'
                  : 'border-[#e5e2da] bg-white hover:border-[#d4d0c5]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[#9a948a] mb-1">
                <span className="font-mono font-semibold text-[#c2410c]">#{s.index}</span>
                {s.images.length > 0 && <span>{s.images.length} 图</span>}
              </div>
              <div className="text-[12px] font-semibold text-[#1c1917] line-clamp-2 leading-snug">
                {s.title}
              </div>
            </button>
          ))}
        </aside>

        {/* Main Presentation Stage */}
        <div className="flex-1 min-w-0 overflow-y-auto p-5 sm:p-8">
          <div className="max-w-[920px] mx-auto space-y-4">
            <div className="rounded-[14px] border border-[#e5e2da] bg-white shadow-[0_14px_34px_-16px_rgba(28,25,23,0.16)] p-7 sm:p-10 min-h-[420px] flex flex-col gap-5">
              <div className="pb-3 border-b border-[#ece9e1]">
                <div className="text-[11.5px] font-mono font-semibold text-[#c2410c] mb-1">
                  SLIDE {activeSlide.index} / {slides.length}
                </div>
                <h2 className="text-[22px] font-bold text-[#1c1917] leading-snug">
                  {activeSlide.title}
                </h2>
              </div>

              {activeSlide.paragraphs.length > 0 && (
                <ul className="space-y-2.5 text-[15px] leading-[1.7] text-[#292524]">
                  {activeSlide.paragraphs.map((p, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#0f766e] shrink-0" />
                      <span className="break-words">{p}</span>
                    </li>
                  ))}
                </ul>
              )}

              {activeSlide.tables.map((tbl, tIdx) => (
                <div key={tIdx} className="overflow-x-auto rounded-[9px] border border-[#e5e2da]">
                  <table className="w-full border-collapse text-[13px]">
                    <tbody className="divide-y divide-[#ece9e1]">
                      {tbl.map((row, rIdx) => (
                        <tr key={rIdx} className={rIdx === 0 ? 'bg-[#fcfbf9] font-semibold' : ''}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="px-3 py-2 border-r last:border-r-0 border-[#ece9e1]"
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

              {activeSlide.images.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {activeSlide.images.map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt={`幻灯片插图 ${i + 1}`}
                      className="max-h-[340px] w-auto max-w-full rounded-[8px] border border-[#ece9e1] object-contain bg-[#faf9f6]"
                    />
                  ))}
                </div>
              )}
            </div>

            {activeSlide.notes && (
              <div className="rounded-[12px] border border-[#e5e2da] bg-[#fcfbf9] p-4 space-y-1">
                <div className="text-[12px] font-semibold text-[#78716c]">演讲者备注</div>
                <div className="text-[13px] text-[#57534e] whitespace-pre-wrap leading-relaxed">
                  {activeSlide.notes}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== 6. Legacy Binary Office Viewer (.doc / .ppt Hybrid C) ==================== */
function LegacyOfficeViewer({
  format,
  fileName,
  textContent,
  pdfPreviewUrl,
  downloadUrl,
}: {
  format: 'doc' | 'ppt';
  fileName: string;
  textContent: string;
  pdfPreviewUrl: string | null;
  downloadUrl: string;
}) {
  const [mode, setMode] = useState<'pdf' | 'text'>(pdfPreviewUrl ? 'pdf' : 'text');

  useEffect(() => {
    setMode(pdfPreviewUrl ? 'pdf' : 'text');
  }, [pdfPreviewUrl]);

  if (pdfPreviewUrl && mode === 'pdf') {
    return (
      <div className="h-full min-h-0 flex flex-col">
        <div className="shrink-0 px-5 py-2 border-b border-[#ece9e1] bg-[#fcfbf9] flex items-center justify-between gap-2">
          <span className="text-[12px] text-[#57534e]">
            已通过 LibreOffice 自动转换为高保真 PDF 预览
          </span>
          {textContent && (
            <button
              type="button"
              onClick={() => setMode('text')}
              className="btn-paper !h-[28px] !px-2.5 !text-[12px]"
            >
              切换纯文本视图
            </button>
          )}
        </div>
        <iframe
          src={pdfPreviewUrl}
          title={`${fileName} PDF 预览`}
          className="flex-1 w-full border-0 bg-[#525659]"
        />
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-5 py-2.5 border-b border-[#ece9e1] bg-[#fffbeb] flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#92400e]">
        <div className="flex items-center gap-2 min-w-0">
          <Info className="w-4 h-4 shrink-0 text-[#b45309]" />
          <span>
            当前为旧版二进制 <code className="font-mono font-semibold">.{format}</code> 格式
            {pdfPreviewUrl
              ? '，当前展示正文提取视图。'
              : '，当前运行环境未启用 LibreOffice，已自动提取正文内容供在线阅读；如需完整原版排版可下载原文件查看。'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {pdfPreviewUrl && (
            <button
              type="button"
              onClick={() => setMode('pdf')}
              className="btn-paper !h-[28px] !px-2.5 !text-[12px]"
            >
              返回 PDF 排版预览
            </button>
          )}
          <a href={downloadUrl} className="btn-primary !h-[28px] !px-3 !text-[12px]">
            <Download className="w-3.5 h-3.5" />
            <span>下载原文件</span>
          </a>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 sm:px-10 py-6 bg-white">
        {textContent.trim() ? (
          <div className="max-w-[820px] mx-auto space-y-3 text-[14.5px] leading-[1.8] text-[#292524]">
            {textContent
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((para, idx) => (
                <p key={idx} className="break-words">
                  {para}
                </p>
              ))}
          </div>
        ) : (
          <div className="py-16 text-center space-y-3">
            <FileText className="w-10 h-10 text-[#d4d0c5] mx-auto" />
            <div className="text-[13.5px] text-[#78716c]">
              未能从此二进制文件中提取出纯文本内容，请下载原文件打开查看。
            </div>
            <a href={downloadUrl} className="btn-primary inline-flex">
              <Download className="w-4 h-4" />
              <span>下载 {fileName}</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/* ==================== Unified Entry ==================== */
export function OfficeDocumentPreview({
  format,
  fileName,
  textContent,
  rawFileUrl,
  pdfPreviewUrl,
  downloadUrl,
}: OfficeDocumentPreviewProps) {
  switch (format) {
    case 'md':
      return <MarkdownDocViewer content={textContent} />;
    case 'txt':
      return <PlainTextDocViewer content={textContent} />;
    case 'docx':
      return <DocxDocViewer rawFileUrl={rawFileUrl} downloadUrl={downloadUrl} />;
    case 'xls':
    case 'xlsx':
      return <SpreadsheetDocViewer rawFileUrl={rawFileUrl} downloadUrl={downloadUrl} />;
    case 'pptx':
      return <PptxDocViewer rawFileUrl={rawFileUrl} downloadUrl={downloadUrl} />;
    case 'doc':
    case 'ppt':
      return (
        <LegacyOfficeViewer
          format={format}
          fileName={fileName}
          textContent={textContent}
          pdfPreviewUrl={pdfPreviewUrl}
          downloadUrl={downloadUrl}
        />
      );
    default:
      return (
        <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-[#78716c]">
          <FileText className="w-10 h-10 text-[#d4d0c5]" />
          <div className="text-[13.5px]">暂不支持在线预览该格式</div>
          <a href={downloadUrl} className="btn-primary">
            <Download className="w-4 h-4" />
            <span>下载原文件</span>
          </a>
        </div>
      );
  }
}
