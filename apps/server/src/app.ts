import fs from 'node:fs';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { MAX_PROTOTYPE_UPLOAD_BYTES } from '@pm-doc-hub/shared';
import { loadConfig, type AppConfig } from './config.js';
import { openDatabase, type DatabaseContext } from './db/index.js';
import { runMigrationsAndSeed } from './db/migrate.js';
import { PreviewCaptureQueue } from './preview/queue.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerDepartmentRoutes } from './routes/department.js';
import { registerDocumentGroupRoutes } from './routes/document-groups.js';
import { registerDocumentRoutes } from './routes/documents.js';
import { registerGatewayRoutes } from './routes/gateway.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerSquareRoutes } from './routes/square.js';
import { registerSyncRoutes } from './routes/sync.js';
import { ensureDataDirectories } from './storage/paths.js';

const APP_VERSION: string = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

export interface ServerInstance {
  app: FastifyInstance;
  config: AppConfig;
  dbCtx: DatabaseContext;
  previewQueue: PreviewCaptureQueue;
  close: () => Promise<void>;
}

export async function createServer(overrides: Partial<AppConfig> = {}): Promise<ServerInstance> {
  const config = loadConfig(overrides);
  ensureDataDirectories(config.dataDir);

  const dbCtx = openDatabase(config.dataDir);
  await runMigrationsAndSeed(dbCtx.sqlite, dbCtx.db, config);

  const app = Fastify({
    logger: config.nodeEnv !== 'test',
    bodyLimit: 16 * 1024 * 1024,
    maxParamLength: 1024,
    trustProxy: true,
  });

  const previewQueue = new PreviewCaptureQueue(dbCtx.db, config, {
    logger: app.log,
  });

  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: MAX_PROTOTYPE_UPLOAD_BYTES,
      files: 5000,
      fields: 100,
    },
  });

  await app.register(cors, {
    credentials: true,
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (origin === 'null') return cb(null, false);
      if (config.allowedOrigins.length === 0) {
        if (!config.isProduction) return cb(null, true);
        return cb(null, false);
      }
      if (config.allowedOrigins.includes(origin) || config.allowedOrigins.includes('*')) {
        return cb(null, true);
      }
      return cb(new Error('来源不在 ALLOWED_ORIGINS 白名单中'), false);
    },
  });

  // Always block sandboxed/opaque-origin ("null") requests to /api/* and enforce ALLOWED_ORIGINS
  app.addHook('onRequest', async (request, reply) => {
    const urlPath = (request.url || '/').split('?')[0]!;
    if (!urlPath.startsWith(`${config.basePath}/api/`)) return;
    if (request.headers.authorization?.startsWith('Bearer ')) return;

    const origin = request.headers.origin;
    if (origin === 'null') {
      return reply.code(403).send({ error: '禁止沙箱隔离页面访问管理后台接口' });
    }

    const method = request.method;
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    if (
      config.allowedOrigins.length > 0 &&
      origin &&
      !config.allowedOrigins.includes(origin) &&
      !config.allowedOrigins.includes('*')
    ) {
      return reply.code(403).send({ error: '请求来源未授权（ALLOWED_ORIGINS）' });
    }
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const urlPath = (request.url || '/').split('?')[0]!;
    if (urlPath.startsWith(`${config.basePath}/api/`)) {
      reply.header('X-Content-Type-Options', 'nosniff');
      const isPdfPreview =
        /^\/api\/documents\/[^/]+\/pdf$/.test(urlPath.slice(config.basePath.length)) ||
        /^\/api\/doc-share\/[^/]+\/pdf$/.test(urlPath.slice(config.basePath.length));
      if (isPdfPreview) {
        reply.header('X-Frame-Options', 'SAMEORIGIN');
        reply.header('Content-Security-Policy', "frame-ancestors 'self'");
      } else {
        reply.header('X-Frame-Options', 'DENY');
        reply.header('Content-Security-Policy', "frame-ancestors 'none'");
      }
    }
    return payload;
  });

  // Healthcheck
  app.get(`${config.basePath}/api/health`, async () => ({
    status: 'ok',
    version: APP_VERSION,
    basePath: config.basePath,
    timestamp: new Date().toISOString(),
  }));

  registerAuthRoutes(app, dbCtx.db, config);
  registerProfileRoutes(app, dbCtx.db, config);
  registerGroupRoutes(app, dbCtx.db, config);
  registerDocumentGroupRoutes(app, dbCtx.db, config);
  registerProjectRoutes(app, dbCtx.db, config, previewQueue);
  registerDocumentRoutes(app, dbCtx.db, config);
  registerSquareRoutes(app, dbCtx.db, config);
  registerDepartmentRoutes(app, dbCtx.db, config);
  registerAdminRoutes(app, dbCtx.db, dbCtx.sqlite, config);
  registerSyncRoutes(app, dbCtx.db, config, previewQueue);
  registerGatewayRoutes(app, dbCtx.db, config);

  if (config.nodeEnv !== 'test') {
    previewQueue.recoverPending();
  }

  const close = async () => {
    await previewQueue.dispose();
    await app.close();
    dbCtx.sqlite.close();
  };

  return { app, config, dbCtx, previewQueue, close };
}
