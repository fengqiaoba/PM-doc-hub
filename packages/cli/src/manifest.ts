import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isIcloudPlaceholderName, packagePrototypeForUpload, sha256Buffer } from './archiver.js';
import { DEFAULT_IGNORE_DIRS } from './config.js';

export const MANIFEST_FILENAME = '.pm-sync.json';

export interface ProjectManifest {
  version: 1;
  syncKey: string;
  name: string;
  groupPathMode: 'auto' | 'manual';
  groupPath?: string[];
  prototype: string;
  requirements: string | null;
  iteration: string | null;
  versions: {
    prototype: string;
    requirements?: string;
    iteration?: string;
  };
  targets: Record<string, { projectId: string }>;
}

export interface CollectedPrototypeAsset {
  absPath: string;
  relPath: string;
  autoResolvedFrom: string | null;
  detectedVersion: string;
  kind: 'file' | 'dir';
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  hash: string;
}

export interface CollectedDocAsset {
  absPath: string;
  fileName: string;
  buffer: Buffer;
  hash: string;
  detectedVersion: string;
}

export interface CollectedProjectAssets {
  prototype: CollectedPrototypeAsset;
  requirements: CollectedDocAsset | null;
  iteration: CollectedDocAsset | null;
}

export function generateSyncKey(): string {
  return `proj_${crypto.randomBytes(4).toString('hex')}`;
}

export function extractRevisionFromFileName(fileName: string): string {
  const stem = fileName.replace(/\.(html?|zip|rar|md|markdown)$/i, '');
  const match = stem.match(/(?:[-_\s(（]|^)([RVDrvd]\d+(?:\.\d+){0,3})(?=[)）\s]|$)/);
  return match?.[1] ?? '';
}

function splitHtmlPrefixAndVersion(fileName: string): { prefix: string; version: string } | null {
  if (!/\.html?$/i.test(fileName)) return null;
  const stem = fileName.replace(/\.html?$/i, '');
  const match = stem.match(/^(.*?)[-_\s]([RVrv]\d+(?:\.\d+){0,3})$/);
  if (!match || !match[1] || !match[2]) return null;
  return { prefix: match[1].trim(), version: match[2] };
}

function parseVersionTuple(ver: string): number[] | null {
  const m = ver.match(/^[A-Za-z]?(\d+(?:\.\d+){0,3})$/);
  if (!m || !m[1]) return null;
  return m[1].split('.').map((n) => Number(n));
}

export function compareRevisionStrings(a: string, b: string): number {
  const ta = parseVersionTuple(a);
  const tb = parseVersionTuple(b);
  if (!ta || !tb) return a.localeCompare(b);
  const len = Math.max(ta.length, tb.length);
  for (let i = 0; i < len; i += 1) {
    const va = ta[i] ?? 0;
    const vb = tb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export function extractDocHeaderVersion(content: string, kind: 'prd' | 'changelog'): string {
  const header = content.split(/\r?\n/).slice(0, 18).join('\n');
  if (kind === 'prd') {
    const match = header.match(
      /(?:文档修订|需求修订|当前文档修订|当前需求修订)\s*[：:]\s*([A-Za-z]?\d+(?:\.\d+){0,3})/,
    );
    return match?.[1] ?? '';
  }
  const match = header.match(
    /(?:修订号|当前修订|迭代修订|修订)\s*[：:]\s*([A-Za-z]?\d+(?:\.\d+){0,3})/,
  );
  return match?.[1] ?? '';
}

export function loadManifest(projectDir: string): ProjectManifest {
  const manifestPath = path.join(path.resolve(projectDir), MANIFEST_FILENAME);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`目录中未找到 ${MANIFEST_FILENAME}，请先运行 pm-sync init`);
  }
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<ProjectManifest>;
  if (!parsed.syncKey || !parsed.name || !parsed.prototype) {
    throw new Error(`${manifestPath} 缺少必填字段 (syncKey / name / prototype)`);
  }
  return {
    version: 1,
    syncKey: parsed.syncKey,
    name: parsed.name,
    groupPathMode: parsed.groupPathMode === 'manual' ? 'manual' : 'auto',
    ...(parsed.groupPath ? { groupPath: parsed.groupPath } : {}),
    prototype: parsed.prototype,
    requirements: parsed.requirements ?? null,
    iteration: parsed.iteration ?? null,
    versions: {
      prototype: parsed.versions?.prototype || 'v1.0',
      ...(parsed.versions?.requirements !== undefined
        ? { requirements: parsed.versions.requirements }
        : {}),
      ...(parsed.versions?.iteration !== undefined
        ? { iteration: parsed.versions.iteration }
        : {}),
    },
    targets: parsed.targets ?? {},
  };
}

