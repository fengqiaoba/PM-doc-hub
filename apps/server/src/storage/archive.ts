import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { createExtractorFromData } from 'node-unrar-js';
import { MAX_PROTOTYPE_UPLOAD_BYTES } from '@pm-doc-hub/shared';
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

export interface ArchiveExtractionLimits {
  maxEntries: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

export const DEFAULT_ARCHIVE_LIMITS: ArchiveExtractionLimits = {
  maxEntries: 3000,
  maxFileBytes: 50 * 1024 * 1024, // 50 MB per archive entry
  maxTotalBytes: MAX_PROTOTYPE_UPLOAD_BYTES, // 200 MB total uncompressed
};

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

function resolveLimits(overrides?: Partial<ArchiveExtractionLimits>): ArchiveExtractionLimits {
  return {
    maxEntries: overrides?.maxEntries ?? DEFAULT_ARCHIVE_LIMITS.maxEntries,
    maxFileBytes: overrides?.maxFileBytes ?? DEFAULT_ARCHIVE_LIMITS.maxFileBytes,
    maxTotalBytes: overrides?.maxTotalBytes ?? DEFAULT_ARCHIVE_LIMITS.maxTotalBytes,
  };
}

function shouldIgnoreEntry(relPath: string): boolean {
  const segments = relPath.split('/');
  for (const seg of segments) {
    if (seg === '__MACOSX' || seg === '.git' || seg === '.svn') return true;
    if (IGNORED_NAMES.has(seg)) return true;
    if (seg.startsWith('._')) return true;
  }
  return false;
}

function isZipSymlink(attr: number): boolean {
  const unixMode = (attr >>> 16) & 0o170000;
  return unixMode === 0o120000;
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
  limitOverrides?: Partial<ArchiveExtractionLimits>,
): Promise<VirtualFile[]> {
  const limits = resolveLimits(limitOverrides);
  const ext = path.extname(fileName).toLowerCase();

  if (ext === '.html' || ext === '.htm') {
    if (buffer.length > limits.maxTotalBytes) {
      throw new Error(`单文件 HTML 体积超出上限 (${limits.maxTotalBytes} bytes)`);
    }
    const base = path.basename(fileName);
    const clean = sanitizeRelativePath(base) ?? 'index.html';
    return [{ relativePath: clean, data: buffer }];
  }

  if (ext === '.zip') {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    if (entries.length > limits.maxEntries) {
      throw new Error(`ZIP 压缩包条目数超出上限（最多 ${limits.maxEntries} 项）`);
    }

    const files: VirtualFile[] = [];
    const seenPaths = new Set<string>();
    let totalBytes = 0;

    for (const entry of entries) {
      if (entry.isDirectory) continue;

      if (isZipSymlink(entry.header.attr)) {
        throw new Error(`压缩包不允许包含符号链接: ${entry.entryName}`);
      }

      const rawName = entry.rawEntryName?.toString('utf8') || entry.entryName;
      const clean = sanitizeRelativePath(rawName);
      if (!clean) {
        throw new Error(`压缩包包含不安全的路径: ${rawName}`);
      }
      if (shouldIgnoreEntry(clean)) continue;

      const normalizedKey = clean.toLowerCase();
      if (seenPaths.has(normalizedKey)) {
        throw new Error(`压缩包包含重复文件路径: ${clean}`);
      }
      seenPaths.add(normalizedKey);

      if (files.length >= limits.maxEntries) {
        throw new Error(`ZIP 压缩包有效文件数超出上限（最多 ${limits.maxEntries} 个）`);
      }

      const declaredSize = Number(entry.header.size || 0);
      if (declaredSize > limits.maxFileBytes) {
        throw new Error(`压缩包内单文件超出体积上限: ${clean}`);
      }
      if (totalBytes + declaredSize > limits.maxTotalBytes) {
        throw new Error('压缩包解压后总体积超出上限');
      }

      const data = entry.getData();
      if (data.length > limits.maxFileBytes) {
        throw new Error(`压缩包内单文件解压后超出体积上限: ${clean}`);
      }
      totalBytes += data.length;
      if (totalBytes > limits.maxTotalBytes) {
        throw new Error('压缩包解压后总体积超出上限');
      }

      files.push({
        relativePath: clean,
        data,
      });
    }
    return files;
  }

  if (ext === '.rar') {
    const arrayBuffer = Uint8Array.from(buffer).buffer;
    const extractor = await createExtractorFromData({ data: arrayBuffer });
    const listResult = extractor.getFileList();

    let scannedCount = 0;
    let declaredTotal = 0;
    const seenPaths = new Set<string>();
    const rawNamesToExtract: string[] = [];

    for (const header of listResult.fileHeaders) {
      scannedCount += 1;
      if (scannedCount > limits.maxEntries) {
        throw new Error(`RAR 压缩包条目数超出上限（最多 ${limits.maxEntries} 项）`);
      }
      if (header.flags.directory) continue;
      if (header.flags.encrypted) {
        throw new Error('不支持加密的 RAR 压缩包，请先解密后上传');
      }

      const clean = sanitizeRelativePath(header.name);
      if (!clean) {
        throw new Error(`RAR 压缩包包含不安全的路径: ${header.name}`);
      }
      if (shouldIgnoreEntry(clean)) continue;

      const normalizedKey = clean.toLowerCase();
      if (seenPaths.has(normalizedKey)) {
        throw new Error(`RAR 压缩包包含重复文件路径: ${clean}`);
      }
      seenPaths.add(normalizedKey);

      const declaredSize = Number(header.unpSize || 0);
      if (declaredSize > limits.maxFileBytes) {
        throw new Error(`RAR 压缩包内单文件超出体积上限: ${clean}`);
      }
      declaredTotal += declaredSize;
      if (declaredTotal > limits.maxTotalBytes) {
        throw new Error('RAR 压缩包解压后总体积超出上限');
      }

      rawNamesToExtract.push(header.name);
    }

    if (rawNamesToExtract.length === 0) {
      return [];
    }

    const extracted = extractor.extract({ files: rawNamesToExtract });
    const files: VirtualFile[] = [];
    let actualTotal = 0;

    for (const item of extracted.files) {
      if (item.fileHeader.flags.directory) continue;
      const clean = sanitizeRelativePath(item.fileHeader.name);
      if (!clean) {
        throw new Error(`RAR 压缩包包含不安全的路径: ${item.fileHeader.name}`);
      }
      if (shouldIgnoreEntry(clean)) continue;
      if (!item.extraction) continue;

      const buf = Buffer.from(item.extraction);
      if (buf.length > limits.maxFileBytes) {
        throw new Error(`RAR 压缩包内单文件解压后超出体积上限: ${clean}`);
      }
      actualTotal += buf.length;
      if (actualTotal > limits.maxTotalBytes) {
        throw new Error('RAR 压缩包解压后总体积超出上限');
      }

      files.push({
        relativePath: clean,
        data: buf,
      });
    }
    return files;
  }

  throw new Error('仅支持上传 HTML、ZIP、RAR 或原型文件夹');
}

export function prepareVirtualFilesFromFolderUpload(
  entries: Array<{ relativePath: string; buffer: Buffer }>,
  limitOverrides?: Partial<ArchiveExtractionLimits>,
): VirtualFile[] {
  const limits = resolveLimits(limitOverrides);
  if (entries.length > limits.maxEntries) {
    throw new Error(`上传文件夹文件数量超出上限（最多 ${limits.maxEntries} 个）`);
  }

  const files: VirtualFile[] = [];
  const seenPaths = new Set<string>();
  let totalBytes = 0;

  for (const item of entries) {
    const clean = sanitizeRelativePath(item.relativePath);
    if (!clean) {
      throw new Error(`上传文件包含不安全的路径: ${item.relativePath}`);
    }
    if (shouldIgnoreEntry(clean)) continue;

    const normalizedKey = clean.toLowerCase();
    if (seenPaths.has(normalizedKey)) {
      throw new Error(`上传文件夹包含重复文件路径: ${clean}`);
    }
    seenPaths.add(normalizedKey);

    if (item.buffer.length > limits.maxFileBytes) {
      throw new Error(`上传单文件超出体积上限: ${clean}`);
    }
    totalBytes += item.buffer.length;
    if (totalBytes > limits.maxTotalBytes) {
      throw new Error('上传文件夹总体积超出上限');
    }

    files.push({
      relativePath: clean,
      data: item.buffer,
    });
  }
  return files;
}

export function stagePrototypeFilesToDir(
  rawFiles: VirtualFile[],
  stagingDir: string,
): ExtractResult {
  const cleaned = stripSingleRootDirectory(rawFiles);
  if (cleaned.length === 0) {
    throw new Error('上传内容中未发现有效文件');
  }

  const entryFile = detectEntryHtml(cleaned.map((f) => f.relativePath));
  if (!entryFile) {
    throw new Error('原型中未找到可访问的 HTML 入口文件（如 index.html 或 preview.html）');
  }

  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    let totalBytes = 0;
    for (const file of cleaned) {
      const dest = safeJoinWithin(stagingDir, file.relativePath);
      if (!dest) {
        throw new Error(`检测到非法路径: ${file.relativePath}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, file.data);
      totalBytes += file.data.length;
    }

    const entryFull = safeJoinWithin(stagingDir, entryFile);
    if (!entryFull || !fs.existsSync(entryFull) || !fs.statSync(entryFull).isFile()) {
      throw new Error(`原型入口文件校验失败: ${entryFile}`);
    }

    return {
      entryFile,
      fileCount: cleaned.length,
      totalBytes,
    };
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    throw err;
  }
}

export function writePrototypeFilesToDir(rawFiles: VirtualFile[], targetDir: string): ExtractResult {
  const parentDir = path.dirname(targetDir);
  const baseName = path.basename(targetDir);
  const token = crypto.randomBytes(6).toString('hex');
  const stagingDir = path.join(parentDir, `.${baseName}.staging-${token}`);
  const backupDir = path.join(parentDir, `.${baseName}.backup-${token}`);

  fs.mkdirSync(parentDir, { recursive: true });
  const result = stagePrototypeFilesToDir(rawFiles, stagingDir);

  let movedOldToBackup = false;
  try {
    if (fs.existsSync(targetDir)) {
      fs.renameSync(targetDir, backupDir);
      movedOldToBackup = true;
    }
    fs.renameSync(stagingDir, targetDir);
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (movedOldToBackup && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
      try {
        fs.renameSync(backupDir, targetDir);
      } catch {
        // best-effort rollback
      }
    }
    throw err;
  }

  if (movedOldToBackup) {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }

  return result;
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
