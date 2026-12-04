#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const rootDir = process.cwd();
const dataDir = path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'));
const retention = Math.max(1, Number(process.env.BACKUP_RETENTION_COUNT || 7));

const dbPath = path.join(dataDir, 'db', 'pm-doc-hub.db');
if (!fs.existsSync(dbPath)) {
  console.error(`[备份跳过] 数据库文件不存在: ${dbPath}`);
  process.exit(1);
}

const backupsDir = path.join(dataDir, 'backups');
fs.mkdirSync(backupsDir, { recursive: true });

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const fileName = `pm-doc-hub-${stamp}.db`;
const targetPath = path.join(backupsDir, fileName);

const sqlite = new Database(dbPath);
try {
  sqlite.pragma('busy_timeout = 5000');
  const escaped = targetPath.replace(/'/g, "''");
  sqlite.exec(`VACUUM INTO '${escaped}'`);
  const sizeBytes = fs.statSync(targetPath).size;

  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.startsWith('pm-doc-hub-') && f.endsWith('.db'))
    .sort((a, b) => b.localeCompare(a));

  for (const stale of files.slice(retention)) {
    fs.unlinkSync(path.join(backupsDir, stale));
  }

  const statusPath = path.join(backupsDir, 'status.json');
  fs.writeFileSync(
    statusPath,
    JSON.stringify(
      {
        lastBackupAt: now.toISOString(),
        lastBackupFile: fileName,
        lastBackupSizeBytes: sizeBytes,
        lastStatus: 'success',
        lastError: null,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`[备份成功] ${targetPath} (${sizeBytes} bytes)，当前保留 ${Math.min(files.length, retention)} 份。`);
} finally {
  sqlite.close();
}
