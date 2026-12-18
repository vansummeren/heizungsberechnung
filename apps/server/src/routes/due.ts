import type { FastifyInstance, FastifyRequest } from 'fastify';
import { dueForProcess, sortDue, type DueItem, type HouseRole } from '@hb/shared';
import type { Sql } from '../db/index.js';
import { loadProcessState } from '../domain/load.js';

/** Due list for the start page (D-12, D-34): the next step of every open process. */
export async function dueRoutes(app: FastifyInstance, { sql }: { sql: Sql }): Promise<void> {
  app.get('/due', async (req: FastifyRequest): Promise<DueItem[]> => {
    const userId = req.userId!;
    const rows = await sql<{ processId: string; role: HouseRole }[]>`
      WITH access AS (
        SELECT p.id AS process_id, m.role FROM balancing_processes p
        JOIN house_memberships m ON m.house_id = p.house_id AND m.user_id = ${userId}
        UNION ALL
        SELECT s.process_id, s.role::text::house_role FROM process_shares s WHERE s.user_id = ${userId}
      )
      -- enum order is owner < editor < viewer, so min() is the strongest role
      SELECT a.process_id, min(a.role) AS role FROM access a
      JOIN balancing_processes p ON p.id = a.process_id JOIN houses h ON h.id = p.house_id
      WHERE p.status IN ('setup', 'active') AND h.archived_at IS NULL
      GROUP BY a.process_id`;
    const now = new Date();
    const items = await Promise.all(
      rows.map(async (r) => dueForProcess(await loadProcessState(sql, r.processId, r.role, now), r.role, now)),
    );
    return sortDue(items.filter((i): i is DueItem => i !== null), now);
  });
}
