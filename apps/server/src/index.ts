import { loadConfig } from './config.js';
import { createSql } from './db/index.js';
import { migrate } from './db/migrate.js';
import { buildApp } from './app.js';

const cfg = loadConfig();
const sql = createSql(cfg.DATABASE_URL);

const { applied } = await migrate(sql);
const app = await buildApp({ cfg, sql });
if (applied.length) app.log.info({ applied }, 'database migrations applied');

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: cfg.PORT, host: cfg.HOST });
