import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.string().min(1),
    /** Public base URL without trailing slash; the OIDC redirect URI is <PUBLIC_URL>/auth/callback. */
    PUBLIC_URL: z.string().url().transform((u) => u.replace(/\/+$/, '')),
    /** Issuer URL; discovery reads <issuer>/.well-known/openid-configuration. */
    OIDC_ISSUER: z.string().url().optional(),
    OIDC_CLIENT_ID: z.string().optional(),
    OIDC_CLIENT_SECRET: z.string().optional(),
    OIDC_SCOPES: z.string().default('openid profile email'),
    /** Only for tests against a local mock IdP over plain HTTP. */
    OIDC_ALLOW_INSECURE: bool,
    /** ≥ 32 chars; signs the login cookie and derives the key that encrypts stored ID tokens. */
    SESSION_SECRET: z.string().min(32),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Directory for uploaded floor plans (bind mount in production). */
    PLAN_STORAGE_PATH: z.string().default('/data/plans'),
    /** Directory with the built web app; served with SPA fallback when it exists. */
    WEB_DIST_PATH: z.string().optional(),
    /**
     * Development only: skip OIDC and log in as this e-mail. Refused unless NODE_ENV=development.
     */
    DEV_LOGIN_EMAIL: z.string().email().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.DEV_LOGIN_EMAIL && c.NODE_ENV !== 'development') {
      ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN_EMAIL'], message: 'only allowed with NODE_ENV=development' });
    }
    if (c.OIDC_ALLOW_INSECURE && c.NODE_ENV === 'production') {
      ctx.addIssue({ code: 'custom', path: ['OIDC_ALLOW_INSECURE'], message: 'not allowed with NODE_ENV=production' });
    }
    if (!c.DEV_LOGIN_EMAIL && (!c.OIDC_ISSUER || !c.OIDC_CLIENT_ID || !c.OIDC_CLIENT_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['OIDC_ISSUER'],
        message: 'OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are required',
      });
    }
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
