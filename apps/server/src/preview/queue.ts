import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { desc, eq, inArray } from 'drizzle-orm';
import mime from 'mime-types';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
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

const DEFAULT_IDLE_BROWSER_CLOSE_MS = 15_000;
const DISPOSE_WAIT_MS = 3_000;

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

export interface PreviewJob {
  projectId: string;
  entryFile: string;
}

export interface PreviewQueueLogger {
  info: (obj: Record<string, unknown> | string, msg?: string) => void;
  warn: (obj: Record<string, unknown> | string, msg?: string) => void;
}

export interface PreviewCaptureQueueOptions {
  logger?: PreviewQueueLogger;
  idleBrowserCloseMs?: number;
  captureHandler?: (job: PreviewJob) => Promise<void>;
}

export class PreviewCaptureQueue {
  private readonly queue: PreviewJob[] = [];
  private readonly queuedIds = new Set<string>();
  private readonly inFlightIds = new Set<string>();
  private readonly pendingRequeue = new Map<string, string>();
  private readonly workerPromises = new Set<Promise<void>>();
  private readonly logger?: PreviewQueueLogger;
  private readonly idleBrowserCloseMs: number;
  private readonly captureHandler?: (job: PreviewJob) => Promise<void>;

  private activeWorkers = 0;
  private disposed = false;
  private browser: Browser | null = null;
  private browserLaunchPromise: Promise<Browser> | null = null;
  private idleCloseTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly config: AppConfig,
    options: PreviewCaptureQueueOptions = {},
  ) {
    this.logger = options.logger;
    this.idleBrowserCloseMs = options.idleBrowserCloseMs ?? DEFAULT_IDLE_BROWSER_CLOSE_MS;
    this.captureHandler = options.captureHandler;
  }

  enqueue(projectId: string, entryFile: string): void {
    if (this.disposed) return;

    this.db
      .update(projects)
      .set({ previewStatus: 'queued' })
      .where(eq(projects.id, projectId))
      .run();

    if (this.inFlightIds.has(projectId)) {
      this.pendingRequeue.set(projectId, entryFile);
      return;
    }

    if (this.queuedIds.has(projectId)) {
      // Update entry file of existing queued item
      const existing = this.queue.find((q) => q.projectId === projectId);
      if (existing) existing.entryFile = entryFile;
      return;
    }

    this.queuedIds.add(projectId);
    this.queue.push({ projectId, entryFile });
    this.drain();
  }

  recoverPending(): number {
    if (this.disposed) return 0;

    const pendingRows = this.db
      .select({
        id: projects.id,
        entryFile: projects.entryFile,
        previewStatus: projects.previewStatus,
      })
      .from(projects)
      .where(inArray(projects.previewStatus, ['queued', 'capturing']))
      .orderBy(desc(projects.updatedAt))
      .all();

    if (pendingRows.length === 0) return 0;

    let recovered = 0;
    for (const row of pendingRows) {
      if (row.previewStatus === 'capturing') {
        this.db
          .update(projects)
          .set({ previewStatus: 'queued' })
          .where(eq(projects.id, row.id))
          .run();
      }
      if (this.queuedIds.has(row.id) || this.inFlightIds.has(row.id)) {
        continue;
      }
      this.queuedIds.add(row.id);
      this.queue.push({ projectId: row.id, entryFile: row.entryFile });
      recovered += 1;
    }

    if (recovered > 0) {
      this.logger?.info(
        { count: recovered, concurrency: this.getConcurrency() },
        'Recovered pending preview capture jobs after startup',
      );
      this.drain();
    }

    return recovered;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearIdleTimer();
    this.queue.length = 0;
    this.queuedIds.clear();
    this.pendingRequeue.clear();

    await this.closeBrowser();

    if (this.workerPromises.size > 0) {
      await Promise.race([
        Promise.allSettled(Array.from(this.workerPromises)),
        new Promise<void>((resolve) => {
          const t = setTimeout(resolve, DISPOSE_WAIT_MS);
          t.unref();
        }),
      ]);
    }
  }

  private getConcurrency(): number {
    const raw = this.config.previewConcurrency ?? 3;
    return Math.min(8, Math.max(1, Math.floor(raw)));
  }

  private drain(): void {
    if (this.disposed) return;
    this.clearIdleTimer();

    const concurrency = this.getConcurrency();
    while (this.activeWorkers < concurrency && this.queue.length > 0 && !this.disposed) {
      this.activeWorkers += 1;
      const workerPromise = this.runWorker().finally(() => {
        this.workerPromises.delete(workerPromise);
        this.activeWorkers -= 1;
        if (this.disposed) return;
        if (this.queue.length > 0) {
          this.drain();
        } else if (this.activeWorkers === 0) {
          this.scheduleIdleClose();
        }
      });
      this.workerPromises.add(workerPromise);
    }
  }

  private async runWorker(): Promise<void> {
    while (this.queue.length > 0 && !this.disposed) {
      const job = this.queue.shift()!;
      this.queuedIds.delete(job.projectId);
      this.inFlightIds.add(job.projectId);
      try {
        if (this.captureHandler) {
          await this.captureHandler(job);
        } else {
          await this.captureOne(job);
        }
      } finally {
        this.inFlightIds.delete(job.projectId);
        const requeuedEntry = this.pendingRequeue.get(job.projectId);
        if (requeuedEntry !== undefined) {
          this.pendingRequeue.delete(job.projectId);
          if (!this.disposed && !this.queuedIds.has(job.projectId)) {
            this.queuedIds.add(job.projectId);
            this.queue.push({ projectId: job.projectId, entryFile: requeuedEntry });
          }
        }
      }
    }
  }

  private clearIdleTimer(): void {
    if (this.idleCloseTimer) {
      clearTimeout(this.idleCloseTimer);
      this.idleCloseTimer = null;
    }
  }

  private scheduleIdleClose(): void {
    if (this.disposed || !this.browser) return;
    this.clearIdleTimer();
    this.idleCloseTimer = setTimeout(() => {
      this.idleCloseTimer = null;
      if (this.activeWorkers === 0 && this.queue.length === 0) {
        void this.closeBrowser();
      }
    }, this.idleBrowserCloseMs);
    this.idleCloseTimer.unref();
  }

  private async ensureBrowser(executablePath: string): Promise<Browser> {
    if (this.disposed) {
      throw new Error('Preview queue disposed');
    }
    if (this.browser && this.browser.connected) {
      return this.browser;
    }
    if (this.browserLaunchPromise) {
      const launched = await this.browserLaunchPromise;
      if (this.disposed) {
        throw new Error('Preview queue disposed');
      }
      if (launched.connected) {
        return launched;
      }
    }

    const launchPromise = puppeteer.launch({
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
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
      ],
    });

    this.browserLaunchPromise = launchPromise;
    try {
      const launched = await launchPromise;
      if (this.disposed) {
        await launched.close().catch(() => undefined);
        throw new Error('Preview queue disposed');
      }
      launched.on('disconnected', () => {
        if (this.browser === launched) {
          this.browser = null;
        }
      });
      this.browser = launched;
      return launched;
    } finally {
      if (this.browserLaunchPromise === launchPromise) {
        this.browserLaunchPromise = null;
      }
    }
  }

  private async openPage(executablePath: string): Promise<Page> {
    const browser = await this.ensureBrowser(executablePath);
    try {
      return await browser.newPage();
    } catch (err) {
      if (this.disposed) throw err;
      if (this.browser === browser) {
        this.browser = null;
      }
      await browser.close().catch(() => undefined);
      const freshBrowser = await this.ensureBrowser(executablePath);
      return await freshBrowser.newPage();
    }
  }

  private async closeBrowser(): Promise<void> {
    this.clearIdleTimer();
    const pendingLaunch = this.browserLaunchPromise;
    let target = this.browser;
    this.browser = null;

    if (!target && pendingLaunch) {
      try {
        target = await pendingLaunch;
      } catch {
        target = null;
      }
    }

    if (target) {
      await target.close().catch(() => undefined);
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
    let page: Page | null = null;
    try {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to bind ephemeral preview server');
      }

      page = await this.openPage(executablePath);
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
    } catch (err) {
      if (!this.disposed) {
        this.logger?.warn(
          { projectId: job.projectId, err: err instanceof Error ? err.message : String(err) },
          'Preview capture failed',
        );
        this.markStatus(job.projectId, 'failed');
      }
    } finally {
      if (page) {
        await page.close().catch(() => undefined);
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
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
        res.setHeader('Connection', 'close');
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
        fs.createReadStream(full).pipe(res);
      });
      server.keepAliveTimeout = 0;
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
  }
}
