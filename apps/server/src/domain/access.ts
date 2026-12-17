import type { HouseRole } from '@hb/shared';
import type { Sql } from '../db/index.js';
import { forbidden, notFound } from '../http.js';

const RANK: Record<HouseRole, number> = { viewer: 1, editor: 2, owner: 3 };

export function atLeast(role: HouseRole, min: HouseRole): boolean {
  return RANK[role] >= RANK[min];
}

/**
 * Role of a user on a house: direct membership, or editor/viewer through a share of one
 * of its processes (D-04: process editors may tune, and must see the topology).
 * Unknown and archived houses read as not found, so ids cannot be probed.
 */
export async function houseRole(sql: Sql, userId: string, houseId: string): Promise<HouseRole> {
  const rows = await sql<{ role: HouseRole }[]>`
    SELECT m.role FROM house_memberships m JOIN houses h ON h.id = m.house_id
    WHERE m.house_id = ${houseId} AND m.user_id = ${userId} AND h.archived_at IS NULL
    UNION ALL
    SELECT s.role::text::house_role FROM process_shares s
    JOIN balancing_processes p ON p.id = s.process_id JOIN houses h ON h.id = p.house_id
    WHERE p.house_id = ${houseId} AND s.user_id = ${userId} AND h.archived_at IS NULL`;
  if (rows.length === 0) throw notFound();
  return rows.map((r) => r.role).reduce((a, b) => (RANK[a] >= RANK[b] ? a : b));
}

export async function requireHouse(sql: Sql, userId: string, houseId: string, min: HouseRole): Promise<HouseRole> {
  const role = await houseRole(sql, userId, houseId);
  if (!atLeast(role, min)) throw forbidden();
  return role;
}

/**
 * Access to a process: the house membership role, or the role of a share of exactly
 * this process. A share of another process of the same house does not count here.
 */
export async function requireProcess(
  sql: Sql,
  userId: string,
  processId: string,
  min: HouseRole,
): Promise<{ houseId: string; role: HouseRole }> {
  const rows = await sql<{ houseId: string; role: HouseRole }[]>`
    SELECT p.house_id, m.role FROM balancing_processes p
    JOIN houses h ON h.id = p.house_id
    JOIN house_memberships m ON m.house_id = p.house_id AND m.user_id = ${userId}
    WHERE p.id = ${processId} AND h.archived_at IS NULL
    UNION ALL
    SELECT p.house_id, s.role::text::house_role FROM balancing_processes p
    JOIN houses h ON h.id = p.house_id
    JOIN process_shares s ON s.process_id = p.id AND s.user_id = ${userId}
    WHERE p.id = ${processId} AND h.archived_at IS NULL`;
  if (rows.length === 0) throw notFound();
  const best = rows.reduce((a, b) => (RANK[a.role] >= RANK[b.role] ? a : b));
  if (!atLeast(best.role, min)) throw forbidden();
  return best;
}

/** House a topology row belongs to; used to authorise /circuits/:id, /rooms/:id, … */
export async function houseOf(
  sql: Sql,
  kind: 'circuit' | 'room' | 'emitter' | 'generator',
  id: string,
): Promise<string> {
  const rows =
    kind === 'circuit'
      ? await sql<{ houseId: string }[]>`SELECT house_id FROM circuits WHERE id = ${id}`
      : kind === 'room'
        ? await sql<{ houseId: string }[]>`SELECT house_id FROM rooms WHERE id = ${id}`
        : kind === 'generator'
          ? await sql<{ houseId: string }[]>`SELECT house_id FROM heat_generators WHERE id = ${id}`
          : await sql<{ houseId: string }[]>`
              SELECT r.house_id FROM heat_emitters e JOIN rooms r ON r.id = e.room_id WHERE e.id = ${id}`;
  if (!rows[0]) throw notFound();
  return rows[0].houseId;
}
