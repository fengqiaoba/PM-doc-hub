import { normalizeBaseUrl, type SyncTargetConfig } from './config.js';
import type { CollectedDocAsset, CollectedPrototypeAsset } from './manifest.js';

export interface SyncStatusUser {
  id: string;
  username: string;
  displayName: string;
  usedBytes: number;
  quotaBytes: number;
}

export interface SyncStatusProject {
  id: string;
  name: string;
  syncKey: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  currentRevisionNumber: number;
  updatedAt: string;
}

export interface SyncStatusDocument {
  id: string;
  name: string;
  syncKey: string;
  fileName: string;
  format: string;
  version: string;
  groupId: string | null;
  currentRevisionNumber: number;
  updatedAt: string;
}

export interface SyncStatusResponse {
  user: SyncStatusUser;
  projects: SyncStatusProject[];
  documents?: SyncStatusDocument[];
}

export class UnsupportedRemoteDocumentsError extends Error {
  constructor(message = '远端服务尚未升级文档管理同步接口') {
    super(message);
    this.name = 'UnsupportedRemoteDocumentsError';
  }
}

export interface UpsertDocumentPayload {
  syncKey: string;
  name: string;
  description?: string;
  groupId: string | null;
  version?: string;
  note?: string;
  adoptByNameAndGroup?: boolean;
  file?: {
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  } | null;
}

export interface RemoteProjectDetail {
  id: string;
  name: string;
  description: string;
  visibility: 'private' | 'public';
  groupId: string | null;
  groupName: string | null;
  prototypeFileName: string;
  prdFileName: string;
  changelogFileName: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  hasPrd: boolean;
  hasChangelog: boolean;
  currentRevisionNumber: number;
  updatedAt: string;
}

export interface RemoteDocumentResponse {
  content: string;
  version: string;
  fileName?: string;
}

export interface UpsertProjectPayload {
  syncKey: string;
  name: string;
  groupId: string | null;
  visibility?: 'private' | 'public';
  prototype?: CollectedPrototypeAsset | null;
  prototypeVersion?: string;
  requirements?: CollectedDocAsset | null;
  prdVersion?: string;
  iteration?: CollectedDocAsset | null;
  changelogVersion?: string;
  note?: string;
}

export class PmSyncClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(target: Pick<SyncTargetConfig, 'url' | 'token'>) {
    this.baseUrl = normalizeBaseUrl(target.url);
    this.token = target.token.trim();
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  private async parseError(res: Response, fallback: string): Promise<string> {
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    return body.error || body.message || `${fallback} (HTTP ${res.status})`;
  }

  getProjectPreviewUrl(projectId: string): string {
    return `${this.baseUrl}/p/${projectId}/`;
  }

  getDocumentPreviewUrl(documentId: string): string {
    return `${this.baseUrl}/documents/${documentId}`;
  }

