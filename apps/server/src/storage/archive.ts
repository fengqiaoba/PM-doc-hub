import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { createExtractorFromData } from 'node-unrar-js';
import { safeJoinWithin, sanitizeRelativePath } from './paths.js';

export interface VirtualFile {
  relativePath: string;
  data: Buffer;
}

export interface ExtractResult {
  entryFile: string;
  fileCount: number;
  totalBytes: number;
}

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

function shouldIgnoreEntry(relPath: string): boolean {
  const segments = relPath.split('/');
  for (const seg of segments) {
    if (seg === '__MACOSX' || seg === '.git' || seg === '.svn') return true;
    if (IGNORED_NAMES.has(seg)) return true;
    if (seg.startsWith('._')) return true;
  }
  return false;
}

function stripSingleRootDirectory(files: VirtualFile[]): VirtualFile[] {
  if (files.length === 0) return files;
  const firstSegments = new Set<string>();
  let allNested = true;
  for (const file of files) {
    const idx = file.relativePath.indexOf('/');
    if (idx === -1) {
      allNested = false;
      break;
    }
    firstSegments.add(file.relativePath.slice(0, idx));
  }
  if (allNested && firstSegments.size === 1) {
    const prefix = `${[...firstSegments][0]!}/`;
    const stripped = files.map((f) => ({
      relativePath: f.relativePath.slice(prefix.length),
      data: f.data,
    }));
    // Recursively strip only if there is another redundant wrapper with no root HTML
    const hasRootHtml = stripped.some(
      (f) => !f.relativePath.includes('/') && /\.html?$/i.test(f.relativePath),
    );
    if (!hasRootHtml) {
      return stripSingleRootDirectory(stripped);
    }
    return stripped;
  }
  return files;
}

export function detectEntryHtml(relativePaths: string[]): string | null {
  const htmlFiles = relativePaths.filter((p) => /\.html?$/i.test(p));
  if (htmlFiles.length === 0) return null;

  const lowerMap = new Map<string, string>();
  for (const p of htmlFiles) {
    lowerMap.set(p.toLowerCase(), p);
  }

  // 1. Root index.html / index.htm / preview.html
  for (const candidate of ['index.html', 'index.htm', 'preview.html', 'preview.htm']) {
    const match = lowerMap.get(candidate);
    if (match) return match;
  }

  // 2. Any root HTML file
  const rootHtmls = htmlFiles.filter((p) => !p.includes('/')).sort();
  if (rootHtmls.length > 0) return rootHtmls[0]!;

  // 3. Shallowest index.html / preview.html
  const ranked = [...htmlFiles].sort((a, b) => {
    const depthDiff = a.split('/').length - b.split('/').length;
    if (depthDiff !== 0) return depthDiff;
    const aBase = path.basename(a).toLowerCase();
    const bBase = path.basename(b).toLowerCase();
    const priority = (base: string) => {
      if (base === 'index.html' || base === 'index.htm') return 0;
      if (base === 'preview.html' || base === 'preview.htm') return 1;
      return 2;
    };
    const pDiff = priority(aBase) - priority(bBase);
    if (pDiff !== 0) return pDiff;
    return a.localeCompare(b);
  });

  return ranked[0] ?? null;
}

export async function extractFilesFromArchiveBuffer(
  fileName: string,
  buffer: Buffer,
): Promise<VirtualFile[]> {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === '.html' || ext === '.htm') {
    const base = path.basename(fileName);
    const clean = sanitizeRelativePath(base) ?? 'index.html';
    return [{ relativePath: clean, data: buffer }];
  }

  if (ext === '.zip') {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    const files: VirtualFile[] = [];
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const rawName = entry.rawEntryName?.toString('utf8') || entry.entryName;
      const clean = sanitizeRelativePath(rawName);
      if (!clean) {
        throw new Error(`压缩包包含不安全的路径: ${rawName}`);
      }
      if (shouldIgnoreEntry(clean)) continue;
      files.push({
        relativePath: clean,
        data: entry.getData(),
      });
    }
    return files;
  }

  if (ext === '.rar') {
    const arrayBuffer = Uint8Array.from(buffer).buffer;
    const extractor = await createExtractorFromData({ data: arrayBuffer });
    const extracted = extractor.extract();
    const files: VirtualFile[] = [];
    for (const item of extracted.files) {
      if (item.fileHeader.flags.directory) continue;
      const clean = sanitizeRelativePath(item.fileHeader.name);
      if (!clean) {
        throw new Error(`RAR 压缩包包含不安全的路径: ${item.fileHeader.name}`);
      }
      if (shouldIgnoreEntry(clean)) continue;
      if (!item.extraction) continue;
      files.push({
        relativePath: clean,
        data: Buffer.from(item.extraction),
      });
    }
    return files;
  }

  throw new Error('仅支持上传 HTML、ZIP、RAR 或原型文件夹');
}

export function prepareVirtualFilesFromFolderUpload(
  entries: Array<{ relativePath: string; buffer: Buffer }>,
): VirtualFile[] {
  const files: VirtualFile[] = [];
  for (const item of entries) {
    const clean = sanitizeRelativePath(item.relativePath);
    if (!clean) {
      throw new Error(`上传文件包含不安全的路径: ${item.relativePath}`);
    }
    if (shouldIgnoreEntry(clean)) continue;
    files.push({
      relativePath: clean,
      data: item.buffer,
    });
  }
  return files;
}

export function writePrototypeFilesToDir(rawFiles: VirtualFile[], targetDir: string): ExtractResult {
  const cleaned = stripSingleRootDirectory(rawFiles);
  if (cleaned.length === 0) {
    throw new Error('上传内容中未发现有效文件');
  }

  const entryFile = detectEntryHtml(cleaned.map((f) => f.relativePath));
  if (!entryFile) {
    throw new Error('原型中未找到可访问的 HTML 入口文件（如 index.html 或 preview.html）');
  }

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  let totalBytes = 0;
  for (const file of cleaned) {
    const dest = safeJoinWithin(targetDir, file.relativePath);
    if (!dest) {
      throw new Error(`检测到非法路径: ${file.relativePath}`);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, file.data);
    totalBytes += file.data.length;
  }

  return {
    entryFile,
    fileCount: cleaned.length,
    totalBytes,
  };
}

export function createZipBufferFromDir(
  sourceDir: string,
  extraFiles?: Array<{ name: string; content: string | Buffer }>,
): Buffer {
  const zip = new AdmZip();
  if (!fs.existsSync(sourceDir)) {
    throw new Error('原型文件目录不存在');
  }

  const addedNames = new Set<string>();
  const walk = (dir: string, prefix: string) => {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      const rel = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) {
        walk(fullPath, rel);
      } else if (item.isFile()) {
        zip.addFile(rel, fs.readFileSync(fullPath));
        addedNames.add(rel.toLowerCase());
      }
    }
  };

  walk(sourceDir, '');

  if (extraFiles) {
    for (const extra of extraFiles) {
      let targetName = extra.name;
      if (addedNames.has(targetName.toLowerCase())) {
        const ext = path.extname(targetName);
        const base = ext ? targetName.slice(0, -ext.length) : targetName;
        targetName = `${base}-文档${ext}`;
      }
      const data = typeof extra.content === 'string' ? Buffer.from(extra.content, 'utf8') : extra.content;
      zip.addFile(targetName, data);
      addedNames.add(targetName.toLowerCase());
    }
  }

  return zip.toBuffer();
}
