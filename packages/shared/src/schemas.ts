import { z } from 'zod';
import {
  DEFAULT_FOLDER_COLOR,
  PROJECT_VISIBILITIES,
  USER_ROLES,
  USER_STATUSES,
} from './constants.js';

const hexColorRegex = /^#[0-9a-fA-F]{6}$/;

export const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入账号').max(64),
  password: z.string().min(1, '请输入密码').max(128),
  captchaCode: z.string().trim().min(1, '请输入验证码').max(16),
  captchaToken: z.string().min(1, '验证码凭证缺失'),
});

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '账号至少 3 个字符')
    .max(32, '账号最多 32 个字符')
    .regex(/^[a-zA-Z0-9._-]+$/, '账号仅支持字母、数字、点、下划线和短横线'),
  displayName: z.string().trim().min(1, '请输入姓名/昵称').max(64),
  email: z.string().trim().email('邮箱格式不正确').optional().or(z.literal('')),
  password: z.string().min(8, '密码至少 8 位').max(128),
  inviteCode: z.string().trim().min(4, '请输入邀请码').max(64),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码').max(128),
  newPassword: z.string().min(8, '新密码至少 8 位').max(128),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1, '请输入姓名/昵称').max(64),
  email: z.string().trim().email('邮箱格式不正确').optional().or(z.literal('')),
});

export const createSyncTokenSchema = z.object({
  name: z.string().trim().min(1, '请输入令牌名称').max(64),
});

const optionalHexColor = z
  .union([z.literal(''), z.string().regex(hexColorRegex, '请输入有效的 6 位十六进制颜色值，如 #EAB308')])
  .nullable()
  .optional();

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, '请输入分组名称').max(64),
  parentId: z.string().trim().nullable().optional(),
  color: optionalHexColor.transform((v) => (v ? v.toUpperCase() : DEFAULT_FOLDER_COLOR)),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(1, '请输入分组名称').max(64).optional(),
  parentId: z.string().trim().nullable().optional(),
  color: optionalHexColor.transform((v) =>
    v === undefined ? undefined : v ? v.toUpperCase() : '',
  ),
});

export const reorderSiblingSchema = z.object({
  direction: z.enum(['up', 'down']),
});

export const updateShareSchema = z.object({
  shareEnabled: z.boolean().optional(),
  shareExpiresAt: z.string().datetime().nullable().optional(),
  sharePassword: z.string().max(64).nullable().optional(),
  clearPassword: z.boolean().optional(),
  resetCode: z.boolean().optional(),
});

export const verifySharePasswordSchema = z.object({
  password: z.string().min(1, '请输入访问密码').max(64),
});

export const restoreRevisionSchema = z.object({
  note: z.string().trim().max(200).optional(),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, '请输入分类名称').max(64),
  parentId: z.string().trim().nullable().optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1, '请输入分类名称').max(64).optional(),
  parentId: z.string().trim().nullable().optional(),
});

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(1, '请输入部门名称').max(64),
  parentId: z.string().trim().nullable().optional(),
});

export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(1, '请输入部门名称').max(64).optional(),
  parentId: z.string().trim().nullable().optional(),
});

export const adminCreateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '账号至少 3 个字符')
    .max(32, '账号最多 32 个字符')
    .regex(/^[a-zA-Z0-9._-]+$/, '账号仅支持字母、数字、点、下划线和短横线'),
  displayName: z.string().trim().min(1, '请输入姓名/昵称').max(64),
  email: z.string().trim().email('邮箱格式不正确').optional().or(z.literal('')),
  password: z.string().min(8, '临时密码至少 8 位').max(128),
  role: z.enum(USER_ROLES).default('member'),
  departmentId: z.string().trim().nullable().optional(),
  managedDepartmentIds: z.array(z.string().trim()).optional().default([]),
  quotaMb: z.number().int().min(50).max(102400).optional().default(500),
  mustChangePassword: z.boolean().optional().default(true),
});

export const adminUpdateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  email: z.string().trim().email('邮箱格式不正确').optional().or(z.literal('')),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  departmentId: z.string().trim().nullable().optional(),
  managedDepartmentIds: z.array(z.string().trim()).optional(),
  quotaMb: z.number().int().min(50).max(102400).optional(),
});

export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8, '临时密码至少 8 位').max(128),
  mustChangePassword: z.boolean().optional().default(true),
});

export const createInvitationSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/, '邀请码仅支持字母、数字、下划线和短横线')
    .optional(),
  departmentId: z.string().trim().nullable().optional(),
  role: z.enum(USER_ROLES).default('member'),
  maxUses: z.number().int().min(1).max(10000).default(10),
  expiresAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(200).optional().default(''),
});

export const updateInvitationSchema = z.object({
  isActive: z.boolean().optional(),
  maxUses: z.number().int().min(1).max(10000).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(200).optional(),
});

export const updateProjectMetaSchema = z.object({
  name: z.string().trim().min(1, '请输入项目名称').max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  visibility: z.enum(PROJECT_VISIBILITIES).optional(),
  groupId: z.string().trim().nullable().optional(),
  categoryId: z.string().trim().nullable().optional(),
  prototypeVersion: z.string().trim().max(32).optional(),
  prdVersion: z.string().trim().max(32).optional(),
  changelogVersion: z.string().trim().max(32).optional(),
});

export const updateDocumentMetaSchema = z.object({
  name: z.string().trim().min(1, '请输入文档名称').max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  groupId: z.string().trim().nullable().optional(),
  version: z.string().trim().max(32).optional(),
});

export const syncEnsureGroupsSchema = z.object({
  pathSegments: z.array(z.string().trim().min(1).max(64)).min(1).max(8),
  color: z.string().regex(hexColorRegex).optional(),
  colors: z.array(optionalHexColor).max(8).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type UpdateShareInput = z.infer<typeof updateShareSchema>;
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
