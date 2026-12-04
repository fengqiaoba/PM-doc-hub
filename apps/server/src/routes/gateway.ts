import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import mime from 'mime-types';
import { verifySharePasswordSchema } from '@pm-doc-hub/shared';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/index.js';
import { projectRevisions, projects } from '../db/schema.js';
import { decryptSecret, sha256Hex } from '../security/crypto.js';
import { canViewProject, resolveAuthFromRequest } from '../security/guards.js';
import {
  SHARE_COOKIE_PREFIX,
  signShareUnlockToken,
  verifyShareUnlockToken,
} from '../security/jwt.js';
import { recordProjectVisit } from '../services/project-service.js';
import {
  getPreviewFilePath,
  getProjectCurrentDir,
  getProjectRevisionDir,
  safeJoinWithin,
} from '../storage/paths.js';

function streamStaticFile(reply: FastifyReply, fullPath: string, cacheControl: string) {
  const contentType = mime.lookup(fullPath) || 'application/octet-stream';
  reply.header('Content-Type', contentType);
  reply.header('Cache-Control', cacheControl);
  return reply.send(fs.createReadStream(fullPath));
}

function getVisitorKey(request: FastifyRequest, userId: string | null): string {
  if (userId) return `u:${userId}`;
  const ip = request.ip || 'unknown';
  const ua = request.headers['user-agent'] || '';
  return `g:${sha256Hex(`${ip}|${ua}`).slice(0, 24)}`;
}

function isShareExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() < Date.now();
}

