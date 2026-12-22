import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { TRANSFER_MAX_BYTES } from '@hb/shared';
import type { Config } from '../config.js';
import type { Sql } from '../db/index.js';
import { parse } from '../http.js';
import { requireHouse } from '../domain/access.js';
import { planStore } from '../domain/planStore.js';
import { exportTransfer, importTransfer } from '../domain/transfer.js';

const query = z.object({
  house: z.preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(z.string().uuid()).min(1).max(100)),
});

/** D-47: moving houses to another instance, plans and history included. */
export async function transferRoutes(app: FastifyInstance, { sql, cfg }: { sql: Sql; cfg: Config }): Promise<void> {
  const store = planStore(cfg.PLAN_STORAGE_PATH);

  app.get('/transfer', async (req: FastifyRequest, reply) => {
    const houseIds = [...new Set(parse(query, req.query).house)];
    for (const id of houseIds) await requireHouse(sql, req.userId!, id, 'owner');
    const file = await exportTransfer(sql, store, req.userId!, houseIds);
    reply.header('Cache-Control', 'no-store');
    return file;
  });

  app.post('/transfer', { bodyLimit: TRANSFER_MAX_BYTES }, async (req, reply) => {
    const result = await importTransfer(sql, store, req.userId!, req.body);
    reply.code(201);
    return result;
  });
}
