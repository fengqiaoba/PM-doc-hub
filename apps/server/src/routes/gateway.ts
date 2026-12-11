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
import { canViewProject, loadUserSummary, resolveAuthFromRequest } from '../security/guards.js';
import {
  SHARE_COOKIE_PREFIX,
  signPrototypeGrantToken,
  signShareUnlockToken,
  verifyPrototypeGrantTokenWithStatus,
  verifyShareUnlockToken,
  type PrototypeGrantPayload,
} from '../security/jwt.js';
import { recordProjectVisit } from '../services/project-service.js';
import {
  getPreviewFilePath,
  getProjectCurrentDir,
  getProjectRevisionDir,
  safeJoinWithin,
} from '../storage/paths.js';

export const PROTOTYPE_SANDBOX_CSP =
  'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads';

function streamStaticFile(reply: FastifyReply, fullPath: string, cacheControl: string) {
  const contentType = mime.contentType(path.basename(fullPath)) || 'application/octet-stream';
  reply.header('Content-Type', contentType);
  reply.header('Cache-Control', cacheControl);
  reply.header('X-Content-Type-Options', 'nosniff');
  return reply.send(fs.createReadStream(fullPath));
}

function streamSandboxedPrototypeFile(
  reply: FastifyReply,
  fullPath: string,
  cacheControl: string,
) {
  const contentType = mime.contentType(path.basename(fullPath)) || 'application/octet-stream';
  reply.header('Content-Type', contentType);
  reply.header('Cache-Control', cacheControl);
  reply.header('Content-Security-Policy', PROTOTYPE_SANDBOX_CSP);
  reply.header('Cross-Origin-Opener-Policy', 'same-origin');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('Access-Control-Allow-Origin', '*');
  reply.header('Vary', 'Origin');
  return reply.send(fs.createReadStream(fullPath));
}

function buildPrototypeEntryFallbackUrl(
  bp: string,
  grant: PrototypeGrantPayload,
  wildcardPath: string | undefined,
  rawUrl: string | undefined,
): string {
  const trimmed = (wildcardPath || '').replace(/^\/+/, '');
  const segments = trimmed.split('/').filter(Boolean);
  const hasUnsafeSegment = segments.some(
    (seg) => seg === '.' || seg === '..' || seg.includes('\\'),
  );
  const encodedTail = hasUnsafeSegment ? '' : encodeRelativePath(trimmed);
  const qIndex = (rawUrl || '').indexOf('?');
  const querySuffix = qIndex >= 0 ? (rawUrl || '').slice(qIndex) : '';

  if (grant.kind === 'project') {
    return `${bp}/p/${encodeURIComponent(grant.projectId)}/${encodedTail}${querySuffix}`;
  }
  if (grant.kind === 'revision') {
    return `${bp}/r/${encodeURIComponent(grant.revisionId)}/${encodedTail}${querySuffix}`;
  }
  return `${bp}/s/${encodeURIComponent(grant.shareCode)}/${encodedTail}${querySuffix}`;
}