  async getStatus(): Promise<SyncStatusResponse> {
    const res = await fetch(`${this.baseUrl}/api/sync/status`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, '查询同步状态失败'));
    }
    return (await res.json()) as SyncStatusResponse;
  }

  async ensureGroupPath(pathSegments: string[]): Promise<string | null> {
    if (pathSegments.length === 0) return null;
    const res = await fetch(`${this.baseUrl}/api/sync/groups/ensure`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pathSegments }),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, '自动创建/对齐分组失败'));
    }
    const data = (await res.json()) as { groupId: string | null };
    return data.groupId;
  }

  async upsertProject(payload: UpsertProjectPayload): Promise<{
    action: 'created' | 'updated';
    projectId: string;
    revisionNumber: number;
    updatedAt: string;
  }> {
    const form = new FormData();
    form.append('syncKey', payload.syncKey);
    form.append('name', payload.name);
    if (payload.visibility) form.append('visibility', payload.visibility);
    form.append('groupId', payload.groupId ?? '');
    if (payload.prototypeVersion !== undefined) {
      form.append('prototypeVersion', payload.prototypeVersion);
    }
    if (payload.prdVersion !== undefined) {
      form.append('prdVersion', payload.prdVersion);
    }
    if (payload.changelogVersion !== undefined) {
      form.append('changelogVersion', payload.changelogVersion);
    }
    if (payload.note) {
      form.append('note', payload.note);
    }

    if (payload.prototype) {
      form.append(
        'prototype',
        new Blob([Uint8Array.from(payload.prototype.buffer)], { type: payload.prototype.mimeType }),
        payload.prototype.fileName,
      );
    }

    if (payload.requirements) {
      form.append(
        'prdFile',
        new Blob([Uint8Array.from(payload.requirements.buffer)], { type: 'text/markdown' }),
        payload.requirements.fileName,
      );
    }

    if (payload.iteration) {
      form.append(
        'changelogFile',
        new Blob([Uint8Array.from(payload.iteration.buffer)], { type: 'text/markdown' }),
        payload.iteration.fileName,
      );
    }

    const res = await fetch(`${this.baseUrl}/api/sync/projects/upsert`, {
      method: 'POST',
      headers: this.headers(),
      body: form,
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, `同步项目 ${payload.name} 失败`));
    }
    const data = (await res.json()) as {
      action: 'created' | 'updated';
      item: { id: string; currentRevisionNumber: number; updatedAt: string };
    };
    return {
      action: data.action,
      projectId: data.item.id,
      revisionNumber: data.item.currentRevisionNumber,
      updatedAt: data.item.updatedAt,
    };
  }

  async patchProjectMeta(
    projectId: string,
    patch: {
      name?: string;
      groupId?: string | null;
      prototypeVersion?: string;
      prdVersion?: string;
      changelogVersion?: string;
    },
  ): Promise<{ id: string; updatedAt: string }> {
    const res = await fetch(`${this.baseUrl}/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, '更新项目元信息失败'));
    }
    const data = (await res.json()) as { item: { id: string; updatedAt: string } };
    return data.item;
  }

  async getProjectDetail(projectId: string): Promise<RemoteProjectDetail> {
    const res = await fetch(`${this.baseUrl}/api/projects/${projectId}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, '获取项目详情失败'));
    }
    const data = (await res.json()) as { item: RemoteProjectDetail };
    return data.item;
  }

  async getDocument(projectId: string, kind: 'prd' | 'changelog'): Promise<RemoteDocumentResponse> {
    const res = await fetch(`${this.baseUrl}/api/projects/${projectId}/documents/${kind}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(await this.parseError(res, `获取${kind === 'prd' ? '需求说明书' : '迭代记录'}失败`));
    }
    return (await res.json()) as RemoteDocumentResponse;
  }

  async downloadLatestPrototype(
    projectId: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    // Prefer latest revision pure prototype download so PRD/Changelog aren't mixed into prototype dir
    const revRes = await fetch(`${this.baseUrl}/api/projects/${projectId}/revisions`, {
      headers: this.headers(),
    });
    let downloadUrl = `${this.baseUrl}/api/projects/${projectId}/download`;
    if (revRes.ok) {
      const revData = (await revRes.json()) as { items?: Array<{ id: string }> };
      const latestId = revData.items?.[0]?.id;
      if (latestId) {
        downloadUrl = `${this.baseUrl}/api/projects/${projectId}/revisions/${latestId}/download?type=prototype`;
      }
    }

    const res = await fetch(downloadUrl, { headers: this.headers() });
    if (!res.ok) {
      throw new Error(await this.parseError(res, '下载原型文件失败'));
    }
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const arrayBuf = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuf), contentType };
  }

  async ensureDocumentGroupPath(
    pathSegments: string[],
    colors?: string[],
  ): Promise<string | null> {
    if (pathSegments.length === 0) return null;
    const res = await fetch(`${this.baseUrl}/api/sync/document-groups/ensure`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        pathSegments,
        ...(colors && colors.length > 0 ? { colors } : {}),
      }),
    });
    if (res.status === 404) {
      throw new UnsupportedRemoteDocumentsError();
    }
    if (!res.ok) {
      throw new Error(await this.parseError(res, '自动创建/对齐文档分组失败'));
    }
    const data = (await res.json()) as { groupId: string | null };
    return data.groupId;
  }

  async upsertDocument(payload: UpsertDocumentPayload): Promise<{
    action: 'created' | 'updated' | 'meta_updated' | 'adopted';
    documentId: string;
    revisionNumber: number;
    version: string;
    updatedAt: string;
  }> {
    const form = new FormData();
    form.append('syncKey', payload.syncKey);
    form.append('name', payload.name);
    form.append('groupId', payload.groupId ?? '');
    if (payload.description !== undefined) {
      form.append('description', payload.description);
    }
    if (payload.version !== undefined) {
      form.append('version', payload.version);
    }
    if (payload.note) {
      form.append('note', payload.note);
    }
    if (payload.adoptByNameAndGroup) {
      form.append('adoptByNameAndGroup', '1');
    }
    if (payload.file) {
      form.append(
        'file',
        new Blob([Uint8Array.from(payload.file.buffer)], { type: payload.file.mimeType }),
        payload.file.fileName,
      );
    }

    const res = await fetch(`${this.baseUrl}/api/sync/documents/upsert`, {
      method: 'POST',
      headers: this.headers(),
      body: form,
    });
    if (res.status === 404) {
      throw new UnsupportedRemoteDocumentsError();
    }
    if (!res.ok) {
      throw new Error(await this.parseError(res, '上传同步文档失败'));
    }
    const data = (await res.json()) as {
      action: 'created' | 'updated' | 'meta_updated' | 'adopted';
      item: { id: string; currentRevisionNumber: number; version: string; updatedAt: string };
    };
    return {
      action: data.action,
      documentId: data.item.id,
      revisionNumber: data.item.currentRevisionNumber,
      version: data.item.version,
      updatedAt: data.item.updatedAt,
    };
  }

  async downloadDocumentFile(documentId: string): Promise<{ buffer: Buffer; contentType: string }> {
    const res = await fetch(`${this.baseUrl}/api/documents/${documentId}/file`, {
      headers: this.headers(),
    });
    if (res.status === 404) {
      throw new UnsupportedRemoteDocumentsError();
    }
    if (!res.ok) {
      throw new Error(await this.parseError(res, '下载远端文档文件失败'));
    }
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const arrayBuf = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuf), contentType };
  }
}
