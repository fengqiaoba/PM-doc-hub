import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { packagePrototypeForUpload, sha256Buffer } from './archiver.js';
import { DEFAULT_IGNORE_DIRS } from './config.js';
import { extractVersionFromText } from './scanner.js';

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

function readDocAsset(projectDir: string, relPath: string | null): CollectedDocAsset | null {
  if (!relPath) return null;
  const absPath = path.resolve(projectDir, relPath);
  assertFileDownloadedFromIcloud(absPath);
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    return null;
  }
  const buffer = fs.readFileSync(absPath);
  const fileName = path.basename(absPath);
  return {
    absPath,
    fileName,
    buffer,
    hash: sha256Buffer(buffer),
    detectedVersion: extractVersionFromText(fileName),
  };
}

export function collectProjectAssets(
  projectDir: string,
  manifest: ProjectManifest,
): CollectedProjectAssets {
  const absProto = path.resolve(projectDir, manifest.prototype);
  assertFileDownloadedFromIcloud(absProto);
  if (!fs.existsSync(absProto)) {
    throw new Error(`找不到原型路径: ${manifest.prototype} (${absProto})`);
  }

  const stat = fs.statSync(absProto);
  const kind: 'dir' | 'file' = stat.isDirectory() ? 'dir' : 'file';
  const packed = packagePrototypeForUpload(absProto, kind);

  return {
    prototype: {
      absPath: absProto,
      kind,
      fileName: packed.fileName,
      mimeType: packed.mimeType,
      buffer: packed.buffer,
      hash: packed.contentHash,
    },
    requirements: readDocAsset(projectDir, manifest.requirements),
    iteration: readDocAsset(projectDir, manifest.iteration),
  };
}
