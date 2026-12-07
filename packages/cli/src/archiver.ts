import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

const SKIP_ENTRIES = new Set([
  '.DS_Store',
  'Thumbs.db',
  '__MACOSX',
  '.git',
  '.svn',
  'node_modules',
  '.pm-sync.json',
]);

export interface ZipExtractLimits {
  maxEntries: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

export const DEFAULT_CLI_ZIP_LIMITS: ZipExtractLimits = {
  maxEntries: 3000,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
};

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isIcloudPlaceholderName(name: string): boolean {
  return name.startsWith('.') && name.endsWith('.icloud');
}

function isZipSymlink(attr: number): boolean {
  const unixMode = (attr >>> 16) & 0o170000;
  return unixMode === 0o120000;
}

/**
 * Validates and normalizes a single filename received from the remote server.
 * Rejects path separators, traversal segments, drive letters, NUL bytes, or manifest overwrite.
 */
export function sanitizeRemoteFileName(
  rawName: string | null | undefined,
  fallback: string,
): string {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed) return fallback;
  if (
    trimmed.includes('\0') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    /^[a-zA-Z]:/.test(trimmed) ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed === '.pm-sync.json'
  ) {
    throw new Error(`远端返回了非法文件名，已拒绝写入: ${rawName}`);
  }
  return trimmed;
}

function normalizeArchiveEntryPath(rawName: string): string | null {
  if (!rawName || rawName.includes('\0')) return null;
  const normalized = rawName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const parts: string[] = [];
  for (const seg of normalized.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    parts.push(seg);
  }
  if (parts.length === 0) return null;
  return parts.join('/');
}

/**
 * Resolves a relative target path inside `projectRootDir`, rejecting any path
 * traversal, absolute path, or symbolic link along any existing parent or target.
 */
export function resolveSafePathWithinProject(
  projectRootDir: string,
  relativeTarget: string,
  options?: { allowSelf?: boolean },
): string {
  if (!relativeTarget || relativeTarget.includes('\0')) {
    throw new Error(`目标写入路径无效: ${relativeTarget}`);
  }
  if (path.isAbsolute(relativeTarget) || /^[a-zA-Z]:/.test(relativeTarget)) {
    throw new Error(`不允许写入项目目录外的绝对路径: ${relativeTarget}`);
  }

  const resolvedRoot = path.resolve(projectRootDir);
  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`项目目录不存在: ${resolvedRoot}`);
  }
  const realRoot = fs.realpathSync(resolvedRoot);
  const resolvedTarget = path.resolve(resolvedRoot, relativeTarget);

  if (resolvedTarget === resolvedRoot) {
    if (!options?.allowSelf) {
      throw new Error(`目标写入路径不能直接指向项目根目录: ${relativeTarget}`);
    }
    return resolvedRoot;
  }

  if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`目标写入路径超出项目目录边界: ${relativeTarget}`);
  }

  // Walk every path segment from resolvedRoot to resolvedTarget to reject symlinks
  const relFromRoot = path.relative(resolvedRoot, resolvedTarget);
  const segments = relFromRoot.split(path.sep).filter(Boolean);
  let cursor = resolvedRoot;

  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    if (fs.existsSync(cursor)) {
      const lstat = fs.lstatSync(cursor);
      if (lstat.isSymbolicLink()) {
        throw new Error(`检测到符号链接越界风险，已拒绝写入: ${relativeTarget}`);
      }
      const realCursor = fs.realpathSync(cursor);
      if (realCursor !== realRoot && !realCursor.startsWith(`${realRoot}${path.sep}`)) {
        throw new Error(`目标路径真实位置超出项目目录边界: ${relativeTarget}`);
      }
    }
  }

  return resolvedTarget;
}

export function listPrototypeDirFiles(prototypeDir: string): string[] {
  const files: string[] = [];
  if (!fs.existsSync(prototypeDir)) return files;

  const walk = (dir: string, prefix: string) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (SKIP_ENTRIES.has(entry.name) || entry.name.startsWith('._')) continue;
      if (isIcloudPlaceholderName(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        if (!prefix && /\.(md|markdown)$/i.test(entry.name)) continue;
        files.push(rel);
      }
    }
  };

  walk(prototypeDir, '');
  return files;
}

export function hashPrototypeDirectory(prototypeDir: string): {
  contentHash: string;
  files: string[];
} {
  const hash = crypto.createHash('sha256');
  const files: string[] = [];

  const walk = (dir: string, prefix: string) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (SKIP_ENTRIES.has(entry.name) || entry.name.startsWith('._')) continue;
      if (isIcloudPlaceholderName(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        if (!prefix && /\.(md|markdown)$/i.test(entry.name)) continue;
        const data = fs.readFileSync(full);
        hash.update(rel);
        hash.update('\0');
        hash.update(sha256Buffer(data));
        hash.update('\n');
        files.push(rel);
      }
    }
  };

  walk(prototypeDir, '');
  return { contentHash: hash.digest('hex'), files };
}

