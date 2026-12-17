import { createSql } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';

// Tests need a disposable database: TEST_DATABASE_URL. Its public schema is wiped.
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const sql = createSql(url);
  try {
    await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(sql);
  } finally {
    await sql.end();
  }
}
