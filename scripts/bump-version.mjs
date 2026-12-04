#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const rawArg = (process.argv[2] || '').trim().replace(/^v/i, '');
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

if (!rawArg || !SEMVER_RE.test(rawArg)) {
  console.error('用法: npm run version:bump -- <semver>');
  console.error('示例: npm run version:bump -- 1.0.1');
  console.error('      npm run version:bump -- 1.1.0-beta.1');
  process.exit(1);
}

const packageFiles = [
  'package.json',
  'packages/shared/package.json',
  'packages/cli/package.json',
  'apps/server/package.json',
  'apps/web/package.json',
];

for (const rel of packageFiles) {
  const fullPath = path.join(rootDir, rel);
  const pkg = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const prev = pkg.version;
  pkg.version = rawArg;
  fs.writeFileSync(fullPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  console.log(`Updated ${rel}: ${prev} -> ${rawArg}`);
}

const lockPath = path.join(rootDir, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  lock.version = rawArg;
  if (lock.packages) {
    for (const key of ['', 'packages/shared', 'packages/cli', 'apps/server', 'apps/web']) {
      if (lock.packages[key]) {
        lock.packages[key].version = rawArg;
      }
    }
  }
  fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
  console.log(`Updated package-lock.json -> ${rawArg}`);
}

console.log(`\n版本号已统一同步至 v${rawArg}。`);
console.log('接下来请：');
console.log(`  1. 在 CHANGELOG.md 补充 [${rawArg}] 变更记录`);
console.log('  2. 执行 npm run build && npm run typecheck && npm run lint && npm test');
console.log(`  3. 提交并打标签推送: git tag -a v${rawArg} -m "Release v${rawArg}" && git push origin main --follow-tags`);
