import { access, constants, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import type { HealthStatus } from '@hb/shared';
import type { Config } from './config.js';
import type { Sql } from './db/index.js';
import { Sealer } from './auth/crypto.js';
import { SESSION_COOKIE, SessionStore } from './auth/sessions.js';
import { authRoutes } from './auth/routes.js';
import { getMe } from './auth/users.js';
import { HttpError } from './http.js';
import { houseRoutes } from './routes/houses.js';
import { processRoutes } from './routes/processes.js';
import { sharingRoutes } from './routes/sharing.js';
import { exportRoutes } from './routes/export.js';
import { dueRoutes } from './routes/due.js';
import { planRoutes } from './routes/plans.js';
import { envelopeRoutes } from './routes/envelope.js';
import { transferRoutes } from './routes/transfer.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
  }
}

export interface AppDeps {
  cfg: Config;
  sql: Sql;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function buildApp({ cfg, sql }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: cfg.NODE_ENV === 'test' ? false : { level: cfg.LOG_LEVEL },
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  // A request without a body may still arrive chunked: proxies speaking HTTP/2 or /3 to
  // the browser can turn an empty POST into "Transfer-Encoding: chunked" with no
  // Content-Type, which Fastify would answer with 415. Accept it when it is really empty.
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (req, body: Buffer, done) => {
    if (req.headers['content-type'] === undefined && body.length === 0) return done(null, undefined);
    done(new HttpError(415, 'unsupported_media_type'));
  });

  const sessions = new SessionStore(sql, new Sealer(cfg.SESSION_SECRET), cfg.SESSION_TTL_DAYS);
  await mkdir(cfg.PLAN_STORAGE_PATH, { recursive: true }).catch(() => {});

  await app.register(cookie, { secret: cfg.SESSION_SECRET });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        workerSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: cfg.PUBLIC_URL.startsWith('https://') ? [] : null,
      },
    },
    // Floor plans and avatars may come from other origins.
    crossOriginEmbedderPolicy: false,
  });

  // CSRF: the session cookie is SameSite=Lax; state-changing requests must also come
  // from our own origin. Browsers send Origin on every cross-origin POST/PATCH/DELETE.
  const ownOrigin = new URL(cfg.PUBLIC_URL).origin;
  app.addHook('onRequest', async (req, reply) => {
    if (SAFE_METHODS.has(req.method)) return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if ((origin && origin !== ownOrigin) || site === 'cross-site') {
      return reply.code(403).send({ error: 'cross_origin' });
    }
  });

  app.decorateRequest('userId', null);
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) req.userId = (await sessions.lookup(token))?.userId ?? null;
  });

  app.setErrorHandler((err: Partial<FastifyError>, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, ...(err.details ? { details: err.details } : {}) });
    }
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) req.log.error({ err }, 'request failed');
    return reply.code(status).send({ error: status >= 500 ? 'internal_error' : (err.code ?? 'bad_request') });
  });

  // Probes: unauthenticated, no session lookup cost beyond the cookie check.
  app.get('/healthz', async (): Promise<HealthStatus> => ({ status: 'ok' }));
  app.get('/readyz', async (_req, reply): Promise<HealthStatus> => {
    const checks: Record<string, 'ok' | 'error'> = {};
    try {
      await sql`SELECT 1`;
      checks.database = 'ok';
    } catch {
      checks.database = 'error';
    }
    try {
      await access(cfg.PLAN_STORAGE_PATH, constants.W_OK);
      checks.storage = 'ok';
    } catch {
      checks.storage = 'error';
    }
    const ok = Object.values(checks).every((v) => v === 'ok');
    reply.code(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error', checks };
  });

  await app.register(authRoutes, { cfg, sql, sessions });

  await app.register(
    async (api) => {
      api.addHook('onRequest', async (req, reply) => {
        if (!req.userId) return reply.code(401).send({ error: 'unauthenticated' });
      });
      api.get('/me', async (req, reply) => {
        const me = await getMe(sql, req.userId!);
        if (!me) return reply.code(401).send({ error: 'unauthenticated' });
        return me;
      });
      await api.register(houseRoutes, { sql });
      await api.register(processRoutes, { sql });
      await api.register(sharingRoutes, { sql, cfg });
      await api.register(dueRoutes, { sql });
      await api.register(exportRoutes, { sql });
      await api.register(planRoutes, { sql, cfg });
      await api.register(envelopeRoutes, { sql });
      await api.register(transferRoutes, { sql, cfg });
    },
    { prefix: '/api/v1' },
  );

  // Built web app with SPA fallback. index.html must never be cached (new deploys),
  // hashed assets can be cached forever.
  const webRoot = cfg.WEB_DIST_PATH ? path.resolve(cfg.WEB_DIST_PATH) : null;
  if (webRoot && existsSync(path.join(webRoot, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      setHeaders: (res, filePath) => {
        const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
        res.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }

  app.setNotFoundHandler(async (req, reply) => {
    const isApi = req.url.startsWith('/api/') || req.url.startsWith('/auth/');
    if (webRoot && req.method === 'GET' && !isApi && req.headers.accept?.includes('text/html')) {
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html', webRoot);
    }
    return reply.code(404).send({ error: 'not_found' });
  });

  app.addHook('onReady', async () => {
    const purged = await sessions.purgeExpired().catch(() => 0);
    if (purged) app.log.info({ purged }, 'expired sessions removed');
  });

  return app;
}