function encodeRelativePath(relPath: string): string {
  return relPath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function resolvePrototypeFilePath(
  rootDir: string,
  defaultEntry: string,
  wildcardPath: string | undefined,
): { fullPath: string; relPath: string } | null {
  const trimmed = (wildcardPath || '').replace(/^\/+/, '');
  const relPath = trimmed === '' ? defaultEntry : trimmed;
  const fullPath = safeJoinWithin(rootDir, relPath);
  if (!fullPath || !fs.existsSync(fullPath)) return null;
  const stat = fs.statSync(fullPath);
  if (stat.isFile()) {
    return { fullPath, relPath };
  }
  if (stat.isDirectory()) {
    const nestedRel = `${relPath.replace(/\/+$/, '')}/index.html`;
    const nestedFull = safeJoinWithin(rootDir, nestedRel);
    if (nestedFull && fs.existsSync(nestedFull) && fs.statSync(nestedFull).isFile()) {
      return { fullPath: nestedFull, relPath: nestedRel };
    }
  }
  return null;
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

  const buildIsolatedPrototypeUrl = (grantToken: string, relPath: string): string => {
    const prefix = config.prototypeOrigin ? `${config.prototypeOrigin}${bp}` : bp;
    return `${prefix}/_proto/${grantToken}/${encodeRelativePath(relPath)}`;
  };

  // ==================== Isolated Sandboxed Prototype Gateway (/_proto/:grantToken/*) ====================
  const serveIsolatedPrototype = async (
    request: FastifyRequest,
    reply: FastifyReply,
    grantToken: string,
    wildcardPath: string | undefined,
  ) => {
    const wantsHtml =
      !wildcardPath ||
      /\.html?$/i.test(wildcardPath) ||
      (request.headers.accept || '').includes('text/html');

    const verified = await verifyPrototypeGrantTokenWithStatus(grantToken, config.jwtSecret);
    if (verified.status === 'expired') {
      if (wantsHtml) {
        reply.header('Cache-Control', 'no-store');
        reply.header('Referrer-Policy', 'no-referrer');
        return reply.redirect(
          buildPrototypeEntryFallbackUrl(bp, verified.grant, wildcardPath, request.url),
        );
      }
      return reply.code(403).send({ error: '原型访问凭证已过期，请刷新页面或从原入口重新打开' });
    }
    if (verified.status !== 'valid') {
      return reply.code(403).send({ error: '原型访问凭证无效或已过期，请从原入口重新打开' });
    }

    const { grant } = verified;
    const project = db.select().from(projects).where(eq(projects.id, grant.projectId)).get();
    if (!project) {
      return reply.code(404).send({ error: '项目不存在' });
    }

    let rootDir: string;
    let defaultEntry: string;

    if (grant.kind === 'project') {
      if (grant.userId) {
        const user = loadUserSummary(db, grant.userId);
        if (!user || user.status !== 'active' || !canViewProject(db, user, project)) {
          return reply.code(403).send({ error: '无权查看该项目原型' });
        }
      } else if (project.visibility !== 'public') {
        return wantsHtml
          ? reply.redirect(`${bp}/login`)
          : reply.code(403).send({ error: '无权查看该私有原型' });
      }
      rootDir = getProjectCurrentDir(config.dataDir, project.id);
      defaultEntry = project.entryFile;
    } else if (grant.kind === 'revision') {
      const rev = db
        .select()
        .from(projectRevisions)
        .where(eq(projectRevisions.id, grant.revisionId))
        .get();
      if (!rev || rev.projectId !== project.id) {
        return reply.code(404).send({ error: '历史版本不存在' });
      }
      if (grant.userId) {
        const user = loadUserSummary(db, grant.userId);
        if (!user || user.status !== 'active' || !canViewProject(db, user, project)) {
          return reply.code(403).send({ error: '无权查看历史版本原型' });
        }
      } else if (project.visibility !== 'public') {
        return wantsHtml
          ? reply.redirect(`${bp}/login`)
          : reply.code(403).send({ error: '无权查看该历史版本原型' });
      }
      rootDir = getProjectRevisionDir(config.dataDir, project.id, rev.id);
      defaultEntry = rev.entryFile;
    } else {
      const shareValid =
        Boolean(project.shareEnabled) &&
        !isShareExpired(project.shareExpiresAt) &&
        project.shareCode === grant.shareCode &&
        project.shareVersion === grant.shareVersion;
      if (!shareValid) {
        if (wantsHtml) {
          return reply.redirect(`${bp}/share-gate/${grant.shareCode}`);
        }
        return reply.code(403).send({ error: '分享链接已失效、过期或密码已变更' });
      }
      rootDir = getProjectCurrentDir(config.dataDir, project.id);
      defaultEntry = project.entryFile;
    }

    const resolved = resolvePrototypeFilePath(rootDir, defaultEntry, wildcardPath);
    if (!resolved) {
      return reply.code(404).send({ error: '原型资源文件不存在' });
    }

    return streamSandboxedPrototypeFile(reply, resolved.fullPath, 'private, no-store');
  };

  app.get(`${bp}/_proto/:grantToken`, async (request, reply) => {
    const { grantToken } = request.params as { grantToken: string };
    return serveIsolatedPrototype(request, reply, grantToken, undefined);
  });

  app.get(`${bp}/_proto/:grantToken/*`, async (request, reply) => {
    const { grantToken, '*': wildcard } = request.params as {
      grantToken: string;
      '*': string;
    };
    return serveIsolatedPrototype(request, reply, grantToken, wildcard);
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
    const resolved = resolvePrototypeFilePath(rootDir, project.entryFile, wildcardPath);
    if (!resolved) {
      return reply.code(404).send({ error: '原型资源文件不存在' });
    }

    if (isRootRequest || resolved.relPath === project.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, ctx?.user.id ?? null),
        ctx?.user.id ?? null,
        'workspace',
      );
    }

    const grantToken = await signPrototypeGrantToken(
      { kind: 'project', projectId: project.id, userId: ctx?.user.id ?? null },
      config.jwtSecret,
    );
    reply.header('Cache-Control', 'no-store');
    reply.header('Referrer-Policy', 'no-referrer');
    return reply.redirect(buildIsolatedPrototypeUrl(grantToken, resolved.relPath));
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
    const resolved = resolvePrototypeFilePath(rootDir, rev.entryFile, wildcardPath);
    if (!resolved) {
      return reply.code(404).send({ error: '历史版本原型文件不存在' });
    }

    if (isRootRequest || resolved.relPath === rev.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, ctx?.user.id ?? null),
        ctx?.user.id ?? null,
        'revision',
      );
    }

    const grantToken = await signPrototypeGrantToken(
      {
        kind: 'revision',
        projectId: project.id,
        revisionId: rev.id,
        userId: ctx?.user.id ?? null,
      },
      config.jwtSecret,
    );
    reply.header('Cache-Control', 'no-store');
    reply.header('Referrer-Policy', 'no-referrer');
    return reply.redirect(buildIsolatedPrototypeUrl(grantToken, resolved.relPath));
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
    const resolved = resolvePrototypeFilePath(rootDir, project.entryFile, wildcardPath);
    if (!resolved) {
      return reply.code(404).send({ error: '原型资源文件不存在' });
    }

    if (isRootRequest || resolved.relPath === project.entryFile) {
      recordProjectVisit(
        db,
        project.id,
        getVisitorKey(request, null),
        null,
        'share',
      );
    }

    const grantToken = await signPrototypeGrantToken(
      {
        kind: 'share',
        projectId: project.id,
        shareCode: project.shareCode,
        shareVersion: project.shareVersion,
      },
      config.jwtSecret,
    );
    reply.header('Cache-Control', 'no-store');
    reply.header('Referrer-Policy', 'no-referrer');
    return reply.redirect(buildIsolatedPrototypeUrl(grantToken, resolved.relPath));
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
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Content-Security-Policy', "frame-ancestors 'none'");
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