export function registerGatewayRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  config: AppConfig,
): void {
  const bp = config.basePath;

  // ==================== Share Public Verification APIs ====================
  app.get(`${bp}/api/share/:shareCode/info`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const project = db.select().from(projects).where(eq(projects.shareCode, shareCode)).get();
    if (!project) {
      return reply.code(404).send({ error: '分享链接不存在或已失效', status: 'not_found' });
    }
    if (!project.shareEnabled) {
      return {
        status: 'disabled',
        projectName: project.name,
        requiresPassword: false,
        unlocked: false,
        shareExpiresAt: project.shareExpiresAt,
      };
    }
    if (isShareExpired(project.shareExpiresAt)) {
      return {
        status: 'expired',
        projectName: project.name,
        requiresPassword: false,
        unlocked: false,
        shareExpiresAt: project.shareExpiresAt,
      };
    }

    const requiresPassword = Boolean(project.sharePasswordEnc);
    let unlocked = !requiresPassword;
    if (requiresPassword) {
      const cookieVal = request.cookies?.[`${SHARE_COOKIE_PREFIX}${project.id}`];
      if (cookieVal) {
        const verified = await verifyShareUnlockToken(cookieVal, config.jwtSecret);
        if (
          verified &&
          verified.projectId === project.id &&
          verified.shareVersion === project.shareVersion
        ) {
          unlocked = true;
        }
      }
    }

    return {
      status: 'active',
      projectId: project.id,
      projectName: project.name,
      prototypeVersion: project.prototypeVersion,
      requiresPassword,
      unlocked,
      shareExpiresAt: project.shareExpiresAt,
      shareUrl: `${bp}/s/${project.shareCode}/`,
    };
  });

  app.post(`${bp}/api/share/:shareCode/verify`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    const parsed = verifySharePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || '请输入访问密码' });
    }

    const project = db.select().from(projects).where(eq(projects.shareCode, shareCode)).get();
    if (!project || !project.shareEnabled) {
      return reply.code(404).send({ error: '分享链接已关闭或不存在' });
    }
    if (isShareExpired(project.shareExpiresAt)) {
      return reply.code(410).send({ error: '分享链接已过期' });
    }
    if (!project.sharePasswordEnc) {
      return { ok: true, redirectUrl: `${bp}/s/${project.shareCode}/` };
    }

    const expected = decryptSecret(project.sharePasswordEnc, config.encryptionKey);
    if (!expected) {
      return reply.code(500).send({ error: '分享密码状态异常，请联系分享者重新设置' });
    }

    const a = Buffer.from(parsed.data.password.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    const match = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!match) {
      return reply.code(401).send({ error: '访问密码不正确' });
    }

    const token = await signShareUnlockToken(
      { projectId: project.id, shareVersion: project.shareVersion },
      config.jwtSecret,
    );

    reply.setCookie(`${SHARE_COOKIE_PREFIX}${project.id}`, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction && process.env.COOKIE_SECURE !== 'false',
      path: bp || '/',
      maxAge: 24 * 60 * 60,
    });

    return { ok: true, redirectUrl: `${bp}/s/${project.shareCode}/` };
  });

  // ==================== Preview WebP Image ====================
  app.get(`${bp}/previews/:projectId.webp`, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });

    const ctx = await resolveAuthFromRequest(request, db, config);
    if (!canViewProject(db, ctx?.user ?? null, project)) {
      return reply.code(403).send({ error: '无权访问预览图' });
    }

    const previewPath = getPreviewFilePath(config.dataDir, projectId);
    if (!fs.existsSync(previewPath)) {
      return reply.code(404).send({ error: '预览图尚未生成' });
    }

    return streamStaticFile(reply, previewPath, 'private, max-age=60');
  });

  // ==================== Authenticated Current Prototype Gateway (/p/:projectId/*) ====================
  const serveProjectPrototype = async (
    request: FastifyRequest,
    reply: FastifyReply,
    projectId: string,
    wildcardPath: string | undefined,
  ) => {
    const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project) return reply.code(404).send({ error: '项目不存在' });

    const ctx = await resolveAuthFromRequest(request, db, config);
    if (!canViewProject(db, ctx?.user ?? null, project)) {
      if (!ctx) {
        return reply.redirect(`${bp}/login`);
      }
      return reply.code(403).send({ error: '无权查看该项目原型' });
    }

    const rootDir = getProjectCurrentDir(config.dataDir, project.id);
    const isRootRequest = !wildcardPath || wildcardPath === '';
    const relPath = isRootRequest ? project.entryFile : wildcardPath;
    const fullPath = safeJoinWithin(rootDir, relPath);
    if (!fullPath || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return reply.code(404).send({ error: '原型资源文件不存在' });
    }

    if (isRootRequest || relPath === project.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, ctx?.user.id ?? null),
        ctx?.user.id ?? null,
        'workspace',
      );
    }

    return streamStaticFile(reply, fullPath, 'no-cache');
  };

  app.get(`${bp}/p/:projectId`, async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    return reply.redirect(`${bp}/p/${projectId}/`);
  });

  app.get(`${bp}/p/:projectId/*`, async (request, reply) => {
    const { projectId, '*': wildcard } = request.params as { projectId: string; '*': string };
    return serveProjectPrototype(request, reply, projectId, wildcard);
  });

  // ==================== Authenticated Revision Snapshot Gateway (/r/:revisionId/*) ====================
  const serveRevisionPrototype = async (
    request: FastifyRequest,
    reply: FastifyReply,
    revisionId: string,
    wildcardPath: string | undefined,
  ) => {
    const rev = db
      .select()
      .from(projectRevisions)
      .where(eq(projectRevisions.id, revisionId))
      .get();
    if (!rev) return reply.code(404).send({ error: '历史版本不存在' });

    const project = db.select().from(projects).where(eq(projects.id, rev.projectId)).get();
    if (!project) return reply.code(404).send({ error: '所属项目不存在' });

    const ctx = await resolveAuthFromRequest(request, db, config);
    if (!canViewProject(db, ctx?.user ?? null, project)) {
      if (!ctx) return reply.redirect(`${bp}/login`);
      return reply.code(403).send({ error: '无权查看历史版本原型' });
    }

    const rootDir = getProjectRevisionDir(config.dataDir, project.id, rev.id);
    const isRootRequest = !wildcardPath || wildcardPath === '';
    const relPath = isRootRequest ? rev.entryFile : wildcardPath;
    const fullPath = safeJoinWithin(rootDir, relPath);
    if (!fullPath || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return reply.code(404).send({ error: '历史版本原型文件不存在' });
    }

    if (isRootRequest || relPath === rev.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, ctx?.user.id ?? null),
        ctx?.user.id ?? null,
        'revision',
      );
    }

    return streamStaticFile(reply, fullPath, 'private, max-age=3600');
  };

  app.get(`${bp}/r/:revisionId`, async (request, reply) => {
    const { revisionId } = request.params as { revisionId: string };
    return reply.redirect(`${bp}/r/${revisionId}/`);
  });

  app.get(`${bp}/r/:revisionId/*`, async (request, reply) => {
    const { revisionId, '*': wildcard } = request.params as { revisionId: string; '*': string };
    return serveRevisionPrototype(request, reply, revisionId, wildcard);
  });

  // ==================== External Share Gateway (/s/:shareCode/*) ====================
  const serveSharePrototype = async (
    request: FastifyRequest,
    reply: FastifyReply,
    shareCode: string,
    wildcardPath: string | undefined,
  ) => {
    const project = db.select().from(projects).where(eq(projects.shareCode, shareCode)).get();
    if (!project || !project.shareEnabled || isShareExpired(project.shareExpiresAt)) {
      return reply.redirect(`${bp}/share-gate/${shareCode}`);
    }

    if (project.sharePasswordEnc) {
      const cookieVal = request.cookies?.[`${SHARE_COOKIE_PREFIX}${project.id}`];
      let valid = false;
      if (cookieVal) {
        const verified = await verifyShareUnlockToken(cookieVal, config.jwtSecret);
        if (
          verified &&
          verified.projectId === project.id &&
          verified.shareVersion === project.shareVersion
        ) {
          valid = true;
        }
      }
      if (!valid) {
        return reply.redirect(`${bp}/share-gate/${shareCode}`);
      }
    }

    const rootDir = getProjectCurrentDir(config.dataDir, project.id);
    const isRootRequest = !wildcardPath || wildcardPath === '';
    const relPath = isRootRequest ? project.entryFile : wildcardPath;
    const fullPath = safeJoinWithin(rootDir, relPath);
    if (!fullPath || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      return reply.code(404).send({ error: '原型资源文件不存在' });
    }

    if (isRootRequest || relPath === project.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, null),
        null,
        'share',
      );
    }

    return streamStaticFile(reply, fullPath, 'no-cache');
  };

  app.get(`${bp}/s/:shareCode`, async (request, reply) => {
    const { shareCode } = request.params as { shareCode: string };
    return reply.redirect(`${bp}/s/${shareCode}/`);
  });

  app.get(`${bp}/s/:shareCode/*`, async (request, reply) => {
    const { shareCode, '*': wildcard } = request.params as { shareCode: string; '*': string };
    return serveSharePrototype(request, reply, shareCode, wildcard);
  });

  // ==================== Production Frontend SPA Hosting ====================
  const renderSpaHtml = (reply: FastifyReply) => {
    const indexPath = path.join(config.webDistDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
      return reply.code(404).send({
        error: '前端静态资源尚未构建，请先运行 npm run build 或启动开发服务器',
      });
    }
    let html = fs.readFileSync(indexPath, 'utf8');
    const baseScript = `<script>window.__BASE_PATH__=${JSON.stringify(bp)};</script>`;
    if (bp) {
      html = html.replace(/(href|src)="\/assets\//g, `$1="${bp}/assets/`);
    }
    html = html.replace('</head>', `${baseScript}</head>`);
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Cache-Control', 'no-cache');
    return reply.send(html);
  };

  app.setNotFoundHandler(async (request, reply) => {
    const urlPath = (request.url || '/').split('?')[0]!;
    if (urlPath.startsWith(`${bp}/api/`)) {
      return reply.code(404).send({ error: 'API 接口不存在' });
    }

    if (bp && !urlPath.startsWith(bp)) {
      return reply.redirect(`${bp}/`);
    }

    const stripped = bp ? urlPath.slice(bp.length) || '/' : urlPath;
    if (stripped !== '/' && stripped.startsWith('/')) {
      const candidate = safeJoinWithin(config.webDistDir, stripped.slice(1));
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const isHashedAsset = stripped.startsWith('/assets/');
        return streamStaticFile(
          reply,
          candidate,
          isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      }
    }

    return renderSpaHtml(reply);
  });
}
