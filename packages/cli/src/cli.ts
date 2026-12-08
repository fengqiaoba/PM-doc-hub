#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { formatBytes } from '@pm-doc-hub/shared';
import { PmSyncClient, type SyncStatusResponse } from './client.js';
import {
  getGlobalConfigPath,
  getGlobalDocumentsPath,
  loadDocumentManifest,
  loadGlobalConfig,
  loadSyncState,
  maskToken,
  normalizeBaseUrl,
  saveDocumentManifest,
  saveGlobalConfig,
  saveSyncState,
  selectTargets,
  type DocumentSyncEntry,
  type GlobalSyncConfig,
} from './config.js';
import { pullRegisteredDocuments, pushRegisteredDocuments } from './doc-sync-engine.js';
import {
  MANIFEST_FILENAME,
  areStringArraysEqual,
  collectProjectAssets,
  discoverManifestDirs,
  generateSyncKey,
  loadManifest,
  resolveEffectiveGroupPath,
  saveManifest,
  type ProjectManifest,
} from './manifest.js';
import { extractVersionFromText, scanLocalProjects } from './scanner.js';
import { pullSingleProject, pushSingleProject } from './sync-engine.js';

interface ParsedCliArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === 'string' ? v : undefined;
}

function printHelp(): void {
  console.log(`
PM 文档托管中心多目标增量同步工具 (pm-sync)

全局配置 (~/.pm-sync/config.json):
  pm-sync workspace set <目录>                 设置本地原型工作区根目录（用于自动映射分组）
  pm-sync workspace show                       查看当前工作区根目录

  pm-sync target set <名称> --url <URL> --token <pmh_...> [--visibility private|public]
                                               新增或更新同步目标（如 local / cloud），并立即校验连通性
  pm-sync target list                          查看所有同步目标
  pm-sync target enable <名称>                 启用指定目标
  pm-sync target disable <名称>                停用指定目标
  pm-sync target remove <名称>                 删除指定目标

项目同步:
  pm-sync init [目录]                          为当前或指定项目目录生成 .pm-sync.json 清单
  pm-sync scan [目录]                          扫描目录内可同步的原型与 Markdown 文档
  pm-sync push [目录] [--all] [--target <名称>] [--force] [--dry-run] [--no-docs] [--note <备注>]
                      [--proto-ver <v>] [--req-ver <v>] [--iter-ver <v>]
                                               按 SHA-256 指纹增量同步原型与已登记独立文档（无变更自动跳过）
  pm-sync docs list                            查看已登记双端同步的独立文档清单 (~/.pm-sync/documents.json)
  pm-sync docs add <文件> --group "一级/二级" [--name <标题>] [--desc <说明>]
                                               登记一份独立文档到双端同步清单
  pm-sync docs remove <syncKey或名称>          从同步清单中移除指定文档
  pm-sync docs push [--target <名称>] [--dry-run] [--force] [--adopt]
                                               仅对独立文档执行增量双端同步
  pm-sync docs pull [--from <目标名>] [--force] 从指定目标拉回已登记独立文档的最新内容
  pm-sync pull [目录] [--from <目标名>]         从指定目标拉回最新原型与文档到本地目录
  pm-sync status [目录] [--all] [--target <名称>]
                                               查看本地与各远端目标的同步差异与配额
  pm-sync watch [目录] [--all] [--target <名称>] [--debounce <ms>]
                                               监听文件变动并防抖自动同步
`);
}

function resolveProjectDirs(
  dirArg: string | undefined,
  allFlag: boolean,
  config: GlobalSyncConfig,
): string[] {
  if (allFlag) {
    const root = dirArg ? path.resolve(dirArg) : config.workspaceRoot || process.cwd();
    return discoverManifestDirs(root, config.ignoreDirs);
  }

  const candidate = path.resolve(dirArg || process.cwd());
  if (fs.existsSync(path.join(candidate, MANIFEST_FILENAME))) {
    return [candidate];
  }

  // Fallback: if given a parent directory containing multiple manifests, discover them
  const nested = discoverManifestDirs(candidate, config.ignoreDirs);
  if (nested.length > 0) {
    return nested;
  }

  throw new Error(
    `目录 ${candidate} 中未找到 ${MANIFEST_FILENAME}，请先执行 pm-sync init 或加上 --all 参数`,
  );
}

