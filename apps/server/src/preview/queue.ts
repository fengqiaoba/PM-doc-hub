import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import mime from 'mime-types';
import puppeteer from 'puppeteer-core';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { projects } from '../db/schema.js';
import { getPreviewFilePath, getProjectCurrentDir, safeJoinWithin } from '../storage/paths.js';

const CANDIDATE_CHROME_PATHS = [
  // macOS
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  // Linux
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];

export function resolveChromeExecutable(configuredPath: string | null): string | null {
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  for (const candidate of CANDIDATE_CHROME_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

interface PreviewJob {
  projectId: string;
  entryFile: string;
}

export class PreviewCaptureQueue {
  private readonly queue: PreviewJob[] = [];
  private readonly queuedIds = new Set<string>();
  private running = false;
  private disposed = false;

  constructor(
    private readonly db: AppDatabase,
    private readonly config: AppConfig,
  ) {}

  enqueue(projectId: string, entryFile: string): void {
    if (this.disposed) return;

    this.db
      .update(projects)
      .set({ previewStatus: 'queued' })
      .where(eq(projects.id, projectId))
      .run();

    if (this.queuedIds.has(projectId)) {
      // Update entry file of existing queued item
      const existing = this.queue.find((q) => q.projectId === projectId);
      if (existing) existing.entryFile = entryFile;
      return;
    }

    this.queuedIds.add(projectId);
    this.queue.push({ projectId, entryFile });
    void this.drain();
  }

  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.queuedIds.clear();
  }

  private async drain(): Promise<void> {
    if (this.running || this.disposed) return;
    this.running = true;
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const job = this.queue.shift()!;
        this.queuedIds.delete(job.projectId);
        await this.captureOne(job);
      }
    } finally {
      this.running = false;
    }
  }

  private async captureOne(job: PreviewJob): Promise<void> {
    const executablePath = resolveChromeExecutable(this.config.chromePath);
    if (!executablePath || this.config.nodeEnv === 'test') {
      this.markStatus(job.projectId, 'failed');
      return;
    }

    const currentDir = getProjectCurrentDir(this.config.dataDir, job.projectId);
    const entryFull = safeJoinWithin(currentDir, job.entryFile);
    if (!entryFull || !fs.existsSync(entryFull)) {
      this.markStatus(job.projectId, 'failed');
      return;
    }

    this.markStatus(job.projectId, 'capturing');

    const server = await this.startEphemeralServer(currentDir);
    let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
    try {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to bind ephemeral preview server');
      }

      browser = await puppeteer.launch({
        executablePath,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions',
          '--no-first-run',
          '--font-render-hinting=none',
        ],
      });

      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
      await page.setRequestInterception(true);

      const allowedOrigin = `http://127.0.0.1:${address.port}`;
      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith(allowedOrigin) || url.startsWith('data:') || url.startsWith('blob:')) {
          void req.continue();
        } else {
          // Abort external resources so slow CDNs/Keep-Alive connections never stall screenshots
          void req.abort();
        }
      });

      const encodedEntry = job.entryFile
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const targetUrl = `${allowedOrigin}/${encodedEntry}`;

      await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: this.config.previewTimeoutMs,
      });
      await new Promise((resolve) => setTimeout(resolve, 450));

      const outputPath = getPreviewFilePath(this.config.dataDir, job.projectId);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      await page.screenshot({
        path: outputPath,
        type: 'webp',
        quality: 82,
        clip: { x: 0, y: 0, width: 1280, height: 800 },
      });

      if (!this.disposed) {
        this.db
          .update(projects)
          .set({
            previewStatus: 'ready',
            previewUpdatedAt: new Date().toISOString(),
          })
          .where(eq(projects.id, job.projectId))
          .run();
      }
    } catch {
      this.markStatus(job.projectId, 'failed');
    } finally {
      if (browser) {
        await browser.close().catch(() => undefined);
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  private markStatus(projectId: string, status: 'capturing' | 'failed'): void {
    if (this.disposed) return;
    try {
      this.db
        .update(projects)
        .set({ previewStatus: status })
        .where(eq(projects.id, projectId))
        .run();
    } catch {
      // ignore if db closed
    }
  }

  private startEphemeralServer(rootDir: string): Promise<http.Server> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const rawUrl = (req.url || '/').split('?')[0]!;
        let decoded: string;
        try {
          decoded = decodeURIComponent(rawUrl);
        } catch {
          res.statusCode = 400;
          res.end();
          return;
        }
        const rel = decoded.replace(/^\/+/, '') || 'index.html';
        const full = safeJoinWithin(rootDir, rel);
        if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
          res.statusCode = 404;
          res.end();
          return;
        }
        const contentType = mime.lookup(full) || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Connection', 'close');
        fs.createReadStream(full).pipe(res);
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
  }
}
