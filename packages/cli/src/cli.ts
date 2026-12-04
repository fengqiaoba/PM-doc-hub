#!/usr/bin/env node
import path from 'node:path';
import readline from 'node:readline/promises';
import { formatBytes, formatDateTime } from '@pm-doc-hub/shared';
import { PmSyncClient } from './client.js';
import { loadSyncConfig, resolveConfigPath, saveSyncConfig } from './config.js';
import { scanLocalProjects } from './scanner.js';

function parseArgs(argv: string[]): { command: string; flags: Record<string, string | boolean> } {
  const command = argv[0] || 'help';
  const flags: Record<string, string | boolean> = {};
  for (let i = 1; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    }
  }
  return { command, flags };
}

function printHelp(): void {
  console.log(`
PM 文档托管中心同步工具 (pm-sync)

用法:
  pm-sync init   [--server <URL>] [--token <pmh_...>] [--dir <目录>] [--visibility private|public]
  pm-sync scan   [--dir <目录>] [--config <配置文件>]
  pm-sync sync   [--dir <目录>] [--note <备注>] [--dry-run] [--config <配置文件>]
  pm-sync status [--config <配置文件>]
`);
}

async function runInit(flags: Record<string, string | boolean>): Promise<void> {
  const configPath = resolveConfigPath(
    process.cwd(),
    typeof flags.config === 'string' ? flags.config : undefined,
  );

  let serverUrl = typeof flags.server === 'string' ? flags.server : '';
  let token = typeof flags.token === 'string' ? flags.token : '';
  let rootDir = typeof flags.dir === 'string' ? flags.dir : '';
  const visibility = flags.visibility === 'public' ? 'public' : 'private';

  if (!serverUrl || !token) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!serverUrl) {
        serverUrl = (await rl.question('服务器地址 (例如 http://localhost:3080): ')).trim();
      }
      if (!token) {
        token = (await rl.question('个人同步令牌 (pmh_...): ')).trim();
      }
      if (!rootDir) {
        rootDir = (await rl.question('本地原型根目录 (默认 .): ')).trim() || '.';
      }
    } finally {
      rl.close();
    }
  }

  if (!serverUrl || !token) {
    throw new Error('服务器地址与同步令牌均不能为空');
  }

  saveSyncConfig(configPath, {
    serverUrl: serverUrl.replace(/\/+$/, ''),
    token,
    rootDir: rootDir || '.',
    visibility: visibility as 'private' | 'public',
  });

  console.log(`已保存同步配置到: ${configPath}`);
}

function runScan(flags: Record<string, string | boolean>): void {
  const configPath = resolveConfigPath(
    process.cwd(),
    typeof flags.config === 'string' ? flags.config : undefined,
  );
  let targetDir = typeof flags.dir === 'string' ? flags.dir : '';
  let extraIgnores: string[] = [];

  if (!targetDir) {
    try {
      const cfg = loadSyncConfig(configPath);
      targetDir = path.resolve(path.dirname(configPath), cfg.rootDir);
      extraIgnores = cfg.ignoreDirs ?? [];
    } catch {
      targetDir = process.cwd();
    }
  }

  const projects = scanLocalProjects(targetDir, extraIgnores);
  console.log(`扫描目录: ${path.resolve(targetDir)}`);
  console.log(`共识别到 ${projects.length} 个可同步原型项目:\n`);

  for (const p of projects) {
    const groupLabel = p.groupPath.length > 0 ? p.groupPath.join(' / ') : '(根分组)';
    console.log(`• [${p.name}] (${p.prototypeVersion})`);
    console.log(`  同步键: ${p.syncKey}`);
    console.log(`  分组路径: ${groupLabel}`);
    console.log(`  原型源: ${p.prototypePath} (${p.prototypeType})`);
    console.log(`  需求文档: ${p.prdFile ?? '无'}`);
    console.log(`  迭代记录: ${p.changelogFile ?? '无'}\n`);
  }
}

async function runSync(flags: Record<string, string | boolean>): Promise<void> {
  const configPath = resolveConfigPath(
    process.cwd(),
    typeof flags.config === 'string' ? flags.config : undefined,
  );
  const cfg = loadSyncConfig(configPath);
  const targetDir =
    typeof flags.dir === 'string'
      ? path.resolve(flags.dir)
      : path.resolve(path.dirname(configPath), cfg.rootDir);
  const note = typeof flags.note === 'string' ? flags.note : undefined;
  const dryRun = Boolean(flags['dry-run']);

  const scanned = scanLocalProjects(targetDir, cfg.ignoreDirs);
  if (scanned.length === 0) {
    console.log('未在目标目录中扫描到可同步的原型项目。');
    return;
  }

  const client = new PmSyncClient(cfg);
  console.log(`准备同步 ${scanned.length} 个项目到 ${cfg.serverUrl}${dryRun ? '（仅预览模式）' : ''}...\n`);

  let created = 0;
  let updated = 0;
  for (const proj of scanned) {
    if (dryRun) {
      console.log(`[DRY-RUN] ${proj.syncKey} -> 分组: ${proj.groupPath.join('/') || '根'}`);
      continue;
    }
    const groupId = await client.ensureGroupPath(proj.groupPath);
    const result = await client.upsertProject(proj, groupId, note);
    if (result.action === 'created') created += 1;
    else updated += 1;
    console.log(
      `✓ [${result.action === 'created' ? '新建' : '更新'}] ${proj.name} -> v.${result.revisionNumber} (${proj.syncKey})`,
    );
  }

  if (!dryRun) {
    console.log(`\n同步完成：新建 ${created} 个，更新 ${updated} 个。`);
  }
}

async function runStatus(flags: Record<string, string | boolean>): Promise<void> {
  const configPath = resolveConfigPath(
    process.cwd(),
    typeof flags.config === 'string' ? flags.config : undefined,
  );
  const cfg = loadSyncConfig(configPath);
  const client = new PmSyncClient(cfg);
  const status = await client.getStatus();

  console.log(
    `当前账号: ${status.user.displayName} (@${status.user.username}) | 配额: ${formatBytes(status.user.usedBytes)} / ${formatBytes(status.user.quotaBytes)}`,
  );
  console.log(`已绑定同步项目 (${status.projects.length}):\n`);
  for (const p of status.projects) {
    console.log(
      `• ${p.name} [${p.syncKey}] -> v.${p.currentRevisionNumber} (${p.prototypeVersion}) | 更新于 ${formatDateTime(p.updatedAt)}`,
    );
  }
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'init':
      await runInit(flags);
      break;
    case 'scan':
      runScan(flags);
      break;
    case 'sync':
      await runSync(flags);
      break;
    case 'status':
      await runStatus(flags);
      break;
    default:
      printHelp();
      break;
  }
}

main().catch((err) => {
  console.error(`错误: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