async function handleWorkspace(
  subcommand: string | undefined,
  third: string | undefined,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);
  if (subcommand === 'set') {
    const targetDir = path.resolve(third || process.cwd());
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      throw new Error(`工作区目录不存在: ${targetDir}`);
    }
    config.workspaceRoot = targetDir;
    const saved = saveGlobalConfig(config, configPath);
    console.log(`✅ 工作区根目录已设置为: ${targetDir}`);
    console.log(`   配置文件: ${saved}`);
    return;
  }

  if (!subcommand || subcommand === 'show') {
    console.log(`工作区根目录: ${config.workspaceRoot ?? '(未设置)'}`);
    console.log(`配置文件路径: ${configPath ? path.resolve(configPath) : getGlobalConfigPath()}`);
    return;
  }

  throw new Error(`未知 workspace 子命令: ${subcommand}`);
}

async function handleTarget(
  subcommand: string | undefined,
  third: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);

  if (subcommand === 'set') {
    const name = third?.trim();
    if (!name) {
      throw new Error('请指定目标名称，例如: pm-sync target set local --url http://localhost:3080 --token pmh_...');
    }

    let url = strFlag(flags, 'url') || strFlag(flags, 'server') || '';
    let token = strFlag(flags, 'token') || '';
    const visibility = strFlag(flags, 'visibility') === 'public' ? 'public' : 'private';

    if (!url || !token) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try {
        if (!url) {
          url = (await rl.question(`目标 [${name}] 服务器地址 (如 http://localhost:3080): `)).trim();
        }
        if (!token) {
          token = (await rl.question(`目标 [${name}] 个人同步令牌 (pmh_...): `)).trim();
        }
      } finally {
        rl.close();
      }
    }

    if (!url || !token) {
      throw new Error('服务器地址与同步令牌均不能为空');
    }

    const targetCfg = {
      url: normalizeBaseUrl(url),
      token: token.trim(),
      enabled: true,
      visibility: visibility as 'private' | 'public',
    };

    const client = new PmSyncClient(targetCfg);
    const status = await client.getStatus();

    config.targets[name] = targetCfg;
    const saved = saveGlobalConfig(config, configPath);
    console.log(`✅ 目标 [${name}] 已保存并校验通过: ${targetCfg.url}`);
    console.log(
      `   账号: ${status.user.displayName} (@${status.user.username}) | 配额: ${formatBytes(status.user.usedBytes)} / ${formatBytes(status.user.quotaBytes)}`,
    );
    console.log(`   配置文件: ${saved}`);
    return;
  }

  if (!subcommand || subcommand === 'list') {
    const entries = Object.entries(config.targets);
    if (entries.length === 0) {
      console.log('尚未配置任何同步目标。请使用 pm-sync target set <名称> --url <URL> --token <pmh_...> 添加。');
      return;
    }
    console.log(`已配置的同步目标 (${entries.length}):\n`);
    for (const [name, t] of entries) {
      console.log(`• [${name}] ${t.enabled ? '✅ 启用' : '⏸️ 停用'}`);
      console.log(`  地址: ${t.url}`);
      console.log(`  令牌: ${maskToken(t.token)} | 默认可见性: ${t.visibility || 'private'}\n`);
    }
    return;
  }

  if (subcommand === 'enable' || subcommand === 'disable') {
    const name = third?.trim();
    if (!name || !config.targets[name]) {
      throw new Error(`未找到目标 "${name ?? ''}"`);
    }
    config.targets[name]!.enabled = subcommand === 'enable';
    saveGlobalConfig(config, configPath);
    console.log(`✅ 目标 [${name}] 已${subcommand === 'enable' ? '启用' : '停用'}`);
    return;
  }

  if (subcommand === 'remove') {
    const name = third?.trim();
    if (!name || !config.targets[name]) {
      throw new Error(`未找到目标 "${name ?? ''}"`);
    }
    delete config.targets[name];
    saveGlobalConfig(config, configPath);
    console.log(`✅ 目标 [${name}] 已删除`);
    return;
  }

  throw new Error(`未知 target 子命令: ${subcommand}`);
}

