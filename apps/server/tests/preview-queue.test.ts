import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase, type DatabaseContext } from '../src/db/index.js';
import { runMigrationsAndSeed } from '../src/db/migrate.js';
import { projects, users } from '../src/db/schema.js';
import { PreviewCaptureQueue, type PreviewJob } from '../src/preview/queue.js';
import { ensureDataDirectories } from '../src/storage/paths.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('PreviewCaptureQueue', () => {
  let tmpDir: string;
  let config: AppConfig;
  let dbCtx: DatabaseContext;
  let ownerId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-doc-hub-preview-'));
    config = loadConfig({
      nodeEnv: 'test',
      dataDir: tmpDir,
      previewConcurrency: 3,
    });
    ensureDataDirectories(config.dataDir);
    dbCtx = openDatabase(config.dataDir);
    await runMigrationsAndSeed(dbCtx.sqlite, dbCtx.db, config);
    const admin = dbCtx.db.select({ id: users.id }).from(users).get();
    ownerId = admin!.id;
  });

  afterEach(() => {
    dbCtx.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function insertProject(id: string, previewStatus: string, updatedAt: string, entryFile = 'index.html'): void {
    dbCtx.db
      .insert(projects)
      .values({
        id,
        ownerId,
        name: `Project ${id}`,
        entryFile,
        previewStatus,
        shareCode: `share-${id}`,
        createdAt: updatedAt,
        updatedAt,
      })
      .run();
  }

  it('recovers queued and capturing projects in updatedAt descending order', async () => {
    insertProject('p-old-queued', 'queued', '2026-12-04T07:20:01.000Z');
    insertProject('p-mid-capturing', 'capturing', '2026-12-04T07:20:02.000Z', 'home.html');
    insertProject('p-new-queued', 'queued', '2026-12-04T07:20:03.000Z');
    insertProject('p-ready', 'ready', '2026-12-04T07:20:04.000Z');
    insertProject('p-failed', 'failed', '2026-12-04T07:20:05.000Z');

    const started: PreviewJob[] = [];
    const serialConfig: AppConfig = { ...config, previewConcurrency: 1 };
    const queue = new PreviewCaptureQueue(dbCtx.db, serialConfig, {
      captureHandler: async (job) => {
        started.push(job);
        await delay(10);
      },
    });

    const recovered = queue.recoverPending();
    expect(recovered).toBe(3);

    // Capturing row should have been reset to queued immediately upon recovery
    const midRow = dbCtx.db
      .select({ previewStatus: projects.previewStatus })
      .from(projects)
      .where(eq(projects.id, 'p-mid-capturing'))
      .get();
    expect(midRow?.previewStatus).toBe('queued');

    await delay(80);
    await queue.dispose();

    expect(started).toEqual([
      { projectId: 'p-new-queued', entryFile: 'index.html' },
      { projectId: 'p-mid-capturing', entryFile: 'home.html' },
      { projectId: 'p-old-queued', entryFile: 'index.html' },
    ]);
  });

  it('runs multiple capture jobs concurrently up to previewConcurrency', async () => {
    for (let i = 1; i <= 6; i += 1) {
      insertProject(`p-${i}`, 'idle', `2026-12-04T07:20:0${i}.000Z`);
    }

    let inFlight = 0;
    let maxInFlight = 0;
    const completed: string[] = [];

    const queue = new PreviewCaptureQueue(dbCtx.db, config, {
      captureHandler: async (job) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await delay(30);
        completed.push(job.projectId);
        inFlight -= 1;
      },
    });

    for (let i = 1; i <= 6; i += 1) {
      queue.enqueue(`p-${i}`, 'index.html');
    }

    await delay(150);
    await queue.dispose();

    expect(completed).toHaveLength(6);
    expect(maxInFlight).toBe(3);
  });

  it('re-queues an in-flight project without overlapping captures on the same project', async () => {
    insertProject('p-race', 'idle', '2026-12-04T07:20:01.000Z');

    const runs: Array<{ entryFile: string; overlapping: boolean }> = [];
    let runningForProject = false;
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const queue = new PreviewCaptureQueue(dbCtx.db, config, {
      captureHandler: async (job) => {
        const overlapping = runningForProject;
        runningForProject = true;
        runs.push({ entryFile: job.entryFile, overlapping });
        if (runs.length === 1) {
          await firstBlocked;
        } else {
          await delay(10);
        }
        runningForProject = false;
      },
    });

    queue.enqueue('p-race', 'v1.html');
    await delay(15);
    expect(runs).toHaveLength(1);

    // Enqueue twice while first capture is still running; latest entryFile should win
    queue.enqueue('p-race', 'v2.html');
    queue.enqueue('p-race', 'v3.html');

    releaseFirst();
    await delay(60);
    await queue.dispose();

    expect(runs).toEqual([
      { entryFile: 'v1.html', overlapping: false },
      { entryFile: 'v3.html', overlapping: false },
    ]);
  });
});
