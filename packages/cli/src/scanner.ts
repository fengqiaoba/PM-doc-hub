import fs from 'node:fs';
import path from 'node:path';

export interface ScannedProject {
  syncKey: string;
  name: string;
  groupPath: string[];
  projectDir: string;
  prototypePath: string;
  prototypeType: 'dir' | 'file';
  prototypeVersion: string;
  prdFile: string | null;
  prdVersion: string;
  changelogFile: string | null;
  changelogVersion: string;
}

const DEFAULT_IGNORES = new Set([
  'node_modules',
  '.git',
  '.svn',
  '__MACOSX',
  '.DS_Store',
  '.idea',
  '.vscode',
]);

const PROTO_DIR_HINTS = /^(原型|html原型|交互原型|高保真原型|prototype|prototypes|html|web|preview)$/i;
const CHANGELOG_HINTS = /(迭代|变更|更新|日志|changelog|history|release)/i;
const PRD_HINTS = /(需求|prd|产品说明|规格|设计文档|readme|spec)/i;

export function extractVersionFromText(text: string): string {
  const match = text.match(/(?:^|[\s_\-([])(v\d+(?:\.\d+){0,2})/i);
  if (match && match[1]) {
    return match[1].toLowerCase();
  }
  return '';
}

function hasDirectHtml(dir: string): boolean {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.some((e) => e.isFile() && /\.html?$/i.test(e.name));
}

function findPrototypeInside(dir: string): { path: string; type: 'dir' | 'file' } | null {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  // 1. Named prototype subdirectory containing HTML
  for (const e of entries) {
    if (e.isDirectory() && PROTO_DIR_HINTS.test(e.name)) {
      const sub = path.join(dir, e.name);
      if (hasDirectHtml(sub)) {
        return { path: sub, type: 'dir' };
      }
    }
  }

  // 2. Direct HTML files in this directory
  const htmlFiles = entries.filter((e) => e.isFile() && /\.html?$/i.test(e.name));
  if (htmlFiles.length > 0) {
    // If directory also has css/js/assets subdirectories or multiple HTML files, package the whole dir
    const hasAssets = entries.some(
      (e) => e.isDirectory() && !DEFAULT_IGNORES.has(e.name) && !PROTO_DIR_HINTS.test(e.name),
    );
    if (htmlFiles.length > 1 || hasAssets) {
      return { path: dir, type: 'dir' };
    }
    return { path: path.join(dir, htmlFiles[0]!.name), type: 'file' };
  }

  // 3. Direct ZIP / RAR archive
  const archive = entries.find((e) => e.isFile() && /\.(zip|rar)$/i.test(e.name));
  if (archive) {
    return { path: path.join(dir, archive.name), type: 'file' };
  }

  return null;
}

function detectMarkdownDocs(dir: string): {
  prdFile: string | null;
  changelogFile: string | null;
} {
  const mdFiles: string[] = [];
  const collectMd = (target: string, depth: number) => {
    const entries = fs.readdirSync(target, { withFileTypes: true });
    for (const e of entries) {
      if (DEFAULT_IGNORES.has(e.name)) continue;
      const full = path.join(target, e.name);
      if (e.isFile() && /\.(md|markdown)$/i.test(e.name)) {
        mdFiles.push(full);
      } else if (e.isDirectory() && depth === 0 && /^(文档|docs|doc|需求|prd)$/i.test(e.name)) {
        collectMd(full, depth + 1);
      }
    }
  };
  collectMd(dir, 0);

  let prdFile: string | null = null;
  let changelogFile: string | null = null;

  for (const file of mdFiles) {
    const base = path.basename(file);
    if (!changelogFile && CHANGELOG_HINTS.test(base)) {
      changelogFile = file;
    } else if (!prdFile && PRD_HINTS.test(base)) {
      prdFile = file;
    }
  }

  if (!prdFile) {
    const remaining = mdFiles.find((f) => f !== changelogFile);
    if (remaining) prdFile = remaining;
  }

  return { prdFile, changelogFile };
}

export function scanLocalProjects(rootDir: string, extraIgnores: string[] = []): ScannedProject[] {
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`扫描目录不存在: ${resolvedRoot}`);
  }

  const ignoreSet = new Set([...DEFAULT_IGNORES, ...extraIgnores]);
  const results: ScannedProject[] = [];

  const walk = (currentDir: string, relSegments: string[]) => {
    const proto = findPrototypeInside(currentDir);
    if (proto && relSegments.length > 0) {
      const { prdFile, changelogFile } = detectMarkdownDocs(currentDir);
      const projectName = relSegments[relSegments.length - 1]!;
      const groupPath = relSegments.slice(0, -1);
      const syncKey = relSegments.join('/');

      const folderVersion = extractVersionFromText(projectName);
      const protoVersion =
        extractVersionFromText(path.basename(proto.path)) || folderVersion || 'v1.0';
      const prdVersion = prdFile
        ? extractVersionFromText(path.basename(prdFile)) || folderVersion || 'v1.0'
        : '';
      const changelogVersion = changelogFile
        ? extractVersionFromText(path.basename(changelogFile)) || folderVersion || 'v1.0'
        : '';

      results.push({
        syncKey,
        name: projectName,
        groupPath,
        projectDir: currentDir,
        prototypePath: proto.path,
        prototypeType: proto.type,
        prototypeVersion: protoVersion,
        prdFile,
        prdVersion,
        changelogFile,
        changelogVersion,
      });
      return;
    }

    const entries = fs
      .readdirSync(currentDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || ignoreSet.has(entry.name)) continue;
      walk(path.join(currentDir, entry.name), [...relSegments, entry.name]);
    }
  };

  walk(resolvedRoot, []);
  return results;
}