function handleInit(dirArg: string | undefined, flags: Record<string, string | boolean>): void {
  const projectDir = path.resolve(dirArg || process.cwd());
  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
    throw new Error(`目录不存在: ${projectDir}`);
  }

  const manifestPath = path.join(projectDir, MANIFEST_FILENAME);
  if (fs.existsSync(manifestPath) && !flags.force) {
    console.log(`ℹ️  已存在 ${manifestPath}（如需重新生成请附加 --force）`);
    return;
  }

  const parentDir = path.dirname(projectDir);
  const leafName = path.basename(projectDir);
  const scanned = scanLocalProjects(parentDir).find(
    (p) => path.resolve(p.projectDir) === projectDir,
  );
  if (!scanned) {
    throw new Error(`在 ${projectDir} 中未检测到可用的 HTML / ZIP / RAR 原型文件或原型目录`);
  }

  const relProto = `./${path.relative(projectDir, scanned.prototypePath).replace(/\\/g, '/')}`;
  const relReq = scanned.prdFile
    ? `./${path.relative(projectDir, scanned.prdFile).replace(/\\/g, '/')}`
    : null;
  const relIter = scanned.changelogFile
    ? `./${path.relative(projectDir, scanned.changelogFile).replace(/\\/g, '/')}`
    : null;

  const manifest: ProjectManifest = {
    version: 1,
    syncKey: generateSyncKey(),
    name: strFlag(flags, 'name') || leafName,
    groupPathMode: 'auto',
    prototype: relProto,
    requirements: relReq,
    iteration: relIter,
    versions: {
      prototype:
        strFlag(flags, 'proto-ver') ||
        extractVersionFromText(path.basename(scanned.prototypePath)) ||
        'v1.0',
      ...(relReq
        ? {
            requirements:
              strFlag(flags, 'req-ver') ||
              extractVersionFromText(path.basename(scanned.prdFile!)) ||
              'v1.0',
          }
        : {}),
      ...(relIter
        ? {
            iteration:
              strFlag(flags, 'iter-ver') ||
              extractVersionFromText(path.basename(scanned.changelogFile!)) ||
              'v1.0',
          }
        : {}),
    },
    targets: {},
  };

  saveManifest(projectDir, manifest);
  console.log(`✅ 已生成清单: ${manifestPath}`);
  console.log(`   项目名称: ${manifest.name} (${manifest.syncKey})`);
  console.log(`   原型路径: ${manifest.prototype} (${manifest.versions.prototype})`);
  console.log(`   需求文档: ${manifest.requirements ?? '无'}`);
  console.log(`   迭代记录: ${manifest.iteration ?? '无'}`);
}

function handleScan(
  dirArg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): void {
  const config = loadGlobalConfig(configPath);
  const rootDir = path.resolve(dirArg || strFlag(flags, 'dir') || config.workspaceRoot || process.cwd());
  const manifestDirs = discoverManifestDirs(rootDir, config.ignoreDirs);
  if (manifestDirs.length > 0) {
    console.log(`扫描目录: ${rootDir}`);
    console.log(`共发现 ${manifestDirs.length} 个已初始化清单 (.pm-sync.json) 的项目:\n`);
    for (const dir of manifestDirs) {
      const m = loadManifest(dir);
      const groupPath = resolveEffectiveGroupPath(dir, m, config.workspaceRoot);
      console.log(`• [${m.name}] (${m.syncKey})`);
      console.log(`  目录: ${dir}`);
      console.log(`  分组: ${groupPath.length > 0 ? groupPath.join(' / ') : '未分组'}`);
      console.log(
        `  资产: 原型=${m.prototype} (${m.versions.prototype}) | PRD=${m.requirements ?? '无'} | 迭代=${m.iteration ?? '无'}\n`,
      );
    }
    return;
  }

  const projects = scanLocalProjects(rootDir, config.ignoreDirs ?? []);
  console.log(`扫描目录: ${rootDir}`);
  console.log(`共识别到 ${projects.length} 个未初始化的可同步原型项目:\n`);
  for (const p of projects) {
    console.log(`• [${p.name}] (${p.prototypeVersion})`);
    console.log(`  分组路径: ${p.groupPath.length > 0 ? p.groupPath.join(' / ') : '(根分组)'}`);
    console.log(`  原型源: ${p.prototypePath} (${p.prototypeType})`);
    console.log(`  需求文档: ${p.prdFile ?? '无'} | 迭代记录: ${p.changelogFile ?? '无'}\n`);
  }
}

