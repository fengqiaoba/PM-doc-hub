import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import * as XLSX from 'xlsx';
import type { DocumentFileFormat, DocumentPreviewMeta } from '@pm-doc-hub/shared';

const execFileAsync = promisify(execFile);

let cachedLibreOfficePath: string | null | undefined;

const LIBREOFFICE_CANDIDATES = [
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/bin/libreoffice',
  '/usr/local/bin/soffice',
  '/opt/homebrew/bin/soffice',
];

export function detectLibreOfficeBinary(): string | null {
  if (cachedLibreOfficePath !== undefined) return cachedLibreOfficePath;

  const envPath = process.env.LIBREOFFICE_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    cachedLibreOfficePath = envPath;
    return cachedLibreOfficePath;
  }

  for (const candidate of LIBREOFFICE_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      cachedLibreOfficePath = candidate;
      return cachedLibreOfficePath;
    }
  }

  // Fallback check on PATH directories
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const bin of ['soffice', 'libreoffice']) {
      const full = path.join(dir, bin);
      if (fs.existsSync(full)) {
        cachedLibreOfficePath = full;
        return cachedLibreOfficePath;
      }
    }
  }

  cachedLibreOfficePath = null;
  return null;
}

export function isLibreOfficeAvailable(): boolean {
  return detectLibreOfficeBinary() !== null;
}

export async function tryConvertOfficeToPdf(
  sourceFilePath: string,
  outputDir: string,
): Promise<string | null> {
  const bin = detectLibreOfficeBinary();
  if (!bin) return null;

  try {
    fs.mkdirSync(outputDir, { recursive: true });
    await execFileAsync(
      bin,
      ['--headless', '--nologo', '--nofirststartwizard', '--convert-to', 'pdf', '--outdir', outputDir, sourceFilePath],
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const baseName = path.basename(sourceFilePath, path.extname(sourceFilePath));
    const generatedPdf = path.join(outputDir, `${baseName}.pdf`);
    const targetPdf = path.join(outputDir, 'preview.pdf');
    if (fs.existsSync(generatedPdf)) {
      if (generatedPdf !== targetPdf) {
        fs.renameSync(generatedPdf, targetPdf);
      }
      return targetPdf;
    }
    return null;
  } catch {
    return null;
  }
}

function decodeTextBuffer(buffer: Buffer): string {
  // Strip UTF-8 BOM if present
  const slice =
    buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf
      ? buffer.subarray(3)
      : buffer;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(slice);
    } catch {
      return slice.toString('utf8');
    }
  }
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

function cleanLine(line: string, maxLen = 110): string {
  const normalized = line.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1)}…`;
}

function buildExcerpt(lines: string[], maxChars = 480): string {
  const joined = lines.join('\n').trim();
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars - 1)}…`;
}

function extractDocxParagraphs(buffer: Buffer): string[] {
  try {
    const zip = new AdmZip(buffer);
    const entry = zip.getEntry('word/document.xml');
    if (!entry) return [];
    const xml = entry.getData().toString('utf8');
    const paragraphs: string[] = [];
    const pMatches = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
    for (const pXml of pMatches) {
      const texts: string[] = [];
      const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
      let m: RegExpExecArray | null;
      while ((m = tRegex.exec(pXml)) !== null) {
        if (m[1]) texts.push(decodeXmlEntities(m[1]));
      }
      const line = cleanLine(texts.join(''), 140);
      if (line) paragraphs.push(line);
      if (paragraphs.length >= 60) break;
    }
    return paragraphs;
  } catch {
    return [];
  }
}

