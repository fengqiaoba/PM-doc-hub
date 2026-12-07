import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
} from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { invitations, loginLogs, users } from '../db/schema.js';
import { createSvgCaptcha, verifySvgCaptcha } from '../security/captcha.js';
import {
  clearSessionCookie,
  loadUserSummary,
  requireAuth,
  setSessionCookie,
} from '../security/guards.js';
import { signSessionToken } from '../security/jwt.js';
import { hashPassword, verifyPassword } from '../security/password.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const prefix = `${config.basePath}/api/auth`;

  app.get(`${prefix}/captcha`, async () => {
    const captcha = await createSvgCaptcha(config.jwtSecret);
    return captcha;
  });

  app.post(`${prefix}/login`, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '登录参数无效' });
    }

    const { username, password, captchaCode, captchaToken } = parsed.data;
    const ip = request.ip || null;
    const userAgent = request.headers['user-agent'] || null;

    const writeLoginLog = (userId: string | null, success: boolean, reason: string | null) => {
      db.insert(loginLogs)
        .values({
          id: crypto.randomUUID(),
          userId,
          username,
          success,
          reason,
          ip,
          userAgent,
          createdAt: new Date().toISOString(),
        })
        .run();
    };

    const captchaValid = await verifySvgCaptcha(captchaCode, captchaToken, config.jwtSecret);
    if (!captchaValid) {
      writeLoginLog(null, false, '图形验证码错误或已过期');
      return reply.code(400).send({ error: '图形验证码错误或已过期' });
    }

    const userRow = db
      .select()
      .from(users)
      .where(and(eq(users.username, username), isNull(users.deletedAt)))
      .get();
    if (!userRow) {
      writeLoginLog(null, false, '账号不存在');
      return reply.code(401).send({ error: '账号或密码错误' });
    }

    if (userRow.status !== 'active') {
      writeLoginLog(userRow.id, false, '账号已停用');
      return reply.code(403).send({ error: '账号已被停用，请联系管理员' });
    }

    const passwordOk = await verifyPassword(password, userRow.passwordHash);
    if (!passwordOk) {
      writeLoginLog(userRow.id, false, '密码错误');
      return reply.code(401).send({ error: '账号或密码错误' });
    }

    const now = new Date().toISOString();
    db.update(users)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, userRow.id))
      .run();

    writeLoginLog(userRow.id, true, null);

    const token = await signSessionToken(
      { sub: userRow.id, username: userRow.username, role: userRow.role },
      config.jwtSecret,
    );
    setSessionCookie(reply, token, config);

    const summary = loadUserSummary(db, userRow.id)!;
    return { user: summary };
  });

  app.post(`${prefix}/register`, async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '注册参数无效' });
    }

    const { username, displayName, email, password, inviteCode } = parsed.data;

    // Fast pre-checks before running expensive password hashing
    const existing = db.select({ id: users.id }).from(users).where(eq(users.username, username)).get();
    if (existing) {
      return reply.code(409).send({ error: '该账号名已被占用' });
    }

    const preInvite = db.select().from(invitations).where(eq(invitations.code, inviteCode)).get();
    if (!preInvite) {
      return reply.code(400).send({ error: '邀请码不存在' });
    }
    if (!preInvite.isActive) {
      return reply.code(400).send({ error: '该邀请码已被停用' });
    }
    if (preInvite.expiresAt && new Date(preInvite.expiresAt).getTime() < Date.now()) {
      return reply.code(400).send({ error: '该邀请码已过期' });
    }
    if (preInvite.usedCount >= preInvite.maxUses) {
      return reply.code(400).send({ error: '该邀请码使用次数已用尽' });
    }

    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();

    class RegisterHttpError extends Error {
      constructor(
        public readonly statusCode: number,
        message: string,
      ) {
        super(message);
      }
    }

    let registeredRole = preInvite.role;

    try {
      db.transaction(
        (tx) => {
          const dupUser = tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.username, username))
            .get();
          if (dupUser) {
            throw new RegisterHttpError(409, '该账号名已被占用');
          }

          const inviteRow = tx
            .select()
            .from(invitations)
            .where(eq(invitations.code, inviteCode))
            .get();
          if (!inviteRow) {
            throw new RegisterHttpError(400, '邀请码不存在');
          }
          if (!inviteRow.isActive) {
            throw new RegisterHttpError(400, '该邀请码已被停用');
          }
          if (inviteRow.expiresAt && new Date(inviteRow.expiresAt).getTime() < Date.now()) {
            throw new RegisterHttpError(400, '该邀请码已过期');
          }
          if (inviteRow.usedCount >= inviteRow.maxUses) {
            throw new RegisterHttpError(400, '该邀请码使用次数已用尽');
          }

          const updated = tx
            .update(invitations)
            .set({ usedCount: sql`${invitations.usedCount} + 1` })
            .where(
              and(
                eq(invitations.id, inviteRow.id),
                eq(invitations.isActive, true),
                sql`${invitations.usedCount} < ${invitations.maxUses}`,
              ),
            )
            .returning({
              id: invitations.id,
              role: invitations.role,
              departmentId: invitations.departmentId,
            })
            .get();

          if (!updated) {
            throw new RegisterHttpError(400, '该邀请码使用次数已用尽或已失效');
          }

          registeredRole = updated.role;

          tx.insert(users)
            .values({
              id: userId,
              username,
              displayName,
              email: email || null,
              passwordHash,
              role: updated.role,
              status: 'active',
              departmentId: updated.departmentId,
              quotaBytes: config.defaultUserQuotaBytes,
              mustChangePassword: false,
              lastLoginAt: now,
              createdAt: now,
              updatedAt: now,
            })
            .run();

          tx.insert(loginLogs)
            .values({
              id: crypto.randomUUID(),
              userId,
              username,
              success: true,
              reason: '邀请码注册并登录',
              ip: request.ip || null,
              userAgent: request.headers['user-agent'] || null,
              createdAt: now,
            })
            .run();
        },
        { behavior: 'immediate' },
      );
    } catch (err) {
      if (err instanceof RegisterHttpError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      if (err instanceof Error && /UNIQUE constraint failed: users\.username/i.test(err.message)) {
        return reply.code(409).send({ error: '该账号名已被占用' });
      }
      throw err;
    }

    const token = await signSessionToken(
      { sub: userId, username, role: registeredRole },
      config.jwtSecret,
    );
    setSessionCookie(reply, token, config);

    return reply.code(201).send({ user: loadUserSummary(db, userId)! });
  });

  app.post(`${prefix}/logout`, async (_request, reply) => {
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.get(`${prefix}/me`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config, { allowMustChangePassword: true });
    if (!ctx) return;
    return { user: ctx.user };
  });

  app.post(`${prefix}/change-password`, async (request, reply) => {
    const ctx = await requireAuth(request, reply, db, config, { allowMustChangePassword: true });
    if (!ctx) return;

    const parsed = changePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '参数无效' });
    }

    const { currentPassword, newPassword } = parsed.data;
    const row = db.select().from(users).where(eq(users.id, ctx.user.id)).get();
    if (!row) {
      return reply.code(404).send({ error: '用户不存在' });
    }

    const ok = await verifyPassword(currentPassword, row.passwordHash);
    if (!ok) {
      return reply.code(400).send({ error: '当前密码不正确' });
    }

    if (currentPassword === newPassword) {
      return reply.code(400).send({ error: '新密码不能与当前密码相同' });
    }

    const nextHash = await hashPassword(newPassword);
    db.update(users)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, ctx.user.id))
      .run();

    return { ok: true, user: loadUserSummary(db, ctx.user.id)! };
  });
}