function selectRegisteredDocsForPush(
  dirArg: string | undefined,
  allFlag: boolean,
  allEntries: DocumentSyncEntry[],
): DocumentSyncEntry[] {
  if (allEntries.length === 0) return [];
  if (allFlag) return allEntries;
  if (!dirArg) return [];
  const target = path.resolve(dirArg);
  return allEntries.filter((entry) => {
    const fp = path.resolve(entry.filePath);
    return fp === target || fp.startsWith(`${target}${path.sep}`);
  });
}

async function handlePush(
  dirArg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);
  const state = loadSyncState();
  const targets = selectTargets(config, strFlag(flags, 'target'));
  const targetArg = dirArg || strFlag(flags, 'dir');
  const allFlag = Boolean(flags.all);
  const includeDocs = !flags['no-docs'];

  let dirs: string[] = [];
  try {
    dirs = resolveProjectDirs(targetArg, allFlag, config);
  } catch (err) {
    if (!includeDocs) throw err;
  }

  const docManifest = includeDocs ? loadDocumentManifest() : { version: 1 as const, documents: [] };
  const docEntries = includeDocs
    ? selectRegisteredDocsForPush(targetArg, allFlag, docManifest.documents)
    : [];

  if (dirs.length === 0 && docEntries.length === 0) {
    console.log('未发现任何已初始化 (.pm-sync.json) 的项目目录或已登记的独立文档。');
    return;
  }

  const dryRun = Boolean(flags['dry-run']);
  const force = Boolean(flags.force);
  const targetNames = targets.map(([n]) => n).join(', ');
  const statusCache = new Map<string, SyncStatusResponse>();

  let created = 0;
  let updated = 0;
  let metaUpdated = 0;
  let skipped = 0;
  let failed = 0;

  if (dirs.length > 0) {
    console.log(
      `🚀 准备同步 ${dirs.length} 个原型项目到目标 [${targetNames}]${dryRun ? '（仅预览模式）' : ''}...\n`,
    );

    for (const dir of dirs) {
      const summary = await pushSingleProject(
        dir,
        { config, state, targets, statusCache },
        {
          force,
          dryRun,
          note: strFlag(flags, 'note'),
          protoVer: strFlag(flags, 'proto-ver'),
          reqVer: strFlag(flags, 'req-ver'),
          iterVer: strFlag(flags, 'iter-ver'),
        },
      );

      console.log(`📦 ${summary.name} (${summary.syncKey})`);
      for (const o of summary.outcomes) {
        const icon =
          o.status === 'created' || o.status === 'updated' || o.status === 'meta_updated'
            ? '✅'
            : o.status === 'skipped'
              ? '⏭️'
              : o.status === 'dry_run'
                ? '🔍'
                : '❌';
        const suffix = o.previewUrl && o.status !== 'skipped' ? ` → ${o.previewUrl}` : '';
        console.log(`   ${icon} [${o.targetName}] ${o.detail}${suffix}`);
        if (o.status === 'created') created += 1;
        else if (o.status === 'updated') updated += 1;
        else if (o.status === 'meta_updated') metaUpdated += 1;
        else if (o.status === 'skipped') skipped += 1;
        else if (o.status === 'failed') failed += 1;
      }
    }
  }

  let docCreated = 0;
  let docUpdated = 0;
  let docMeta = 0;
  let docSkipped = 0;
  let docUnsupported = 0;
  let docFailed = 0;

  if (docEntries.length > 0) {
    console.log(
      `\n📄 同步 ${docEntries.length} 份已登记独立文档到目标 [${targetNames}]${dryRun ? '（仅预览模式）' : ''}...`,
    );
    const docSummaries = await pushRegisteredDocuments(
      docEntries,
      { state, targets, statusCache },
      {
        force,
        dryRun,
        note: strFlag(flags, 'note'),
        adoptExisting: Boolean(flags.adopt),
      },
    );

    for (const s of docSummaries) {
      const hasInteresting = s.outcomes.some((o) => o.status !== 'skipped');
      if (hasInteresting || dryRun) {
        console.log(`📄 ${s.name} (${s.syncKey})`);
      }
      for (const o of s.outcomes) {
        if (hasInteresting || dryRun) {
          const icon =
            o.status === 'created' ||
            o.status === 'updated' ||
            o.status === 'meta_updated' ||
            o.status === 'adopted'
              ? '✅'
              : o.status === 'skipped'
                ? '⏭️'
                : o.status === 'dry_run'
                  ? '🔍'
                  : o.status === 'unsupported'
                    ? '⚠️'
                    : '❌';
          const suffix =
            o.previewUrl && o.status !== 'skipped' && o.status !== 'adopted'
              ? ` → ${o.previewUrl}`
              : '';
          console.log(`   ${icon} [${o.targetName}] ${o.detail}${suffix}`);
        }
        if (o.status === 'created') docCreated += 1;
        else if (o.status === 'updated') docUpdated += 1;
        else if (o.status === 'meta_updated' || o.status === 'adopted') docMeta += 1;
        else if (o.status === 'skipped') docSkipped += 1;
        else if (o.status === 'unsupported') docUnsupported += 1;
        else if (o.status === 'failed') docFailed += 1;
      }
    }
  }

  if (!dryRun) {
    saveSyncState(state);
  }

  if (dirs.length > 0) {
    console.log(
      `\n原型同步结束：新建 ${created}、更新 ${updated}、元信息 ${metaUpdated}、跳过 ${skipped}、失败 ${failed}。`,
    );
  }
  if (docEntries.length > 0) {
    const extra = docUnsupported > 0 ? `、未升级跳过 ${docUnsupported}` : '';
    console.log(
      `文档同步结束：新建 ${docCreated}、更新 ${docUpdated}、元信息/绑定 ${docMeta}、跳过 ${docSkipped}${extra}、失败 ${docFailed}。`,
    );
  }
  if (failed > 0 || docFailed > 0) {
    process.exitCode = 1;
  }
}

