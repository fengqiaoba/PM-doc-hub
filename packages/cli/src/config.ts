import fs from 'node:fs';
import path from 'node:path';

export interface PmSyncConfig {
  serverUrl: string;
  token: string;
  rootDir: string;
  visibility: 'private' | 'public';
  ignoreDirs?: string[];
}

export const DEFAULT_CONFIG_FILE = '.pm-sync.json';

export function resolveConfigPath(cwd = process.cwd(), explicit?: string): string {
  return path.resolve(cwd, explicit || DEFAULT_CONFIG_FILE);
}

export function loadSyncConfig(configPath: string): PmSyncConfig {
  if (!fs.existsSync(configPath)) {
    throw new Error(`未找到配置文件 ${configPath}，请先运行 pm-sync init 初始化`);
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<PmSyncConfig>;
  if (!raw.serverUrl || !raw.token) {
    throw new Error('配置文件缺少 serverUrl 或 token，请重新运行 pm-sync init');
  }
  return {
    serverUrl: raw.serverUrl.replace(/\/+$/, ''),
    token: raw.token.trim(),
    rootDir: raw.rootDir || '.',
    visibility: raw.visibility === 'public' ? 'public' : 'private',
    ignoreDirs: raw.ignoreDirs ?? ['node_modules', '.git', '.runtime', '__MACOSX', 'dist'],
  };
}

export function saveSyncConfig(configPath: string, config: PmSyncConfig): void {
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
}
