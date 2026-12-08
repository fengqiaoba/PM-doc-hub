import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import type { AppConfig } from '../config.js';
import { DEV_INIT_ADMIN_PASSWORD } from '../config.js';
import { hashPassword } from '../security/password.js';
import type { AppDatabase } from './index.js';
import { categories, departments, users } from './schema.js';

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  quota_bytes INTEGER NOT NULL DEFAULT 524288000,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_department_scopes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, department_id)
);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'member',
  max_uses INTEGER NOT NULL DEFAULT 10,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prototype_groups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_id TEXT,
  color TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  group_id TEXT REFERENCES prototype_groups(id) ON DELETE SET NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  entry_file TEXT NOT NULL DEFAULT 'index.html',
  prototype_file_name TEXT NOT NULL DEFAULT '',
  prd_file_name TEXT NOT NULL DEFAULT '',
  changelog_file_name TEXT NOT NULL DEFAULT '',
  prototype_version TEXT NOT NULL DEFAULT 'v1.0',
  prd_version TEXT NOT NULL DEFAULT '',
  changelog_version TEXT NOT NULL DEFAULT '',
  prd_content TEXT NOT NULL DEFAULT '',
  changelog_content TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  current_revision_number INTEGER NOT NULL DEFAULT 1,
  preview_status TEXT NOT NULL DEFAULT 'idle',
  preview_updated_at TEXT,
  share_enabled INTEGER NOT NULL DEFAULT 0,
  share_code TEXT NOT NULL UNIQUE,
  share_password_enc TEXT,
  share_expires_at TEXT,
  share_version INTEGER NOT NULL DEFAULT 1,
  sync_key TEXT,
  pv INTEGER NOT NULL DEFAULT 0,
  uv INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  action TEXT NOT NULL DEFAULT 'update',
  restored_from_revision_id TEXT,
  restored_from_revision_number INTEGER,
  operator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  operator_name TEXT NOT NULL DEFAULT '系统',
  note TEXT NOT NULL DEFAULT '',
  entry_file TEXT NOT NULL DEFAULT 'index.html',
  prototype_file_name TEXT NOT NULL DEFAULT '',
  prd_file_name TEXT NOT NULL DEFAULT '',
  changelog_file_name TEXT NOT NULL DEFAULT '',
  prototype_version TEXT NOT NULL DEFAULT '',
  prd_version TEXT NOT NULL DEFAULT '',
  changelog_version TEXT NOT NULL DEFAULT '',
  prd_content TEXT NOT NULL DEFAULT '',
  changelog_content TEXT NOT NULL DEFAULT '',
  has_prototype_snapshot INTEGER NOT NULL DEFAULT 1,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_visits (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  visitor_key TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'workspace',
  visit_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  project_id TEXT,
  project_name TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  event_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  success INTEGER NOT NULL,
  reason TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_groups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_id TEXT,
  color TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
  group_id TEXT REFERENCES document_groups(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  format TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  version TEXT NOT NULL DEFAULT 'v1.0',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  current_revision_number INTEGER NOT NULL DEFAULT 1,
  preview_excerpt TEXT NOT NULL DEFAULT '',
  preview_meta_json TEXT NOT NULL DEFAULT '',
  text_content TEXT NOT NULL DEFAULT '',
  has_pdf_preview INTEGER NOT NULL DEFAULT 0,
  share_enabled INTEGER NOT NULL DEFAULT 0,
  share_code TEXT NOT NULL UNIQUE,
  share_password_enc TEXT,
  share_expires_at TEXT,
  share_version INTEGER NOT NULL DEFAULT 1,
  sync_key TEXT,
  pv INTEGER NOT NULL DEFAULT 0,
  uv INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_revisions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  action TEXT NOT NULL DEFAULT 'update',
  restored_from_revision_id TEXT,
  restored_from_revision_number INTEGER,
  operator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  operator_name TEXT NOT NULL DEFAULT '系统',
  note TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  format TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  version TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  preview_excerpt TEXT NOT NULL DEFAULT '',
  preview_meta_json TEXT NOT NULL DEFAULT '',
  text_content TEXT NOT NULL DEFAULT '',
  has_pdf_preview INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_visits (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  visitor_key TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'workspace',
  visit_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_department ON users(department_id);
CREATE INDEX IF NOT EXISTS idx_prototype_groups_user ON prototype_groups(user_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);
CREATE INDEX IF NOT EXISTS idx_projects_department ON projects(department_id);
CREATE INDEX IF NOT EXISTS idx_projects_category ON projects(category_id);
CREATE INDEX IF NOT EXISTS idx_projects_visibility ON projects(visibility);
CREATE INDEX IF NOT EXISTS idx_projects_owner_sync_key ON projects(owner_id, sync_key);
CREATE INDEX IF NOT EXISTS idx_revisions_project ON project_revisions(project_id, revision_number);
CREATE INDEX IF NOT EXISTS idx_visits_project_date ON project_visits(project_id, visit_date);
CREATE INDEX IF NOT EXISTS idx_visits_project_visitor ON project_visits(project_id, visitor_key);
CREATE INDEX IF NOT EXISTS idx_activity_date ON activity_events(event_date);
CREATE INDEX IF NOT EXISTS idx_login_logs_created ON login_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_groups_user ON document_groups(user_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id);
CREATE INDEX IF NOT EXISTS idx_documents_department ON documents(department_id);
CREATE INDEX IF NOT EXISTS idx_documents_group ON documents(group_id);
CREATE INDEX IF NOT EXISTS idx_document_revisions_doc ON document_revisions(document_id, revision_number);
CREATE INDEX IF NOT EXISTS idx_document_visits_doc_date ON document_visits(document_id, visit_date);
CREATE INDEX IF NOT EXISTS idx_document_visits_doc_visitor ON document_visits(document_id, visitor_key);
`;

export async function runMigrationsAndSeed(
  sqlite: Database.Database,
  db: AppDatabase,
  config: AppConfig,
): Promise<void> {
  sqlite.exec(MIGRATION_SQL);

  // Additive schema migrations for existing SQLite databases
  const userCols = new Set(
    (sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!userCols.has('deleted_at')) {
    sqlite.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
  }

  const projectCols = new Set(
    (sqlite.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!projectCols.has('prototype_file_name')) {
    sqlite.exec("ALTER TABLE projects ADD COLUMN prototype_file_name TEXT NOT NULL DEFAULT ''");
  }
  if (!projectCols.has('prd_file_name')) {
    sqlite.exec("ALTER TABLE projects ADD COLUMN prd_file_name TEXT NOT NULL DEFAULT ''");
  }
  if (!projectCols.has('changelog_file_name')) {
    sqlite.exec("ALTER TABLE projects ADD COLUMN changelog_file_name TEXT NOT NULL DEFAULT ''");
  }

  const revisionCols = new Set(
    (sqlite.prepare('PRAGMA table_info(project_revisions)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!revisionCols.has('prototype_file_name')) {
    sqlite.exec(
      "ALTER TABLE project_revisions ADD COLUMN prototype_file_name TEXT NOT NULL DEFAULT ''",
    );
  }
  if (!revisionCols.has('prd_file_name')) {
    sqlite.exec("ALTER TABLE project_revisions ADD COLUMN prd_file_name TEXT NOT NULL DEFAULT ''");
  }
  if (!revisionCols.has('changelog_file_name')) {
    sqlite.exec(
      "ALTER TABLE project_revisions ADD COLUMN changelog_file_name TEXT NOT NULL DEFAULT ''",
    );
  }

  const documentCols = new Set(
    (sqlite.prepare('PRAGMA table_info(documents)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (documentCols.size > 0 && !documentCols.has('sync_key')) {
    sqlite.exec('ALTER TABLE documents ADD COLUMN sync_key TEXT');
  }
  sqlite.exec(
    'CREATE INDEX IF NOT EXISTS idx_documents_owner_sync_key ON documents(owner_id, sync_key)',
  );

  const existingUsers = db.select({ id: users.id }).from(users).limit(1).all();
  if (existingUsers.length > 0) return;

  const trimmedInitPassword = config.initAdminPassword.trim();
  const trimmedInitUsername = config.initAdminUsername.trim();
  if (config.isProduction) {
    const weakPasswords = new Set([
      DEV_INIT_ADMIN_PASSWORD.toLowerCase(),
      'admin123',
      'admin123456',
      '12345678',
      'password',
      trimmedInitUsername.toLowerCase(),
    ]);
    if (
      trimmedInitPassword.length < 8 ||
      weakPasswords.has(trimmedInitPassword.toLowerCase())
    ) {
      throw new Error(
        '生产环境首次初始化数据库时，必须通过 INIT_ADMIN_PASSWORD 设置独立的强初始管理员密码（至少 8 位且禁止使用公开默认密码 Admin@123456）',
      );
    }
  }

  const now = new Date().toISOString();
  const rootDeptId = crypto.randomUUID();
  db.insert(departments)
    .values({
      id: rootDeptId,
      name: '产品研发中心',
      parentId: null,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const passwordHash = await hashPassword(trimmedInitPassword || DEV_INIT_ADMIN_PASSWORD);
  db.insert(users)
    .values({
      id: crypto.randomUUID(),
      username: config.initAdminUsername,
      displayName: config.initAdminDisplayName,
      email: null,
      passwordHash,
      role: 'super_admin',
      status: 'active',
      departmentId: rootDeptId,
      quotaBytes: config.defaultUserQuotaBytes,
      mustChangePassword: false,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const existingCategories = db.select({ id: categories.id }).from(categories).limit(1).all();
  if (existingCategories.length === 0) {
    const defaultCats = ['核心产品', '增长运营', '中台工具'];
    defaultCats.forEach((name, idx) => {
      db.insert(categories)
        .values({
          id: crypto.randomUUID(),
          name,
          parentId: null,
          sortOrder: idx,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });
  }

  // Ensure seeded admin exists (sanity guard)
  const admin = db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, config.initAdminUsername))
    .get();
  if (!admin) {
    throw new Error('Failed to initialize default super administrator');
  }
}
