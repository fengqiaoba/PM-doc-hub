import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { BackupStatusInfo } from '@pm-doc-hub/shared';

interface PersistedBackupStatus {
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastBackupSizeBytes: number;
  lastStatus: 'never' | 'success' | 'failed';
  lastError: string | null;
}

function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function getBackupsDir(dataDir: string): string {
  const dir = path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getStatusFilePath(dataDir: string): string {
  return path.join(getBackupsDir(dataDir), 'status.json');
}

function listBackupFiles(dataDir: string): Array<{ fileName: string; sizeBytes: number; createdAt: string }> {
  const dir = getBackupsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('pm-doc-hub-') && f.endsWith('.db'))
    .map((fileName) => {
      const stat = fs.statSync(path.join(dir, fileName));
      return {
        fileName,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.fileName.localeCompare(a.fileName));
}

export function readBackupStatus(dataDir: string, retentionCount: number): BackupStatusInfo {
  const statusPath = getStatusFilePath(dataDir);
  let persisted: PersistedBackupStatus = {
    lastBackupAt: null,
    lastBackupFile: null,
    lastBackupSizeBytes: 0,
    lastStatus: 'never',
    lastError: null,
  };

  if (fs.existsSync(statusPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as Partial<PersistedBackupStatus>;
      persisted = { ...persisted, ...parsed };
    } catch {
      // ignore corrupted status file
    }
  }

  const backups = listBackupFiles(dataDir);
  return {
    ...persisted,
    backupCount: backups.length,
    retentionCount,
    backups,
  };
}

export function runOnlineSqliteBackup(
  sqlite: Database.Database,
  dataDir: string,
  retentionCount: number,
): BackupStatusInfo {
  const dir = getBackupsDir(dataDir);
  const statusPath = getStatusFilePath(dataDir);
  const stamp = formatBackupTimestamp();
  let fileName = `pm-doc-hub-${stamp}.db`;
  let targetPath = path.join(dir, fileName);

  // Avoid collision if triggered twice within the same second
  let suffix = 1;
  while (fs.existsSync(targetPath)) {
    fileName = `pm-doc-hub-${stamp}-${suffix}.db`;
    targetPath = path.join(dir, fileName);
    suffix += 1;
  }

  try {
    const escapedPath = targetPath.replace(/'/g, "''");
    sqlite.exec(`VACUUM INTO '${escapedPath}'`);
    const sizeBytes = fs.statSync(targetPath).size;

    // Enforce retention policy
    const backups = listBackupFiles(dataDir);
    if (backups.length > retentionCount) {
      for (const stale of backups.slice(retentionCount)) {
        try {
          fs.unlinkSync(path.join(dir, stale.fileName));
        } catch {
          // ignore cleanup failure
        }
      }
    }

    const persisted: PersistedBackupStatus = {
      lastBackupAt: new Date().toISOString(),
      lastBackupFile: fileName,
      lastBackupSizeBytes: sizeBytes,
      lastStatus: 'success',
      lastError: null,
    };
    fs.writeFileSync(statusPath, JSON.stringify(persisted, null, 2), 'utf8');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const existing = readBackupStatus(dataDir, retentionCount);
    const persisted: PersistedBackupStatus = {
      lastBackupAt: existing.lastBackupAt,
      lastBackupFile: existing.lastBackupFile,
      lastBackupSizeBytes: existing.lastBackupSizeBytes,
      lastStatus: 'failed',
      lastError: message,
    };
    fs.writeFileSync(statusPath, JSON.stringify(persisted, null, 2), 'utf8');
    throw err;
  }

  return readBackupStatus(dataDir, retentionCount);
}