async function handleDocs(
  subcommand: string | undefined,
  arg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  if (!subcommand || subcommand === 'list') {
    const manifest = loadDocumentManifest();
    console.log(`独立文档同步清单 (${getGlobalDocumentsPath()}): 共 ${manifest.documents.length} 份\n`);
    for (const doc of manifest.documents) {
      const exists = fs.existsSync(doc.filePath);
      const grp = doc.groupPath.length > 0 ? doc.groupPath.join(' / ') : '未分组';
      console.log(`• ${doc.name} (${doc.syncKey}) [${grp}]`);
      console.log(`  文件: ${doc.filePath}${exists ? '' : ' ⚠️ 缺失'}`);
    }
    return;
  }

  if (subcommand === 'add') {
    if (!arg) {
      throw new Error('用法: pm-sync docs add <本地文件路径> --group "一级/二级" [--name "文档名称"]');
    }
    const resolved = path.resolve(arg);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`本地文件不存在: ${resolved}`);
    }
    const manifest = loadDocumentManifest();
    const existingIdx = manifest.documents.findIndex((d) => path.resolve(d.filePath) === resolved);
    const groupRaw = strFlag(flags, 'group') || '';
    const groupPath = groupRaw
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const colorsRaw = strFlag(flags, 'colors') || '';
    const groupColors = colorsRaw
      ? colorsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    const baseName = path.basename(resolved, path.extname(resolved));
    const entry: DocumentSyncEntry = {
      syncKey:
        strFlag(flags, 'key') ||
        (existingIdx >= 0 ? manifest.documents[existingIdx]!.syncKey : `doc_${generateSyncKey().replace(/^pms_/, '')}`),
      name: strFlag(flags, 'name') || baseName,
      filePath: resolved,
      groupPath,
      ...(groupColors ? { groupColors } : {}),
      ...(strFlag(flags, 'desc') ? { description: strFlag(flags, 'desc') } : {}),
    };
    if (existingIdx >= 0) {
      manifest.documents[existingIdx] = entry;
    } else {
      manifest.documents.push(entry);
    }
    saveDocumentManifest(manifest);
    console.log(`✅ 已登记文档: ${entry.name} (${entry.syncKey}) → [${groupPath.join(' / ') || '未分组'}]`);
    return;
  }

  if (subcommand === 'remove') {
    if (!arg) throw new Error('用法: pm-sync docs remove <syncKey或文档名称>');
    const manifest = loadDocumentManifest();
    const next = manifest.documents.filter((d) => d.syncKey !== arg && d.name !== arg);
    if (next.length === manifest.documents.length) {
      throw new Error(`未找到已登记文档: ${arg}`);
    }
    manifest.documents = next;
    saveDocumentManifest(manifest);
    console.log(`✅ 已从同步清单移除: ${arg}`);
    return;
  }

  if (subcommand === 'push') {
    const config = loadGlobalConfig(configPath);
    const state = loadSyncState();
    const targets = selectTargets(config, strFlag(flags, 'target'));
    const manifest = loadDocumentManifest();
    if (manifest.documents.length === 0) {
      console.log('尚未登记任何独立文档，请先运行 pm-sync docs add <文件> --group "分组路径"。');
      return;
    }
    const dryRun = Boolean(flags['dry-run']);
    const force = Boolean(flags.force);
    const adoptExisting = Boolean(flags.adopt);
    const targetNames = targets.map(([n]) => n).join(', ');
    console.log(
      `📄 准备同步 ${manifest.documents.length} 份独立文档到目标 [${targetNames}]${dryRun ? '（仅预览模式）' : ''}...\n`,
    );

    const summaries = await pushRegisteredDocuments(
      manifest.documents,
      { state, targets },
      {
        force,
        dryRun,
        adoptExisting,
        note: strFlag(flags, 'note'),
      },
    );

    let created = 0;
    let updated = 0;
    let meta = 0;
    let skipped = 0;
    let unsupported = 0;
    let failed = 0;

    for (const s of summaries) {
      console.log(`📄 ${s.name} (${s.syncKey})`);
      for (const o of s.outcomes) {
        const icon =
          o.status === 'created' ||
          o.status === 'updated' ||
          o.status === 'meta_updated' ||
          o.status === 'adopted'
            ? '✅'
            : o.status === 'skipped'
              ? '⏭️'
              : o.status === 'dry_run'
                ? '🔍'
                : o.status === 'unsupported'
                  ? '⚠️'
                  : '❌';
        const suffix = o.previewUrl && o.status !== 'skipped' ? ` → ${o.previewUrl}` : '';
        console.log(`   ${icon} [${o.targetName}] ${o.detail}${suffix}`);
        if (o.status === 'created') created += 1;
        else if (o.status === 'updated') updated += 1;
        else if (o.status === 'meta_updated' || o.status === 'adopted') meta += 1;
        else if (o.status === 'skipped') skipped += 1;
        else if (o.status === 'unsupported') unsupported += 1;
        else if (o.status === 'failed') failed += 1;
      }
    }

    if (!dryRun) {
      saveSyncState(state);
    }

    const extra = unsupported > 0 ? `、未升级跳过 ${unsupported}` : '';
    console.log(
      `\n文档同步结束：新建 ${created}、更新 ${updated}、元信息/绑定 ${meta}、跳过 ${skipped}${extra}、失败 ${failed}。`,
    );
    if (failed > 0) process.exitCode = 1;
    return;
  }

  if (subcommand === 'pull') {
    const config = loadGlobalConfig(configPath);
    const state = loadSyncState();
    const fromName = strFlag(flags, 'from') || strFlag(flags, 'target');
    const targets = selectTargets(config, fromName);
    const manifest = loadDocumentManifest();
    if (manifest.documents.length === 0) {
      console.log('尚未登记任何独立文档。');
      return;
    }
    const results = await pullRegisteredDocuments(
      manifest.documents,
      { state, targets },
      { force: Boolean(flags.force) },
    );
    saveSyncState(state);
    for (const r of results) {
      const icon = r.status === 'pulled' ? '✅' : r.status === 'skipped' ? '⏭️' : '❌';
      console.log(`${icon} ${r.name}: ${r.detail}`);
    }
    return;
  }

  throw new Error(`未知 docs 子命令: ${subcommand}（支持 list / add / remove / push / pull）`);
}

