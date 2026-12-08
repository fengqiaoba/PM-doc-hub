import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SyncTargetConfig {
  url: string;
  token: string;
  enabled: boolean;
  visibility?: 'private' | 'public';
}

export interface GlobalSyncConfig {
  workspaceRoot: string | null;
  targets: Record<string, SyncTargetConfig>;
  ignoreDirs?: string[];
}

export interface ProjectTargetState {
  projectId: string;
  prototypeHash: string;
  prototypeFiles?: string[];
  requirementsHash: string | null;
  iterationHash: string | null;
  groupPath: string[];
  name: string;
  prototypeVersion: string;
  requirementsVersion: string;
  iterationVersion: string;
  remoteUpdatedAt: string;
  syncedAt: string;
}

export interface DocumentTargetState {
  documentId: string;
  fileHash: string;
  fileName: string;
  name: string;
  description: string;
  groupPath: string[];
  version: string;
  remoteUpdatedAt: string;
  syncedAt: string;
}

export interface SyncState {
  projects: Record<string, ProjectTargetState>;
  documents?: Record<string, DocumentTargetState>;
}

export interface DocumentSyncEntry {
  syncKey: string;
  name: string;
  filePath: string;
  groupPath: string[];
  groupColors?: string[];
  description?: string;
  version?: string;
}

export interface DocumentSyncManifest {
  version: 1;
  documents: DocumentSyncEntry[];
}

export const DEFAULT_IGNORE_DIRS = [
  'node_modules',
  '.git',
  '.svn',
  '.runtime',
  '__MACOSX',
  '.DS_Store',
  '.idea',
  '.vscode',
  'dist',
];

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getSyncHomeDir(): string {
  if (process.env.PM_SYNC_HOME && process.env.PM_SYNC_HOME.trim()) {
    return path.resolve(process.env.PM_SYNC_HOME.trim());
  }
  return path.join(os.homedir(), '.pm-sync');
}

export function getGlobalConfigPath(): string {
  return path.join(getSyncHomeDir(), 'config.json');
}

export function getGlobalStatePath(): string {
  return path.join(getSyncHomeDir(), 'state.json');
}

export function getGlobalDocumentsPath(): string {
  return path.join(getSyncHomeDir(), 'documents.json');
}

export function loadDocumentManifest(explicitPath?: string): DocumentSyncManifest {
  const docPath = explicitPath ? path.resolve(explicitPath) : getGlobalDocumentsPath();
  if (!fs.existsSync(docPath)) {
    return { version: 1, documents: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(docPath, 'utf8')) as Partial<DocumentSyncManifest>;
    const docs = Array.isArray(parsed.documents)
      ? parsed.documents.filter(
          (d): d is DocumentSyncEntry =>
            Boolean(d && typeof d.syncKey === 'string' && typeof d.name === 'string' && typeof d.filePath === 'string'),
        )
      : [];
    return {
      version: 1,
      documents: docs.map((d) => ({
        syncKey: d.syncKey.trim(),
        name: d.name.trim(),
        filePath: path.resolve(d.filePath.trim()),
        groupPath: Array.isArray(d.groupPath) ? d.groupPath.map((s) => String(s).trim()).filter(Boolean) : [],
        ...(Array.isArray(d.groupColors) ? { groupColors: d.groupColors } : {}),
        ...(typeof d.description === 'string' ? { description: d.description } : {}),
        ...(typeof d.version === 'string' ? { version: d.version } : {}),
      })),
    };
  } catch {
    return { version: 1, documents: [] };
  }
}

export function saveDocumentManifest(
  manifest: DocumentSyncManifest,
  explicitPath?: string,
): string {
  const docPath = explicitPath ? path.resolve(explicitPath) : getGlobalDocumentsPath();
  fs.mkdirSync(path.dirname(docPath), { recursive: true });
  fs.writeFileSync(docPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return docPath;
}

export function loadGlobalConfig(explicitPath?: string): GlobalSyncConfig {
  const cfgPath = explicitPath ? path.resolve(explicitPath) : getGlobalConfigPath();
  if (!fs.existsSync(cfgPath)) {
    return { workspaceRoot: null, targets: {} };
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<GlobalSyncConfig> & {
    serverUrl?: string;
    token?: string;
    rootDir?: string;
    visibility?: 'private' | 'public';
  };

  // Backward compatibility with legacy single-target .pm-sync.json config format
  if (raw.serverUrl && raw.token && !raw.targets) {
    return {
      workspaceRoot: raw.rootDir ? path.resolve(path.dirname(cfgPath), raw.rootDir) : null,
      targets: {
        default: {
          url: normalizeBaseUrl(raw.serverUrl),
          token: raw.token.trim(),
          enabled: true,
          visibility: raw.visibility === 'public' ? 'public' : 'private',
        },
      },
      ignoreDirs: raw.ignoreDirs,
    };
  }

  const normalizedTargets: Record<string, SyncTargetConfig> = {};
  for (const [name, target] of Object.entries(raw.targets ?? {})) {
    if (!target || typeof target.url !== 'string' || typeof target.token !== 'string') continue;
    normalizedTargets[name] = {
      url: normalizeBaseUrl(target.url),
      token: target.token.trim(),
      enabled: target.enabled !== false,
      visibility: target.visibility === 'public' ? 'public' : 'private',
    };
  }

  return {
    workspaceRoot: typeof raw.workspaceRoot === 'string' && raw.workspaceRoot.trim()
      ? path.resolve(raw.workspaceRoot.trim())
      : null,
    targets: normalizedTargets,
    ignoreDirs: Array.isArray(raw.ignoreDirs) ? raw.ignoreDirs : undefined,
  };
}

export function saveGlobalConfig(config: GlobalSyncConfig, explicitPath?: string): string {
  const cfgPath = explicitPath ? path.resolve(explicitPath) : getGlobalConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(cfgPath, 0o600);
    } catch {
      // ignore chmod errors on special filesystems
    }
  }
  return cfgPath;
}

export function loadSyncState(explicitPath?: string): SyncState {
  const statePath = explicitPath ? path.resolve(explicitPath) : getGlobalStatePath();
  if (!fs.existsSync(statePath)) {
    return { projects: {}, documents: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<SyncState>;
    return {
      projects: parsed.projects ?? {},
      documents: parsed.documents ?? {},
    };
  } catch {
    return { projects: {}, documents: {} };
  }
}

export function saveSyncState(state: SyncState, explicitPath?: string): string {
  const statePath = explicitPath ? path.resolve(explicitPath) : getGlobalStatePath();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return statePath;
}

export function selectTargets(
  config: GlobalSyncConfig,
  explicitTarget?: string,
): Array<[string, SyncTargetConfig]> {
  if (explicitTarget) {
    const found = config.targets[explicitTarget];
    if (!found) {
      throw new Error(
        `未找到同步目标 "${explicitTarget}"，请先运行: pm-sync target set ${explicitTarget} --url <URL> --token <pmh_...>`,
      );
    }
    return [[explicitTarget, found]];
  }

  const enabled = Object.entries(config.targets).filter(([, t]) => t.enabled);
  if (enabled.length === 0) {
    throw new Error(
      '尚未配置任何已启用的同步目标，请先运行: pm-sync target set local --url http://localhost:3080 --token <pmh_...>',
    );
  }
  return enabled;
}

export function maskToken(token: string): string {
  if (token.length <= 12) return '***';
  return `${token.slice(0, 8)}...${token.slice(-4)}`;
}
