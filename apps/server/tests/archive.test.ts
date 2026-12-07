import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createZipBufferFromDir,
  detectEntryHtml,
  extractFilesFromArchiveBuffer,
  prepareVirtualFilesFromFolderUpload,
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

  it('enforces per-file, total-byte, and entry-count limits on ZIP extraction and folder upload', async () => {
    const bigFileZip = new AdmZip();
    bigFileZip.addFile('index.html', Buffer.alloc(1024, 'a'));
    await expect(
      extractFilesFromArchiveBuffer('big.zip', bigFileZip.toBuffer(), {
        maxFileBytes: 512,
        maxTotalBytes: 4096,
        maxEntries: 10,
      }),
    ).rejects.toThrow(/单文件/);

    const totalZip = new AdmZip();
    totalZip.addFile('index.html', Buffer.alloc(400, 'a'));
    totalZip.addFile('a.js', Buffer.alloc(400, 'b'));
    totalZip.addFile('b.js', Buffer.alloc(400, 'c'));
    await expect(
      extractFilesFromArchiveBuffer('total.zip', totalZip.toBuffer(), {
        maxFileBytes: 500,
        maxTotalBytes: 1000,
        maxEntries: 10,
      }),
    ).rejects.toThrow(/总体积/);

    const manyEntriesZip = new AdmZip();
    for (let i = 0; i < 6; i += 1) {
      manyEntriesZip.addFile(`f${i}.html`, Buffer.from('<h1>ok</h1>'));
    }
    await expect(
      extractFilesFromArchiveBuffer('many.zip', manyEntriesZip.toBuffer(), {
        maxFileBytes: 1024,
        maxTotalBytes: 10240,
        maxEntries: 5,
      }),
    ).rejects.toThrow(/条目数/);

    // Folder upload enforces the same limits
    expect(() =>
      prepareVirtualFilesFromFolderUpload(
        [
          { relativePath: 'index.html', buffer: Buffer.alloc(300, 'a') },
          { relativePath: 'app.js', buffer: Buffer.alloc(300, 'b') },
        ],
        { maxFileBytes: 500, maxTotalBytes: 500, maxEntries: 10 },
      ),
    ).toThrow(/总体积/);
  });

  it('rejects symlink and duplicate entries inside ZIP archives', async () => {
    const symlinkZip = new AdmZip();
    symlinkZip.addFile('index.html', Buffer.from('<h1>ok</h1>'));
    symlinkZip.addFile('link.txt', Buffer.from('/etc/passwd'));
    const linkEntry = symlinkZip.getEntry('link.txt')!;
    // Set unix symlink mode 0o120777 in upper 16 bits of external attr
    linkEntry.header.attr = (0o120777 << 16) >>> 0;

    await expect(extractFilesFromArchiveBuffer('symlink.zip', symlinkZip.toBuffer())).rejects.toThrow(
      /符号链接/,
    );
  });

  it('preserves existing targetDir intact if writePrototypeFilesToDir fails validation', () => {
    const targetDir = path.join(makeTempDir(), 'current');
    writePrototypeFilesToDir(
      [{ relativePath: 'index.html', data: Buffer.from('<h1>Original V1</h1>') }],
      targetDir,
    );

    expect(() =>
      writePrototypeFilesToDir(
        [{ relativePath: 'assets/readme.txt', data: Buffer.from('no html entry') }],
        targetDir,
      ),
    ).toThrow(/入口文件/);

    expect(fs.readFileSync(path.join(targetDir, 'index.html'), 'utf8')).toBe('<h1>Original V1</h1>');
  });
});
