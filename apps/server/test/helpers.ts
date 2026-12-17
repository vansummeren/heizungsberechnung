import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig, type Config } from '../src/config.js';
import { createSql, type Sql } from '../src/db/index.js';

export function testSql(): Sql {
  return createSql(process.env.TEST_DATABASE_URL!);
}

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL!,
    PUBLIC_URL: 'http://app.test',
    SESSION_SECRET: 'x'.repeat(40),
    PLAN_STORAGE_PATH: mkdtempSync(path.join(tmpdir(), 'hb-plans-')),
    OIDC_ISSUER: 'http://127.0.0.1:1/',
    OIDC_CLIENT_ID: 'client',
    OIDC_CLIENT_SECRET: 'secret',
    ...env,
  });
}

/** Extracts "name=value" of a Set-Cookie header for re-sending. */
export function cookieFrom(setCookie: string | string[] | undefined, name: string): string | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const c of list) {
    const pair = c.split(';')[0]!;
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return null;
}
