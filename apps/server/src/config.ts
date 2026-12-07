import fs from 'node:fs';
import path from 'node:path';
import { normalizeBasePath } from '@pm-doc-hub/shared';

export interface AppConfig {
  host: string;
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  basePath: string;
  prototypeOrigin: string | null;
  dataDir: string;
  jwtSecret: string;
  encryptionKey: string;
  allowedOrigins: string[];
  initAdminUsername: string;
  initAdminPassword: string;
  initAdminDisplayName: string;
  defaultUserQuotaBytes: number;
  diskBudgetBytes: number;
  diskReserveBytes: number;
  backupEnabled: boolean;
  backupIntervalHours: number;
  backupRetentionCount: number;
  chromePath: string | null;
  previewTimeoutMs: number;
  previewConcurrency: number;
  webDistDir: string;
}

const DEV_JWT_SECRET = 'pm-doc-hub-dev-jwt-secret-change-in-production-32chars';
const DEV_ENCRYPTION_KEY = 'pm-doc-hub-dev-aes-secret-change-in-production-32chars';
export const DEV_INIT_ADMIN_PASSWORD = 'Admin@123456';

const INSECURE_PLACEHOLDER_SECRETS = new Set([
  DEV_JWT_SECRET,
  DEV_ENCRYPTION_KEY,
  'please-change-jwt-secret-in-production-32chars',
  'please-change-aes-key-in-production-32chars',
  'change-me',
  'changeme',
]);

export function isInsecureProductionSecret(secret: string): boolean {
  const trimmed = secret.trim();
  if (trimmed.length < 32) return true;
  if (INSECURE_PLACEHOLDER_SECRETS.has(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('change-in-production') ||
    lower.includes('please-change') ||
    lower.includes('replace-with') ||
    lower.includes('default-secret')
  ) {
    return true;
  }
  return false;
}

function normalizeOptionalOrigin(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`PROTOTYPE_ORIGIN 必须为 http 或 https 源: ${trimmed}`);
    }
    return parsed.origin;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('PROTOTYPE_ORIGIN')) throw err;
    throw new Error(`PROTOTYPE_ORIGIN 格式无效: ${trimmed}`);
  }
}

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const cwd = process.cwd();
  loadEnvFile(path.resolve(cwd, '.env'));
  loadEnvFile(path.resolve(cwd, '.env.local'));
  // Also check monorepo root when running from apps/server
  loadEnvFile(path.resolve(cwd, '../../.env'));
  loadEnvFile(path.resolve(cwd, '../../.env.local'));

  const env = process.env;
  const nodeEnv = overrides.nodeEnv ?? env.NODE_ENV ?? 'development';
  const isProduction = overrides.isProduction ?? nodeEnv === 'production';
  const defaultRoot = fs.existsSync(path.resolve(cwd, 'apps/web/dist'))
    ? cwd
    : path.resolve(cwd, '../..');

  const dataDir = path.resolve(overrides.dataDir ?? env.DATA_DIR ?? path.join(defaultRoot, 'data'));
  const webDistDir = path.resolve(
    overrides.webDistDir ?? env.WEB_DIST_DIR ?? path.join(defaultRoot, 'apps/web/dist'),
  );

  const allowedOriginsRaw = env.ALLOWED_ORIGINS || '';
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const defaultQuotaMb = Number(env.DEFAULT_USER_QUOTA_MB || 500);
  const diskBudgetGb = Number(env.DISK_BUDGET_GB || 50);
  const diskReserveGb = Number(env.DISK_RESERVE_GB || 5);

  const rawJwtSecret = overrides.jwtSecret ?? env.JWT_SECRET;
  const rawEncryptionKey = overrides.encryptionKey ?? env.ENCRYPTION_KEY;

  let jwtSecret: string;
  let encryptionKey: string;

  if (isProduction) {
    if (!rawJwtSecret || isInsecureProductionSecret(rawJwtSecret)) {
      throw new Error(
        '生产环境必须配置独立的强随机 JWT_SECRET（至少 32 位，禁止使用缺失值或公开占位默认值）',
      );
    }
    if (!rawEncryptionKey || isInsecureProductionSecret(rawEncryptionKey)) {
      throw new Error(
        '生产环境必须配置独立的强随机 ENCRYPTION_KEY（至少 32 位，禁止使用缺失值或公开占位默认值）',
      );
    }
    jwtSecret = rawJwtSecret.trim();
    encryptionKey = rawEncryptionKey.trim();
  } else {
    jwtSecret = rawJwtSecret || DEV_JWT_SECRET;
    encryptionKey = rawEncryptionKey || DEV_ENCRYPTION_KEY;
  }

  const initAdminPassword =
    overrides.initAdminPassword ??
    env.INIT_ADMIN_PASSWORD ??
    (isProduction ? '' : DEV_INIT_ADMIN_PASSWORD);

  return {
    host: overrides.host ?? env.HOST ?? '0.0.0.0',
    port: overrides.port ?? Number(env.PORT || 3080),
    nodeEnv,
    isProduction,
    basePath: normalizeBasePath(overrides.basePath ?? env.BASE_PATH),
    prototypeOrigin: normalizeOptionalOrigin(
      overrides.prototypeOrigin !== undefined ? overrides.prototypeOrigin : env.PROTOTYPE_ORIGIN,
    ),
    dataDir,
    jwtSecret,
    encryptionKey,
    allowedOrigins: overrides.allowedOrigins ?? allowedOrigins,
    initAdminUsername: overrides.initAdminUsername ?? env.INIT_ADMIN_USERNAME ?? 'admin',
    initAdminPassword,
    initAdminDisplayName:
      overrides.initAdminDisplayName ?? env.INIT_ADMIN_DISPLAY_NAME ?? '系统管理员',
    defaultUserQuotaBytes:
      overrides.defaultUserQuotaBytes ??
      Math.max(50, Number.isFinite(defaultQuotaMb) ? defaultQuotaMb : 500) * 1024 * 1024,
    diskBudgetBytes:
      overrides.diskBudgetBytes ??
      Math.max(1, Number.isFinite(diskBudgetGb) ? diskBudgetGb : 50) * 1024 * 1024 * 1024,
    diskReserveBytes:
      overrides.diskReserveBytes ??
      Math.max(1, Number.isFinite(diskReserveGb) ? diskReserveGb : 5) * 1024 * 1024 * 1024,
    backupEnabled: overrides.backupEnabled ?? (env.BACKUP_ENABLED ?? 'true') !== 'false',
    backupIntervalHours: overrides.backupIntervalHours ?? Math.max(1, Number(env.BACKUP_INTERVAL_HOURS || 24)),
    backupRetentionCount: overrides.backupRetentionCount ?? Math.max(1, Number(env.BACKUP_RETENTION_COUNT || 7)),
    chromePath: overrides.chromePath ?? (env.CHROME_PATH?.trim() || null),
    previewTimeoutMs: overrides.previewTimeoutMs ?? Math.max(3000, Number(env.PREVIEW_TIMEOUT_MS || 15000)),
    previewConcurrency:
      overrides.previewConcurrency ??
      Math.min(8, Math.max(1, Math.floor(Number(env.PREVIEW_CONCURRENCY || 3) || 3))),
    webDistDir,
  };
}