export function saveManifest(projectDir: string, manifest: ProjectManifest): string {
  const manifestPath = path.join(path.resolve(projectDir), MANIFEST_FILENAME);
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifestPath;
}

export function resolveEffectiveGroupPath(
  projectDir: string,
  manifest: ProjectManifest,
  workspaceRoot: string | null,
): string[] {
  if (manifest.groupPathMode === 'manual' && Array.isArray(manifest.groupPath)) {
    return manifest.groupPath.map((s) => s.trim()).filter(Boolean);
  }
  if (!workspaceRoot) return [];

  const absProject = path.resolve(projectDir);
  const absRoot = path.resolve(workspaceRoot);
  const rel = path.relative(absRoot, absProject);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return [];
  }
  const segments = rel.split(path.sep).filter(Boolean);
  // Drop the leaf project directory name; parent directories form the group tree
  return segments.slice(0, -1);
}

export function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function discoverManifestDirs(rootDir: string, extraIgnores: string[] = []): string[] {
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`目录不存在: ${resolvedRoot}`);
  }

  const ignoreSet = new Set([...DEFAULT_IGNORE_DIRS, ...extraIgnores]);
  const found: string[] = [];

  const walk = (dir: string) => {
    const manifestPath = path.join(dir, MANIFEST_FILENAME);
    if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
      found.push(dir);
      return;
    }

    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || ignoreSet.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    }
  };

  walk(resolvedRoot);
  return found;
}

function assertFileDownloadedFromIcloud(targetPath: string): void {
  if (fs.existsSync(targetPath)) return;
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const placeholder = path.join(dir, `.${base}.icloud`);
  if (fs.existsSync(placeholder)) {
    throw new Error(`文件尚未从 iCloud 下载完成: ${targetPath}（请先在 Finder 中点击下载）`);
  }
}