function extractPptxPreview(buffer: Buffer): {
  slideCount: number;
  firstSlideTitle: string;
  firstSlideBullets: string[];
  excerpt: string;
} {
  try {
    const zip = new AdmZip(buffer);
    const slideEntries = zip
      .getEntries()
      .filter((e) => /^ppt\/slides\/slide(\d+)\.xml$/i.test(e.entryName))
      .sort((a, b) => {
        const na = Number(a.entryName.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        const nb = Number(b.entryName.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        return na - nb;
      });

    const slideCount = slideEntries.length;
    if (slideCount === 0) {
      return { slideCount: 0, firstSlideTitle: '', firstSlideBullets: [], excerpt: '' };
    }

    const extractLinesFromSlide = (xml: string): string[] => {
      const lines: string[] = [];
      const pMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) || [];
      for (const pXml of pMatches) {
        const texts: string[] = [];
        const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
        let m: RegExpExecArray | null;
        while ((m = tRegex.exec(pXml)) !== null) {
          if (m[1]) texts.push(decodeXmlEntities(m[1]));
        }
        const line = cleanLine(texts.join(''), 100);
        if (line) lines.push(line);
      }
      return lines;
    };

    const firstLines = extractLinesFromSlide(slideEntries[0]!.getData().toString('utf8'));
    const firstSlideTitle = firstLines[0] || '';
    const firstSlideBullets = firstLines.slice(1, 7);
    return {
      slideCount,
      firstSlideTitle,
      firstSlideBullets,
      excerpt: buildExcerpt(firstLines.slice(0, 8), 360),
    };
  } catch {
    return { slideCount: 0, firstSlideTitle: '', firstSlideBullets: [], excerpt: '' };
  }
}

function extractSpreadsheetPreview(buffer: Buffer): {
  meta: DocumentPreviewMeta;
  excerpt: string;
} {
  try {
    const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: 12 });
    const sheetNames = workbook.SheetNames || [];
    const sheetCount = sheetNames.length;
    if (sheetCount === 0) {
      return {
        meta: { kind: 'table', sheetCount: 0, headers: [], rows: [] },
        excerpt: '',
      };
    }

    let pickedName = sheetNames[0]!;
    let rawRows: unknown[][] = [];
    for (const name of sheetNames) {
      const ws = workbook.Sheets[name];
      if (!ws) continue;
      const candidate = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      if (candidate.length > 0) {
        pickedName = name;
        rawRows = candidate;
        break;
      }
    }

    const maxCols = 4;
    const formatCell = (val: unknown): string => {
      if (val === null || val === undefined) return '';
      return cleanLine(String(val), 26);
    };

    const normalized = rawRows
      .slice(0, 6)
      .map((row) => Array.from({ length: Math.min(maxCols, Math.max(1, row.length)) }, (_, i) => formatCell(row[i])))
      .filter((r) => r.some((cell) => cell.length > 0));

    const headers = normalized[0] || [];
    const rows = normalized.slice(1, 5);
    const excerptLines = [
      `工作表：${pickedName}（共 ${sheetCount} 个）`,
      ...normalized.slice(0, 5).map((r) => r.join(' | ')),
    ];

    return {
      meta: {
        kind: 'table',
        sheetName: pickedName,
        sheetCount,
        headers,
        rows,
      },
      excerpt: buildExcerpt(excerptLines, 380),
    };
  } catch {
    return {
      meta: { kind: 'table', sheetCount: 0, headers: [], rows: [] },
      excerpt: '',
    };
  }
}

function extractLegacyBinaryReadableText(buffer: Buffer, maxChars = 12_000): string {
  // Scan UTF-16LE and printable ASCII runs commonly embedded in OLE .doc / .ppt files
  const chunks: string[] = [];
  let current = '';

  // UTF-16LE scan (handles CJK & Latin in Microsoft Office binary records)
  for (let i = 0; i + 1 < buffer.length; i += 2) {
    const code = buffer.readUInt16LE(i);
    const isCjk = code >= 0x4e00 && code <= 0x9fff;
    const isCjkPunct = code >= 0x3000 && code <= 0x303f;
    const isFullwidth = code >= 0xff01 && code <= 0xff5e;
    const isAsciiPrint = code >= 0x20 && code <= 0x7e;
    const isBreak = code === 0x0a || code === 0x0d || code === 0x09;

    if (isCjk || isCjkPunct || isFullwidth || isAsciiPrint || isBreak) {
      current += String.fromCharCode(code);
    } else {
      if (current.trim().length >= 4) {
        chunks.push(current.trim());
      }
      current = '';
    }
    if (chunks.length >= 400) break;
  }
  if (current.trim().length >= 4) {
    chunks.push(current.trim());
  }

  // Deduplicate noisy headers and filter meaningful lines
  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const chunk of chunks) {
    for (const sub of chunk.split(/[\r\n]+/)) {
      const cleaned = sub.replace(/\s+/g, ' ').trim();
      if (cleaned.length < 3) continue;
      // Skip OLE metadata noise
      if (/^(Root Entry|PowerPoint Document|Current User|DocumentSummaryInformation|SummaryInformation|Microsoft|Times New Roman|Arial|Calibri|SimSun|宋体|黑体|微软雅黑)$/i.test(cleaned)) {
        continue;
      }
      if (/^[\W_]+$/.test(cleaned)) continue;
      if (seen.has(cleaned)) continue;
      seen.add(cleaned);
      filtered.push(cleaned);
      if (filtered.join('\n').length >= maxChars) break;
    }
    if (filtered.join('\n').length >= maxChars) break;
  }

  return filtered.join('\n').slice(0, maxChars);
}

