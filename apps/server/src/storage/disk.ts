import fs from 'node:fs';
import path from 'node:path';

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack: string[] = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      try {
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          total += fs.statSync(full).size;
        }
      } catch {
        // ignore transient files
      }
    }
  }
  return total;
}

export function copyDirectoryRecursive(srcDir: string, destDir: string): void {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  fs.cpSync(srcDir, destDir, { recursive: true, force: true });
}

export function removeDirectorySafe(dirPath: string): void {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup failure
  }
}

export interface StorageOverview {
  dataDirBytes: number;
  dbBytes: number;
  prototypesBytes: number;
  previewsBytes: number;
  backupsBytes: number;
  budgetBytes: number;
  reserveBytes: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  warningLevel: 'normal' | 'warning' | 'critical';
  warningMessage: string | null;
}

export function getStorageOverview(
  dataDir: string,
  budgetBytes: number,
  reserveBytes: number,
): StorageOverview {
  const dbBytes = getDirectorySizeBytes(path.join(dataDir, 'db'));
  const prototypesBytes = getDirectorySizeBytes(path.join(dataDir, 'prototypes'));
  const previewsBytes = getDirectorySizeBytes(path.join(dataDir, 'previews'));
  const backupsBytes = getDirectorySizeBytes(path.join(dataDir, 'backups'));
  const dataDirBytes = dbBytes + prototypesBytes + previewsBytes + backupsBytes;

  let diskFreeBytes: number | null = null;
  let diskTotalBytes: number | null = null;
  try {
    const statfs = fs.statfsSync(dataDir);
    diskFreeBytes = Number(statfs.bavail) * Number(statfs.bsize);
    diskTotalBytes = Number(statfs.blocks) * Number(statfs.bsize);
  } catch {
    // statfs unavailable on some environments
  }

  let warningLevel: 'normal' | 'warning' | 'critical' = 'normal';
  let warningMessage: string | null = null;

  if (diskFreeBytes !== null && diskFreeBytes < reserveBytes) {
    warningLevel = 'critical';
    warningMessage = '磁盘可用空间低于安全预留阈值，请立即清理或扩容';
  } else if (dataDirBytes >= budgetBytes * 0.95) {
    warningLevel = 'critical';
    warningMessage = '数据目录已达到存储预算的 95% 以上';
  } else if (dataDirBytes >= budgetBytes * 0.8 || (diskFreeBytes !== null && diskFreeBytes < reserveBytes * 2)) {
    warningLevel = 'warning';
    warningMessage = '数据目录接近存储预算上限或磁盘空间偏紧，建议关注清理与备份';
  }

  return {
    dataDirBytes,
    dbBytes,
    prototypesBytes,
    previewsBytes,
    backupsBytes,
    budgetBytes,
    reserveBytes,
    diskFreeBytes,
    diskTotalBytes,
    warningLevel,
    warningMessage,
  };
}
