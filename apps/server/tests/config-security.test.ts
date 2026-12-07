import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';
import { runMigrationsAndSeed } from '../src/db/migrate.js';
import { ensureDataDirectories } from '../src/storage/paths.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-doc-hub-cfg-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const STRONG_JWT = 'prod_jwt_secret_9a8f7e6d5c4b3a291827364554637281';
const STRONG_AES = 'prod_aes_secret_1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e';

describe('production configuration & initialization security', () => {
  it('rejects missing, short, or placeholder secrets in production mode', () => {
    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: '',
        encryptionKey: STRONG_AES,
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: 'please-change-jwt-secret-in-production-32chars',
        encryptionKey: STRONG_AES,
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: STRONG_JWT,
        encryptionKey: 'short-key',
      }),
    ).toThrow(/ENCRYPTION_KEY/);

    expect(() =>
      loadConfig({
        nodeEnv: 'production',
        jwtSecret: STRONG_JWT,
        encryptionKey: 'pm-doc-hub-dev-aes-secret-change-in-production-32chars',
      }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it('requires independent strong INIT_ADMIN_PASSWORD on first production DB init, but boots existing DB without it', async () => {
    const dataDir = makeTempDir();
    ensureDataDirectories(dataDir);

    // 1. Fresh DB without INIT_ADMIN_PASSWORD fails in production
    const cfgNoPwd = loadConfig({
      nodeEnv: 'production',
      dataDir,
      jwtSecret: STRONG_JWT,
      encryptionKey: STRONG_AES,
      initAdminPassword: '',
    });
    const dbCtx1 = openDatabase(dataDir);
    try {
      await expect(runMigrationsAndSeed(dbCtx1.sqlite, dbCtx1.db, cfgNoPwd)).rejects.toThrow(
        /INIT_ADMIN_PASSWORD/,
      );
    } finally {
      dbCtx1.sqlite.close();
    }

    // 2. Fresh DB with public default password Admin@123456 fails in production
    const cfgDefaultPwd = loadConfig({
      nodeEnv: 'production',
      dataDir,
      jwtSecret: STRONG_JWT,
      encryptionKey: STRONG_AES,
      initAdminPassword: 'Admin@123456',
    });
    const dbCtx2 = openDatabase(dataDir);
    try {
      await expect(runMigrationsAndSeed(dbCtx2.sqlite, dbCtx2.db, cfgDefaultPwd)).rejects.toThrow(
        /INIT_ADMIN_PASSWORD/,
      );
    } finally {
      dbCtx2.sqlite.close();
    }

    // 3. Fresh DB with independent strong password succeeds
    const cfgValid = loadConfig({
      nodeEnv: 'production',
      dataDir,
      jwtSecret: STRONG_JWT,
      encryptionKey: STRONG_AES,
      initAdminPassword: 'UniqueProd!Pass2026',
    });
    const dbCtx3 = openDatabase(dataDir);
    try {
      await expect(runMigrationsAndSeed(dbCtx3.sqlite, dbCtx3.db, cfgValid)).resolves.toBeUndefined();
    } finally {
      dbCtx3.sqlite.close();
    }

    // 4. Existing initialized DB starts cleanly in production even if INIT_ADMIN_PASSWORD is empty
    const dbCtx4 = openDatabase(dataDir);
    try {
      await expect(runMigrationsAndSeed(dbCtx4.sqlite, dbCtx4.db, cfgNoPwd)).resolves.toBeUndefined();
    } finally {
      dbCtx4.sqlite.close();
    }
  });

  it('keeps dev/test defaults functional when not in production', () => {
    const devCfg = loadConfig({ nodeEnv: 'development' });
    expect(devCfg.isProduction).toBe(false);
    expect(devCfg.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(devCfg.initAdminPassword).toBeTruthy();
  });
});
