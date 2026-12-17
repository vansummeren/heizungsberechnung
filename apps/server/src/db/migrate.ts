import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Sql } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// src/db -> ../../migrations, and dist/db -> ../../migrations
export const MIGRATIONS_DIR = path.resolve(here, '../../migrations');

// Arbitrary constant: serialises migrations when several containers start at once.
const LOCK_ID = 74_210_331;

export interface MigrationResult {
  applied: string[];
}

/**
 * Applies every NNN_*.sql file not yet recorded in schema_migrations, in name order,
 * all in one transaction: a failing file leaves the schema unchanged and the
 * container does not start. Idempotent; safe to run on every start.
 */
export async function migrate(sql: Sql, dir = MIGRATIONS_DIR): Promise<MigrationResult> {
  const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];

  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${LOCK_ID})`;
    await tx`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
    const done = new Set((await tx<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const body = await readFile(path.join(dir, file), 'utf8');
      await tx.savepoint(async (sp) => {
        await sp.unsafe(body);
        await sp`INSERT INTO schema_migrations (name) VALUES (${file})`;
      });
      applied.push(file);
    }
  });

  return { applied };
}
