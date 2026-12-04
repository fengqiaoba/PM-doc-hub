import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

const SKIP_ENTRIES = new Set(['.DS_Store', 'Thumbs.db', '__MACOSX', '.git', 'node_modules']);

export function packagePrototypeForUpload(
  prototypePath: string,
  prototypeType: 'dir' | 'file',
): { fileName: string; buffer: Buffer; mimeType: string } {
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
    return { fileName, buffer, mimeType };
  }

  const zip = new AdmZip();
  const walk = (dir: string, prefix: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (SKIP_ENTRIES.has(entry.name) || entry.name.startsWith('._')) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        // Avoid packing markdown docs inside prototype zip when dir is project root
        if (!prefix && /\.(md|markdown)$/i.test(entry.name)) continue;
        zip.addFile(rel, fs.readFileSync(full));
      }
    }
  };

  walk(prototypePath, '');
  return {
    fileName: `${path.basename(prototypePath)}.zip`,
    buffer: zip.toBuffer(),
    mimeType: 'application/zip',
  };
}