async function handlePull(
  dirArg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);
  const state = loadSyncState();
  const fromName = strFlag(flags, 'from') || strFlag(flags, 'target');
  const targets = selectTargets(config, fromName);
  const [targetName, targetCfg] = targets[0]!;
  const projectDir = path.resolve(dirArg || process.cwd());

  console.log(`⬇️  正在从目标 [${targetName}] (${targetCfg.url}) 拉回项目...`);
  const summary = await pullSingleProject(projectDir, targetName, targetCfg, config, state);
  saveSyncState(state);

  console.log(`✅ 已拉回项目: ${summary.name}`);
  for (const item of summary.filesUpdated) {
    console.log(`   • ${item}`);
  }
}

async function handleStatus(
  dirArg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);
  const state = loadSyncState();
  const targets = selectTargets(config, strFlag(flags, 'target'));

  const statusMap = new Map<string, SyncStatusResponse>();
  for (const [targetName, targetCfg] of targets) {
    const client = new PmSyncClient(targetCfg);
    try {
      const res = await client.getStatus();
      statusMap.set(targetName, res);
      console.log(
        `🌐 [${targetName}] ${targetCfg.url} — ${res.user.displayName} (@${res.user.username}) | 已同步 ${res.projects.length} 个原型 / ${(res.documents ?? []).length} 份文档 | 配额 ${formatBytes(res.user.usedBytes)} / ${formatBytes(res.user.quotaBytes)}`,
      );
    } catch (err) {
      console.log(
        `❌ [${targetName}] ${targetCfg.url} — 连接失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  let dirs: string[] = [];
  try {
    dirs = resolveProjectDirs(
      dirArg || strFlag(flags, 'dir'),
      Boolean(flags.all) || (!dirArg && !fs.existsSync(path.join(process.cwd(), MANIFEST_FILENAME))),
      config,
    );
  } catch {
    return;
  }

  if (dirs.length === 0) return;
  console.log(`\n本地项目状态 (${dirs.length} 个):\n`);

  for (const dir of dirs) {
    const manifest = loadManifest(dir);
    const groupPath = resolveEffectiveGroupPath(dir, manifest, config.workspaceRoot);
    let assets: ReturnType<typeof collectProjectAssets> | null = null;
    let assetError: string | null = null;
    try {
      assets = collectProjectAssets(dir, manifest);
    } catch (err) {
      assetError = err instanceof Error ? err.message : String(err);
    }

    console.log(`• ${manifest.name} (${manifest.syncKey}) [${groupPath.join(' / ') || '未分组'}]`);
    if (assetError || !assets) {
      console.log(`   ⚠️ 本地文件异常: ${assetError}`);
      continue;
    }
    if (assets.prototype.autoResolvedFrom) {
      console.log(
        `   🔁 检测到新修订入口: ${assets.prototype.autoResolvedFrom} → ${assets.prototype.relPath}${assets.prototype.detectedVersion ? ` (${assets.prototype.detectedVersion})` : ''}`,
      );
    }

    for (const [targetName] of targets) {
      const remote = statusMap.get(targetName);
      if (!remote) {
        console.log(`   ❌ [${targetName}] 远端不可达`);
        continue;
      }
      const mappedId = manifest.targets[targetName]?.projectId ?? null;
      const match =
        (mappedId && remote.projects.find((p) => p.id === mappedId)) ||
        remote.projects.find((p) => p.syncKey === manifest.syncKey);
      if (!match) {
        console.log(`   🆕 [${targetName}] 尚未同步（待首次创建）`);
        continue;
      }

      const lastState = state.projects[`${manifest.syncKey}::${targetName}`] ?? null;
      const diffs: string[] = [];
      if (!lastState || lastState.prototypeHash !== assets.prototype.hash) diffs.push('原型变更');
      if (assets.requirements && (!lastState || lastState.requirementsHash !== assets.requirements.hash)) {
        diffs.push('PRD变更');
      }
      if (assets.iteration && (!lastState || lastState.iterationHash !== assets.iteration.hash)) {
        diffs.push('迭代记录变更');
      }
      if (manifest.name !== match.name) diffs.push('名称变更');
      if (!lastState || !areStringArraysEqual(lastState.groupPath, groupPath)) diffs.push('分组变更');

      if (diffs.length === 0) {
        console.log(`   ✅ [${targetName}] 已同步 (v.${match.currentRevisionNumber})`);
      } else {
        console.log(
          `   📝 [${targetName}] 待同步: ${diffs.join('、')} (远端 v.${match.currentRevisionNumber})`,
        );
      }
    }
  }
}

async function handleWatch(
  dirArg: string | undefined,
  flags: Record<string, string | boolean>,
  configPath?: string,
): Promise<void> {
  const config = loadGlobalConfig(configPath);
  const targets = selectTargets(config, strFlag(flags, 'target'));
  const dirs = resolveProjectDirs(dirArg || strFlag(flags, 'dir'), Boolean(flags.all), config);
  const debounceMs = Math.max(300, Number(strFlag(flags, 'debounce') || 1200) || 1200);

  if (dirs.length === 0) {
    throw new Error('未找到可监听的项目目录');
  }

  console.log(
    `👀 正在监听 ${dirs.length} 个项目目录（目标: ${targets.map(([n]) => n).join(', ')}，防抖 ${debounceMs}ms，按 Ctrl+C 停止）...`,
  );

  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Set<string>();

  const schedulePush = (dir: string) => {
    const prev = timers.get(dir);
    if (prev) clearTimeout(prev);
    timers.set(
      dir,
      setTimeout(async () => {
        if (running.has(dir)) return;
        running.add(dir);
        try {
          const latestConfig = loadGlobalConfig(configPath);
          const state = loadSyncState();
          const summary = await pushSingleProject(dir, {
            config: latestConfig,
            state,
            targets: selectTargets(latestConfig, strFlag(flags, 'target')),
          });
          saveSyncState(state);
          const active = summary.outcomes.filter((o) => o.status !== 'skipped');
          if (active.length > 0) {
            console.log(`\n[${new Date().toLocaleTimeString()}] 🔄 ${summary.name}`);
            for (const o of active) {
              console.log(`   ${o.status === 'failed' ? '❌' : '✅'} [${o.targetName}] ${o.detail}`);
            }
          }
        } catch (err) {
          console.error(`监听同步出错 (${dir}):`, err instanceof Error ? err.message : String(err));
        } finally {
          running.delete(dir);
        }
      }, debounceMs),
    );
  };

  for (const dir of dirs) {
    fs.watch(dir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const base = path.basename(filename);
      if (base === MANIFEST_FILENAME || base === '.DS_Store' || base.startsWith('.')) return;
      schedulePush(dir);
    });
  }

  await new Promise(() => {
    // Keep process alive until SIGINT/SIGTERM
  });
}

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const [command, subcommand, third] = positionals;
  const configPath = strFlag(flags, 'config');

  if (!command || command === 'help' || flags.help) {
    printHelp();
    return;
  }

  switch (command) {
    case 'workspace':
      await handleWorkspace(subcommand, third, configPath);
      break;
    case 'target':
      await handleTarget(subcommand, third, flags, configPath);
      break;
    case 'init':
      handleInit(subcommand, flags);
      break;
    case 'scan':
      handleScan(subcommand, flags, configPath);
      break;
    case 'push':
      await handlePush(subcommand, flags, configPath);
      break;
    case 'sync':
      await handlePush(subcommand, { ...flags, all: flags.all ?? !subcommand }, configPath);
      break;
    case 'docs':
      await handleDocs(subcommand, third, flags, configPath);
      break;
    case 'pull':
      await handlePull(subcommand, flags, configPath);
      break;
    case 'status':
      await handleStatus(subcommand, flags, configPath);
      break;
    case 'watch':
      await handleWatch(subcommand, flags, configPath);
      break;
    default:
      throw new Error(`未知命令: ${command}（运行 pm-sync help 查看用法）`);
  }
}

main().catch((err) => {
  console.error(`❌ 错误: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
