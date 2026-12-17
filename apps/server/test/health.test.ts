import { chmodSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { testConfig, testSql } from './helpers.js';

const sql = testSql();
afterAll(() => sql.end());

describe('probes', () => {
  it('/healthz answers without a session', async () => {
    const app = await buildApp({ cfg: testConfig(), sql });
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('/readyz checks database and plan storage', async () => {
    const cfg = testConfig();
    const app = await buildApp({ cfg, sql });
    let res = await app.inject('/readyz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', checks: { database: 'ok', storage: 'ok' } });

    // root ignores directory permissions, so only assert when not running as root
    if (process.getuid?.() !== 0) {
      chmodSync(cfg.PLAN_STORAGE_PATH, 0o500);
      res = await app.inject('/readyz');
      expect(res.statusCode).toBe(503);
      expect(res.json().checks.storage).toBe('error');
    }
    await app.close();
  });

  it('/readyz reports a broken database as 503', async () => {
    const broken = (await import('../src/db/index.js')).createSql('postgres://nobody@127.0.0.1:1/none');
    const app = await buildApp({ cfg: testConfig(), sql: broken });
    const res = await app.inject('/readyz');
    expect(res.statusCode).toBe(503);
    expect(res.json().checks.database).toBe('error');
    await app.close();
    await broken.end();
  });
});
