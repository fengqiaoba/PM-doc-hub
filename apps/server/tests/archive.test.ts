import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createZipBufferFromDir,
  detectEntryHtml,
  extractFilesFromArchiveBuffer,
  writePrototypeFilesToDir,
} from '../src/storage/archive.js';
import { safeJoinWithin, sanitizeRelativePath } from '../src/storage/paths.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-doc-hub-archive-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('storage paths and archive extractor', () => {
  it('blocks path traversal attempts', () => {
    expect(sanitizeRelativePath('../etc/passwd')).toBeNull();
    expect(sanitizeRelativePath('a/../../b.html')).toBeNull();
    expect(sanitizeRelativePath('C:\\Windows\\win.ini')).toBeNull();
    expect(sanitizeRelativePath('nested/index.html')).toBe('nested/index.html');

    const root = makeTempDir();
    expect(safeJoinWithin(root, '../escape.txt')).toBeNull();
    expect(safeJoinWithin(root, 'assets/app.js')).toBe(path.join(root, 'assets', 'app.js'));
  });

  it('strips single root folder, ignores __MACOSX/.DS_Store, and detects entry HTML', async () => {
    const zip = new AdmZip();
    zip.addFile('订单原型包/preview.html', Buffer.from('<h1>Order</h1>'));
    zip.addFile('订单原型包/css/app.css', Buffer.from('body{}'));
    zip.addFile('订单原型包/.DS_Store', Buffer.from('junk'));
    zip.addFile('__MACOSX/订单原型包/._preview.html', Buffer.from('junk'));

    const files = await extractFilesFromArchiveBuffer('order.zip', zip.toBuffer());
    const targetDir = path.join(makeTempDir(), 'out');
    const result = writePrototypeFilesToDir(files, targetDir);

    expect(result.entryFile).toBe('preview.html');
    expect(result.fileCount).toBe(2);
    expect(fs.existsSync(path.join(targetDir, 'preview.html'))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, 'css/app.css'))).toBe(true);
    expect(fs.existsSync(path.join(targetDir, '.DS_Store'))).toBe(false);

    const zippedBack = createZipBufferFromDir(targetDir);
    const reRead = new AdmZip(zippedBack).getEntries().map((e) => e.entryName).sort();
    expect(reRead).toEqual(['css/app.css', 'preview.html']);
  });

  it('rejects zip with traversal entry', async () => {
    const zip = new AdmZip();
    zip.addFile('aa/bb/evil.html', Buffer.from('bad'));
    const rawBuf = Buffer.from(zip.toBuffer());
    // Replace every occurrence of "aa/bb/" with "../../" (same byte length) to simulate a malicious zip
    const needle = Buffer.from('aa/bb/');
    const replacement = Buffer.from('../../');
    let idx = rawBuf.indexOf(needle);
    while (idx !== -1) {
      replacement.copy(rawBuf, idx);
      idx = rawBuf.indexOf(needle, idx + replacement.length);
    }
    await expect(extractFilesFromArchiveBuffer('evil.zip', rawBuf)).rejects.toThrow(/不安全/);
  });

  it('prefers index.html over preview.html over nested html', () => {
    expect(detectEntryHtml(['sub/index.html', 'preview.html', 'index.html'])).toBe('index.html');
    expect(detectEntryHtml(['sub/index.html', 'preview.html'])).toBe('preview.html');
    expect(detectEntryHtml(['a/b/page.html', 'c/index.html'])).toBe('c/index.html');
  });
});