async function extractLegacyDocText(filePath: string, buffer: Buffer): Promise<string> {
  try {
    const mod = (await import('word-extractor')) as {
      default?: new () => { extract: (p: string) => Promise<{ getBody: () => string }> };
    };
    const WordExtractor = mod.default;
    if (WordExtractor) {
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(filePath);
      const body = extracted.getBody().trim();
      if (body.length > 0) {
        return body;
      }
    }
  } catch {
    // Fall back to binary text scan below
  }
  return extractLegacyBinaryReadableText(buffer);
}

export interface ParsedDocumentArtifacts {
  textContent: string;
  previewExcerpt: string;
  previewMeta: DocumentPreviewMeta;
  hasPdfPreview: boolean;
}

export async function parseAndPrepareDocumentPreview(params: {
  format: DocumentFileFormat;
  buffer: Buffer;
  sourceFilePath: string;
  outputDir: string;
}): Promise<ParsedDocumentArtifacts> {
  const { format, buffer, sourceFilePath, outputDir } = params;

  if (format === 'md' || format === 'txt') {
    const textContent = decodeTextBuffer(buffer).replace(/\r\n/g, '\n');
    const rawLines = textContent.split('\n');
    const previewLines: string[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed && previewLines.length === 0) continue;
      if (!trimmed && previewLines[previewLines.length - 1] === '') continue;
      previewLines.push(trimmed ? cleanLine(trimmed, 100) : '');
      if (previewLines.length >= 12) break;
    }
    const compactText = textContent.replace(/\s+/g, '');
    const previewMeta: DocumentPreviewMeta = {
      kind: format === 'md' ? 'markdown' : 'text',
      lines: previewLines.filter((l, idx) => l !== '' || idx > 0).slice(0, 12),
      wordCount: compactText.length,
    };
    return {
      textContent,
      previewExcerpt: buildExcerpt(previewLines.filter(Boolean), 450),
      previewMeta,
      hasPdfPreview: false,
    };
  }

  if (format === 'docx') {
    const paragraphs = extractDocxParagraphs(buffer);
    const previewLines = paragraphs.slice(0, 10);
    const wordCount = paragraphs.join('').replace(/\s+/g, '').length;
    return {
      textContent: '',
      previewExcerpt: buildExcerpt(previewLines, 420),
      previewMeta: {
        kind: 'word',
        lines: previewLines,
        wordCount,
      },
      hasPdfPreview: false,
    };
  }

  if (format === 'xlsx' || format === 'xls') {
    const { meta, excerpt } = extractSpreadsheetPreview(buffer);
    return {
      textContent: '',
      previewExcerpt: excerpt,
      previewMeta: meta,
      hasPdfPreview: false,
    };
  }

  if (format === 'pptx') {
    const ppt = extractPptxPreview(buffer);
    return {
      textContent: '',
      previewExcerpt: ppt.excerpt,
      previewMeta: {
        kind: 'slides',
        slideCount: ppt.slideCount,
        firstSlideTitle: ppt.firstSlideTitle,
        firstSlideBullets: ppt.firstSlideBullets,
      },
      hasPdfPreview: false,
    };
  }

  // Legacy binary Office formats (.doc / .ppt): Hybrid Scheme C!
  // 1) Extract readable fallback text for both first-screen snippet and zero-dependency preview
  // 2) If LibreOffice (soffice) is installed, also convert to high-fidelity PDF
  const pdfPath = await tryConvertOfficeToPdf(sourceFilePath, outputDir);
  const hasPdfPreview = pdfPath !== null;

  if (format === 'doc') {
    const textContent = await extractLegacyDocText(sourceFilePath, buffer);
    const lines = textContent
      .split(/\r?\n/)
      .map((l) => cleanLine(l, 110))
      .filter(Boolean);
    const previewLines = lines.slice(0, 10);
    return {
      textContent,
      previewExcerpt: buildExcerpt(previewLines, 420),
      previewMeta: {
        kind: 'word',
        lines: previewLines,
        wordCount: textContent.replace(/\s+/g, '').length,
      },
      hasPdfPreview,
    };
  }

  // .ppt
  const textContent = extractLegacyBinaryReadableText(buffer);
  const lines = textContent
    .split(/\r?\n/)
    .map((l) => cleanLine(l, 100))
    .filter(Boolean);
  return {
    textContent,
    previewExcerpt: buildExcerpt(lines.slice(0, 8), 380),
    previewMeta: {
      kind: 'slides',
      firstSlideTitle: lines[0] || '',
      firstSlideBullets: lines.slice(1, 6),
    },
    hasPdfPreview,
  };
}
