import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// 1. departments
export const departments = sqliteTable('departments', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  parentId: text('parent_id'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 2. users
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  email: text('email'),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('member'), // super_admin | dept_admin | member
  status: text('status').notNull().default('active'), // active | disabled
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  quotaBytes: integer('quota_bytes').notNull().default(500 * 1024 * 1024),
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
  lastLoginAt: text('last_login_at'),
  deletedAt: text('deleted_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 3. user_department_scopes
export const userDepartmentScopes = sqliteTable(
  'user_department_scopes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: text('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.departmentId] })],
);

// 4. invitations
export const invitations = sqliteTable('invitations', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  role: text('role').notNull().default('member'),
  maxUses: integer('max_uses').notNull().default(10),
  usedCount: integer('used_count').notNull().default(0),
  expiresAt: text('expires_at'),
  note: text('note').notNull().default(''),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
});

// 5. sync_tokens
export const syncTokens = sqliteTable('sync_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull(),
});

// 6. prototype_groups
export const prototypeGroups = sqliteTable('prototype_groups', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  parentId: text('parent_id'),
  color: text('color').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 7. categories
export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  parentId: text('parent_id'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 8. projects
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  groupId: text('group_id').references(() => prototypeGroups.id, { onDelete: 'set null' }),
  categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  visibility: text('visibility').notNull().default('private'), // private | public
  entryFile: text('entry_file').notNull().default('index.html'),
  prototypeFileName: text('prototype_file_name').notNull().default(''),
  prdFileName: text('prd_file_name').notNull().default(''),
  changelogFileName: text('changelog_file_name').notNull().default(''),
  prototypeVersion: text('prototype_version').notNull().default('v1.0'),
  prdVersion: text('prd_version').notNull().default(''),
  changelogVersion: text('changelog_version').notNull().default(''),
  prdContent: text('prd_content').notNull().default(''),
  changelogContent: text('changelog_content').notNull().default(''),
  sizeBytes: integer('size_bytes').notNull().default(0),
  currentRevisionNumber: integer('current_revision_number').notNull().default(1),
  previewStatus: text('preview_status').notNull().default('idle'),
  previewUpdatedAt: text('preview_updated_at'),
  shareEnabled: integer('share_enabled', { mode: 'boolean' }).notNull().default(false),
  shareCode: text('share_code').notNull().unique(),
  sharePasswordEnc: text('share_password_enc'),
  shareExpiresAt: text('share_expires_at'),
  shareVersion: integer('share_version').notNull().default(1),
  syncKey: text('sync_key'),
  pv: integer('pv').notNull().default(0),
  uv: integer('uv').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 9. project_revisions
export const projectRevisions = sqliteTable('project_revisions', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revisionNumber: integer('revision_number').notNull(),
  action: text('action').notNull().default('update'), // create | update | restore
  restoredFromRevisionId: text('restored_from_revision_id'),
  restoredFromRevisionNumber: integer('restored_from_revision_number'),
  operatorId: text('operator_id').references(() => users.id, { onDelete: 'set null' }),
  operatorName: text('operator_name').notNull().default('系统'),
  note: text('note').notNull().default(''),
  entryFile: text('entry_file').notNull().default('index.html'),
  prototypeFileName: text('prototype_file_name').notNull().default(''),
  prdFileName: text('prd_file_name').notNull().default(''),
  changelogFileName: text('changelog_file_name').notNull().default(''),
  prototypeVersion: text('prototype_version').notNull().default(''),
  prdVersion: text('prd_version').notNull().default(''),
  changelogVersion: text('changelog_version').notNull().default(''),
  prdContent: text('prd_content').notNull().default(''),
  changelogContent: text('changelog_content').notNull().default(''),
  hasPrototypeSnapshot: integer('has_prototype_snapshot', { mode: 'boolean' }).notNull().default(true),
  sizeBytes: integer('size_bytes').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

// 10. project_visits
export const projectVisits = sqliteTable('project_visits', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  visitorKey: text('visitor_key').notNull(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  source: text('source').notNull().default('workspace'), // workspace | share | revision
  visitDate: text('visit_date').notNull(), // YYYY-MM-DD
  createdAt: text('created_at').notNull(),
});

// 11. activity_events
export const activityEvents = sqliteTable('activity_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(), // project_create | project_update | project_restore | project_delete
  projectId: text('project_id'),
  projectName: text('project_name').notNull(),
  actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: text('actor_name').notNull(),
  eventDate: text('event_date').notNull(), // YYYY-MM-DD
  createdAt: text('created_at').notNull(),
});

// 12. login_logs
export const loginLogs = sqliteTable('login_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  username: text('username').notNull(),
  success: integer('success', { mode: 'boolean' }).notNull(),
  reason: text('reason'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: text('created_at').notNull(),
});

// 13. document_groups
export const documentGroups = sqliteTable('document_groups', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  parentId: text('parent_id'),
  color: text('color').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 14. documents
export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  groupId: text('group_id').references(() => documentGroups.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  fileName: text('file_name').notNull(),
  format: text('format').notNull(), // md | txt | doc | docx | ppt | pptx | xls | xlsx
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  version: text('version').notNull().default('v1.0'),
  sizeBytes: integer('size_bytes').notNull().default(0),
  currentRevisionNumber: integer('current_revision_number').notNull().default(1),
  previewExcerpt: text('preview_excerpt').notNull().default(''),
  previewMetaJson: text('preview_meta_json').notNull().default(''),
  textContent: text('text_content').notNull().default(''),
  hasPdfPreview: integer('has_pdf_preview', { mode: 'boolean' }).notNull().default(false),
  shareEnabled: integer('share_enabled', { mode: 'boolean' }).notNull().default(false),
  shareCode: text('share_code').notNull().unique(),
  sharePasswordEnc: text('share_password_enc'),
  shareExpiresAt: text('share_expires_at'),
  shareVersion: integer('share_version').notNull().default(1),
  syncKey: text('sync_key'),
  pv: integer('pv').notNull().default(0),
  uv: integer('uv').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 15. document_revisions
export const documentRevisions = sqliteTable('document_revisions', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  revisionNumber: integer('revision_number').notNull(),
  action: text('action').notNull().default('update'), // create | update | restore
  restoredFromRevisionId: text('restored_from_revision_id'),
  restoredFromRevisionNumber: integer('restored_from_revision_number'),
  operatorId: text('operator_id').references(() => users.id, { onDelete: 'set null' }),
  operatorName: text('operator_name').notNull().default('系统'),
  note: text('note').notNull().default(''),
  fileName: text('file_name').notNull(),
  format: text('format').notNull(),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  version: text('version').notNull().default(''),
  sizeBytes: integer('size_bytes').notNull().default(0),
  previewExcerpt: text('preview_excerpt').notNull().default(''),
  previewMetaJson: text('preview_meta_json').notNull().default(''),
  textContent: text('text_content').notNull().default(''),
  hasPdfPreview: integer('has_pdf_preview', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

// 16. document_visits
export const documentVisits = sqliteTable('document_visits', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  visitorKey: text('visitor_key').notNull(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  source: text('source').notNull().default('workspace'), // workspace | share | revision
  visitDate: text('visit_date').notNull(), // YYYY-MM-DD
  createdAt: text('created_at').notNull(),
});

export const schema = {
  departments,
  users,
  userDepartmentScopes,
  invitations,
  syncTokens,
  prototypeGroups,
  categories,
  projects,
  projectRevisions,
  projectVisits,
  activityEvents,
  loginLogs,
  documentGroups,
  documents,
  documentRevisions,
  documentVisits,
};
