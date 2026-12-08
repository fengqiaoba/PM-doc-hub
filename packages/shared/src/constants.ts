export const USER_ROLES = ['super_admin', 'dept_admin', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const PROJECT_VISIBILITIES = ['private', 'public'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const REVISION_ACTIONS = ['create', 'update', 'restore'] as const;
export type RevisionAction = (typeof REVISION_ACTIONS)[number];

export const DOCUMENT_KINDS = ['prd', 'changelog'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_FILE_FORMATS = [
  'md',
  'txt',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
] as const;
export type DocumentFileFormat = (typeof DOCUMENT_FILE_FORMATS)[number];

export const DOCUMENT_ALLOWED_EXTENSIONS = [
  '.md',
  '.markdown',
  '.txt',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsx',
] as const;

export const DOCUMENT_FORMAT_LABELS: Record<DocumentFileFormat, string> = {
  md: 'Markdown',
  txt: 'TXT',
  doc: 'Word (DOC)',
  docx: 'Word (DOCX)',
  ppt: 'PPT',
  pptx: 'PPTX',
  xls: 'Excel (XLS)',
  xlsx: 'Excel (XLSX)',
};

export const PREVIEW_STATUSES = ['idle', 'queued', 'capturing', 'ready', 'failed'] as const;
export type PreviewStatus = (typeof PREVIEW_STATUSES)[number];

export const ACTIVITY_TYPES = [
  'project_create',
  'project_update',
  'project_restore',
  'project_delete',
  'document_create',
  'document_update',
  'document_restore',
  'document_delete',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface FolderColorOption {
  id: string;
  label: string;
  hex: string;
}

export const FOLDER_COLOR_PALETTE: readonly FolderColorOption[] = [
  { id: 'crimson', label: '绯红', hex: '#DC2626' },
  { id: 'darkred', label: '暗红', hex: '#991B1B' },
  { id: 'orange', label: '活力橙', hex: '#F97316' },
  { id: 'caramel', label: '焦糖棕', hex: '#B45309' },
  { id: 'gold', label: '明金黄', hex: '#EAB308' },
  { id: 'lime', label: '青柠绿', hex: '#84CC16' },
  { id: 'emerald', label: '翡翠绿', hex: '#16A34A' },
  { id: 'forest', label: '深森绿', hex: '#166534' },
  { id: 'teal', label: '松石青', hex: '#0D9488' },
  { id: 'cyan', label: '湖水青', hex: '#06B6D4' },
  { id: 'sky', label: '天空蓝', hex: '#0284C7' },
  { id: 'royal', label: '宝石蓝', hex: '#2563EB' },
  { id: 'navy', label: '藏青蓝', hex: '#1E3A8A' },
  { id: 'indigo', label: '靛蓝紫', hex: '#4F46E5' },
  { id: 'violet', label: '紫罗兰', hex: '#7C3AED' },
  { id: 'orchid', label: '丁香紫', hex: '#C026D3' },
  { id: 'rose', label: '玫红', hex: '#DB2777' },
  { id: 'chestnut', label: '栗木棕', hex: '#78350F' },
  { id: 'slate', label: '石板灰', hex: '#64748B' },
  { id: 'charcoal', label: '炭黑', hex: '#1E293B' },
] as const;

export const DEFAULT_FOLDER_COLOR = '';

export const MAX_MARKDOWN_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_DOCUMENT_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PROTOTYPE_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB
export const DEFAULT_USER_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB
export const SYNC_TOKEN_PREFIX = 'pmh_';

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: '超级管理员',
  dept_admin: '部门管理员',
  member: '普通成员',
};

export const REVISION_ACTION_LABELS: Record<RevisionAction, string> = {
  create: '首次创建',
  update: '更新发布',
  restore: '版本恢复',
};