function formatRelativePosix(projectDir: string, absPath: string): string {
  const rel = path.relative(path.resolve(projectDir), absPath).replace(/\\/g, '/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function resolvePrototypeEntry(
  projectDir: string,
  configuredRel: string,
): { absPath: string; relPath: string; autoResolvedFrom: string | null } {
  const configuredAbs = path.resolve(projectDir, configuredRel);
  assertFileDownloadedFromIcloud(configuredAbs);

  const isHtmlConfigured = /\.html?$/i.test(configuredRel);
  const parentDir = path.dirname(configuredAbs);
  const configuredBase = path.basename(configuredAbs);
  const parsedCurrent = splitHtmlPrefixAndVersion(configuredBase);

  // Case 1: Configured HTML still exists -> check only for a strictly newer revision with identical prefix
  if (fs.existsSync(configuredAbs)) {
    if (isHtmlConfigured && parsedCurrent && fs.existsSync(parentDir)) {
      const siblings = fs
        .readdirSync(parentDir, { withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.startsWith('.') && !isIcloudPlaceholderName(e.name));
      let bestName: string | null = null;
      let bestVer = parsedCurrent.version;
      for (const s of siblings) {
        const parsed = splitHtmlPrefixAndVersion(s.name);
        if (!parsed || parsed.prefix !== parsedCurrent.prefix) continue;
        if (compareRevisionStrings(parsed.version, bestVer) > 0) {
          bestVer = parsed.version;
          bestName = s.name;
        }
      }
      if (bestName) {
        const nextAbs = path.join(parentDir, bestName);
        return {
          absPath: nextAbs,
          relPath: formatRelativePosix(projectDir, nextAbs),
          autoResolvedFrom: configuredRel,
        };
      }
    }
    return { absPath: configuredAbs, relPath: configuredRel, autoResolvedFrom: null };
  }

  // Case 2: Configured HTML was replaced by a renamed new-revision HTML in the same directory
  if (isHtmlConfigured && fs.existsSync(parentDir) && fs.statSync(parentDir).isDirectory()) {
    const htmlCandidates = fs
      .readdirSync(parentDir, { withFileTypes: true })
      .filter(
        (e) =>
          e.isFile() &&
          !e.name.startsWith('.') &&
          !isIcloudPlaceholderName(e.name) &&
          /\.html?$/i.test(e.name),
      )
      .map((e) => {
        const full = path.join(parentDir, e.name);
        const parsed = splitHtmlPrefixAndVersion(e.name);
        const samePrefix = Boolean(parsedCurrent && parsed && parsed.prefix === parsedCurrent.prefix);
        return {
          name: e.name,
          full,
          parsed,
          samePrefix,
          mtimeMs: fs.statSync(full).mtimeMs,
        };
      });

    if (htmlCandidates.length === 1) {
      const chosen = htmlCandidates[0]!;
      return {
        absPath: chosen.full,
        relPath: formatRelativePosix(projectDir, chosen.full),
        autoResolvedFrom: configuredRel,
      };
    }

    const prefixMatches = htmlCandidates.filter((c) => c.samePrefix);
    if (prefixMatches.length > 0) {
      prefixMatches.sort((a, b) => {
        if (a.parsed && b.parsed) {
          const cmp = compareRevisionStrings(b.parsed.version, a.parsed.version);
          if (cmp !== 0) return cmp;
        }
        return b.mtimeMs - a.mtimeMs;
      });
      const chosen = prefixMatches[0]!;
      return {
        absPath: chosen.full,
        relPath: formatRelativePosix(projectDir, chosen.full),
        autoResolvedFrom: configuredRel,
      };
    }
  }

  throw new Error(`找不到原型路径: ${configuredRel} (${configuredAbs})`);
}

function readDocAsset(
  projectDir: string,
  relPath: string | null,
  kind: 'prd' | 'changelog',
): CollectedDocAsset | null {
  if (!relPath) return null;
  const absPath = path.resolve(projectDir, relPath);
  assertFileDownloadedFromIcloud(absPath);
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    return null;
  }
  const buffer = fs.readFileSync(absPath);
  const fileName = path.basename(absPath);
  const text = buffer.toString('utf8');
  const detectedVersion =
    extractDocHeaderVersion(text, kind) || extractRevisionFromFileName(fileName);
  return {
    absPath,
    fileName,
    buffer,
    hash: sha256Buffer(buffer),
    detectedVersion,
  };
}

export function collectProjectAssets(
  projectDir: string,
  manifest: ProjectManifest,
): CollectedProjectAssets {
  const resolvedProto = resolvePrototypeEntry(projectDir, manifest.prototype);
  const stat = fs.statSync(resolvedProto.absPath);
  const kind: 'dir' | 'file' = stat.isDirectory() ? 'dir' : 'file';
  const packed = packagePrototypeForUpload(resolvedProto.absPath, kind);

  return {
    prototype: {
      absPath: resolvedProto.absPath,
      relPath: resolvedProto.relPath,
      autoResolvedFrom: resolvedProto.autoResolvedFrom,
      detectedVersion: extractRevisionFromFileName(path.basename(resolvedProto.absPath)),
      kind,
      fileName: packed.fileName,
      mimeType: packed.mimeType,
      buffer: packed.buffer,
      hash: packed.contentHash,
    },
    requirements: readDocAsset(projectDir, manifest.requirements, 'prd'),
    iteration: readDocAsset(projectDir, manifest.iteration, 'changelog'),
  };
}
