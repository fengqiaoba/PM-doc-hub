import fs from 'node:fs';
import path from 'node:path';

export function ensureDataDirectories(dataDir: string): void {
  fs.mkdirSync(path.join(dataDir, 'db'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'prototypes'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'documents'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'previews'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
}

export function getDocumentRootDir(dataDir: string, documentId: string): string {
  return path.join(dataDir, 'documents', documentId);
}

export function getDocumentCurrentDir(dataDir: string, documentId: string): string {
  return path.join(dataDir, 'documents', documentId, 'current');
}

export function getDocumentRevisionDir(
  dataDir: string,
  documentId: string,
  revisionId: string,
): string {
  return path.join(dataDir, 'documents', documentId, 'revisions', revisionId);
}

export function getProjectRootDir(dataDir: string, projectId: string): string {
  return path.join(dataDir, 'prototypes', projectId);
}

export function getProjectCurrentDir(dataDir: string, projectId: string): string {
  return path.join(dataDir, 'prototypes', projectId, 'current');
}

export function getProjectRevisionDir(dataDir: string, projectId: string, revisionId: string): string {
  return path.join(dataDir, 'prototypes', projectId, 'revisions', revisionId);
}

export function getPreviewFilePath(dataDir: string, projectId: string): string {
  return path.join(dataDir, 'previews', `${projectId}.webp`);
}

/**
 * Normalizes a relative path inside an uploaded archive or request URL
 * and rejects any path traversal attempts.
 */
export function sanitizeRelativePath(rawPath: string): string | null {
  if (!rawPath || rawPath.includes('\0')) return null;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;
  // Reject Windows drive letters like C:...
  if (/^[a-zA-Z]:/.test(normalized)) return null;

  const parts: string[] = [];
  for (const seg of normalized.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    parts.push(seg);
  }
  if (parts.length === 0) return null;
  return parts.join('/');
}

export function safeJoinWithin(baseDir: string, relativePath: string): string | null {
  const clean = sanitizeRelativePath(relativePath);
  if (!clean) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, clean);
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}