export function packagePrototypeForUpload(
  prototypePath: string,
  prototypeType: 'dir' | 'file',
): { fileName: string; buffer: Buffer; mimeType: string; contentHash: string } {
  if (prototypeType === 'file') {
    const fileName = path.basename(prototypePath);
    const buffer = fs.readFileSync(prototypePath);
    const ext = path.extname(fileName).toLowerCase();
    const mimeType =
      ext === '.zip'
        ? 'application/zip'
        : ext === '.rar'
          ? 'application/vnd.rar'
          : 'text/html';
    return { fileName, buffer, mimeType, contentHash: sha256Buffer(buffer) };
  }

  const zip = new AdmZip();
  const hash = crypto.createHash('sha256');
  const walk = (dir: string, prefix: string) => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (SKIP_ENTRIES.has(entry.name) || entry.name.startsWith('._')) continue;
      if (isIcloudPlaceholderName(entry.name)) {
        throw new Error(
          `检测到未下载的 iCloud 占位文件 "${entry.name}"，请先在 Finder 中点击下载后再同步`,
        );
      }
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        // Avoid packing top-level markdown docs when packaging the project root
        if (!prefix && /\.(md|markdown)$/i.test(entry.name)) continue;
        const data = fs.readFileSync(full);
        zip.addFile(rel, data);
        hash.update(rel);
        hash.update('\0');
        hash.update(sha256Buffer(data));
        hash.update('\n');
      }
    }
  };

  walk(prototypePath, '');
  return {
    fileName: `${path.basename(prototypePath)}.zip`,
    buffer: zip.toBuffer(),
    mimeType: 'application/zip',
    contentHash: hash.digest('hex'),
  };
}

export interface StagedZipExtractionResult {
  count: number;
  files: string[];
  contentHash: string;
}

export function extractZipBufferToStaging(
  zipBuffer: Buffer,
  stagingDir: string,
  limitOverrides?: Partial<ZipExtractLimits>,
): StagedZipExtractionResult {
  const limits: ZipExtractLimits = {
    maxEntries: limitOverrides?.maxEntries ?? DEFAULT_CLI_ZIP_LIMITS.maxEntries,
    maxFileBytes: limitOverrides?.maxFileBytes ?? DEFAULT_CLI_ZIP_LIMITS.maxFileBytes,
    maxTotalBytes: limitOverrides?.maxTotalBytes ?? DEFAULT_CLI_ZIP_LIMITS.maxTotalBytes,
  };

  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();
  if (entries.length > limits.maxEntries) {
    throw new Error(`远端压缩包条目数超出上限（最多 ${limits.maxEntries} 项）`);
  }

  const resolvedStaging = path.resolve(stagingDir);
  fs.rmSync(resolvedStaging, { recursive: true, force: true });
  fs.mkdirSync(resolvedStaging, { recursive: true });

  const seenPaths = new Set<string>();
  let totalBytes = 0;
  let count = 0;

  try {
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      if (isZipSymlink(entry.header.attr)) {
        throw new Error(`远端压缩包包含不允许的符号链接: ${entry.entryName}`);
      }

      const rawName = entry.rawEntryName?.toString('utf8') || entry.entryName;
      const cleanRel = normalizeArchiveEntryPath(rawName);
      if (!cleanRel) {
        throw new Error(`压缩包包含非法越界路径: ${rawName}`);
      }
      if (
        cleanRel.startsWith('__MACOSX/') ||
        cleanRel.split('/').some((s) => SKIP_ENTRIES.has(s) || s.startsWith('._'))
      ) {
        continue;
      }

      const key = cleanRel.toLowerCase();
      if (seenPaths.has(key)) {
        throw new Error(`压缩包包含重复文件路径: ${cleanRel}`);
      }
      seenPaths.add(key);

      const declaredSize = Number(entry.header.size || 0);
      if (declaredSize > limits.maxFileBytes) {
        throw new Error(`远端压缩包单文件超出体积上限: ${cleanRel}`);
      }
      if (totalBytes + declaredSize > limits.maxTotalBytes) {
        throw new Error('远端压缩包解压总体积超出上限');
      }

      const data = entry.getData();
      if (data.length > limits.maxFileBytes) {
        throw new Error(`远端压缩包单文件解压后超出体积上限: ${cleanRel}`);
      }
      totalBytes += data.length;
      if (totalBytes > limits.maxTotalBytes) {
        throw new Error('远端压缩包解压总体积超出上限');
      }

      const outPath = resolveSafePathWithinProject(resolvedStaging, cleanRel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, data);
      count += 1;
    }

    const hashed = hashPrototypeDirectory(resolvedStaging);
    return {
      count,
      files: hashed.files,
      contentHash: hashed.contentHash,
    };
  } catch (err) {
    fs.rmSync(resolvedStaging, { recursive: true, force: true });
    throw err;
  }
}

export function extractZipBufferSafely(
  zipBuffer: Buffer,
  targetDir: string,
  options?: { projectRootDir?: string } & Partial<ZipExtractLimits>,
): number {
  const resolvedTarget = path.resolve(targetDir);
  const boundaryRoot = options?.projectRootDir
    ? path.resolve(options.projectRootDir)
    : resolvedTarget;

  if (options?.projectRootDir) {
    const relTarget = path.relative(boundaryRoot, resolvedTarget);
    resolveSafePathWithinProject(boundaryRoot, relTarget || '.', { allowSelf: true });
  } else {
    fs.mkdirSync(resolvedTarget, { recursive: true });
  }

  const token = crypto.randomBytes(6).toString('hex');
  const stagingDir = path.join(path.dirname(resolvedTarget), `.pm-sync-stage-${token}`);

  try {
    const staged = extractZipBufferToStaging(zipBuffer, stagingDir, options);
    fs.mkdirSync(resolvedTarget, { recursive: true });

    for (const relFile of staged.files) {
      const targetRelFromRoot = path.relative(boundaryRoot, path.join(resolvedTarget, relFile));
      const destPath = resolveSafePathWithinProject(boundaryRoot, targetRelFromRoot);
      const srcPath = path.join(stagingDir, relFile);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }

    return staged.count;
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}
