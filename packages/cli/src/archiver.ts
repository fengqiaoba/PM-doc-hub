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

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function isIcloudPlaceholderName(name: string): boolean {
  return name.startsWith('.') && name.endsWith('.icloud');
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

export function extractZipBufferSafely(zipBuffer: Buffer, targetDir: string): number {
  const zip = new AdmZip(zipBuffer);
  const resolvedTarget = path.resolve(targetDir);
  fs.mkdirSync(resolvedTarget, { recursive: true });

  let count = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const rawName = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawName || rawName.startsWith('__MACOSX/') || path.basename(rawName) === '.DS_Store') {
      continue;
    }
    const outPath = path.resolve(resolvedTarget, rawName);
    if (!outPath.startsWith(`${resolvedTarget}${path.sep}`) && outPath !== resolvedTarget) {
      throw new Error(`压缩包包含非法越界路径: ${rawName}`);
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, entry.getData());
    count += 1;
  }

  return count;
}
