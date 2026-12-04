import type {
  ActivityType,
  DocumentKind,
  PreviewStatus,
  ProjectVisibility,
  RevisionAction,
  UserRole,
  UserStatus,
} from './constants.js';

export interface DepartmentItem {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  userCount?: number;
  projectCount?: number;
}

export interface UserSummary {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  departmentId: string | null;
  departmentName: string | null;
  quotaBytes: number;
  usedBytes: number;
  mustChangePassword: boolean;
  managedDepartmentIds: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AuthSessionResponse {
  user: UserSummary;
}

export interface PrototypeGroupItem {
  id: string;
  userId: string;
  name: string;
  parentId: string | null;
  color: string;
  sortOrder: number;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryItem {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  selfCount?: number;
  totalCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectItem {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  departmentId: string | null;
  departmentName: string | null;
  groupId: string | null;
  groupName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string;
  visibility: ProjectVisibility;
  entryFile: string;
  prototypeFileName: string;
  prdFileName: string;
  changelogFileName: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  hasPrd: boolean;
  hasChangelog: boolean;
  sizeBytes: number;
  currentRevisionNumber: number;
  previewStatus: PreviewStatus;
  previewUpdatedAt: string | null;
  shareEnabled: boolean;
  shareCode: string;
  shareHasPassword: boolean;
  shareExpiresAt: string | null;
  shareVersion: number;
  syncKey: string | null;
  pv: number;
  uv: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectShareDetail {
  projectId: string;
  shareEnabled: boolean;
  shareCode: string;
  sharePath: string;
  shareHasPassword: boolean;
  sharePassword: string | null;
  shareExpiresAt: string | null;
  shareVersion: number;
}

export interface ProjectRevisionItem {
  id: string;
  projectId: string;
  revisionNumber: number;
  action: RevisionAction;
  restoredFromRevisionId: string | null;
  restoredFromRevisionNumber: number | null;
  operatorId: string | null;
  operatorName: string;
  note: string;
  entryFile: string;
  prototypeFileName: string;
  prdFileName: string;
  changelogFileName: string;
  prototypeVersion: string;
  prdVersion: string;
  changelogVersion: string;
  hasPrototypeSnapshot: boolean;
  hasPrd: boolean;
  hasChangelog: boolean;
  sizeBytes: number;
  createdAt: string;
}

export interface ProjectDocumentResponse {
  projectId: string;
  projectName: string;
  entryFile: string;
  kind: DocumentKind;
  revisionId: string | null;
  revisionNumber: number;
  version: string;
  content: string;
  updatedAt: string;
  hasPrd: boolean;
  hasChangelog: boolean;
  revisions: Array<{
    id: string;
    revisionNumber: number;
    action: RevisionAction;
    prdVersion: string;
    changelogVersion: string;
    hasPrd: boolean;
    hasChangelog: boolean;
    createdAt: string;
  }>;
}

export interface InvitationItem {
  id: string;
  code: string;
  departmentId: string | null;
  departmentName: string | null;
  role: UserRole;
  maxUses: number;
  usedCount: number;
  expiresAt: string | null;
  note: string;
  isActive: boolean;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
}

export interface SyncTokenItem {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface LoginLogItem {
  id: string;
  userId: string | null;
  username: string;
  success: boolean;
  reason: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface BackupStatusInfo {
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastBackupSizeBytes: number;
  lastStatus: 'never' | 'success' | 'failed';
  lastError: string | null;
  backupCount: number;
  retentionCount: number;
  backups: Array<{
    fileName: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

export interface AnalyticsOverviewResponse {
  summary: {
    projectCount: number;
    publicProjectCount: number;
    userCount: number;
    activeUserCount: number;
    totalPv: number;
    totalUv: number;
    uploadsLast30Days: number;
    updatesLast30Days: number;
  };
  trend14Days: Array<{
    date: string;
    pv: number;
    uv: number;
    uploads: number;
    updates: number;
  }>;
  topProjects: Array<{
    id: string;
    name: string;
    ownerName: string;
    visibility: ProjectVisibility;
    pv: number;
    uv: number;
    updatedAt: string;
  }>;
  storage: {
    dataDirBytes: number;
    dbBytes: number;
    prototypesBytes: number;
    previewsBytes: number;
    backupsBytes: number;
    budgetBytes: number;
    reserveBytes: number;
    diskFreeBytes: number | null;
    diskTotalBytes: number | null;
    warningLevel: 'normal' | 'warning' | 'critical';
    warningMessage: string | null;
  };
  backup: BackupStatusInfo;
  recentActivities: Array<{
    id: string;
    type: ActivityType;
    projectName: string;
    actorName: string;
    createdAt: string;
  }>;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
