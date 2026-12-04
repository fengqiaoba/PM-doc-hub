import fs from 'node:fs';
import path from 'node:path';
import { packagePrototypeForUpload } from './archiver.js';
import type { PmSyncConfig } from './config.js';
import type { ScannedProject } from './scanner.js';

export class PmSyncClient {
  constructor(private readonly config: PmSyncConfig) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.config.token}`,
      ...extra,
    };
  }

  async ensureGroupPath(pathSegments: string[]): Promise<string | null> {
    if (pathSegments.length === 0) return null;
    const res = await fetch(`${this.config.serverUrl}/api/sync/groups/ensure`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pathSegments }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `创建分组失败 (${res.status})`);
    }
    const data = (await res.json()) as { groupId: string | null };
    return data.groupId;
  }

  async upsertProject(
    project: ScannedProject,
    groupId: string | null,
    note?: string,
  ): Promise<{ action: 'created' | 'updated'; revisionNumber: number; projectId: string }> {
    const form = new FormData();
    form.append('syncKey', project.syncKey);
    form.append('name', project.name);
    form.append('visibility', this.config.visibility);
    if (groupId) form.append('groupId', groupId);
    form.append('prototypeVersion', project.prototypeVersion);
    if (project.prdVersion) form.append('prdVersion', project.prdVersion);
    if (project.changelogVersion) form.append('changelogVersion', project.changelogVersion);
    if (note) form.append('note', note);

    const packed = packagePrototypeForUpload(project.prototypePath, project.prototypeType);
    form.append(
      'prototype',
      new Blob([Uint8Array.from(packed.buffer)], { type: packed.mimeType }),
      packed.fileName,
    );

    if (project.prdFile && fs.existsSync(project.prdFile)) {
      const buf = fs.readFileSync(project.prdFile);
      form.append(
        'prdFile',
        new Blob([Uint8Array.from(buf)], { type: 'text/markdown' }),
        path.basename(project.prdFile),
      );
    }

    if (project.changelogFile && fs.existsSync(project.changelogFile)) {
      const buf = fs.readFileSync(project.changelogFile);
      form.append(
        'changelogFile',
        new Blob([Uint8Array.from(buf)], { type: 'text/markdown' }),
        path.basename(project.changelogFile),
      );
    }

    const res = await fetch(`${this.config.serverUrl}/api/sync/projects/upsert`, {
      method: 'POST',
      headers: this.headers(),
      body: form,
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `同步项目 ${project.name} 失败 (${res.status})`);
    }
    const data = (await res.json()) as {
      action: 'created' | 'updated';
      item: { id: string; currentRevisionNumber: number };
    };
    return {
      action: data.action,
      projectId: data.item.id,
      revisionNumber: data.item.currentRevisionNumber,
    };
  }

  async getStatus(): Promise<{
    user: { username: string; displayName: string; usedBytes: number; quotaBytes: number };
    projects: Array<{
      id: string;
      name: string;
      syncKey: string;
      prototypeVersion: string;
      currentRevisionNumber: number;
      updatedAt: string;
    }>;
  }> {
    const res = await fetch(`${this.config.serverUrl}/api/sync/status`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || `查询同步状态失败 (${res.status})`);
    }
    return (await res.json()) as ReturnType<PmSyncClient['getStatus']> extends Promise<infer T>
      ? T
      : never;
  }
}
