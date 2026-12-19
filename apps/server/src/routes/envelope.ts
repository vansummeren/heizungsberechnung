// D-42: building envelope (FR-01c). Owners only, like rooms and plans (D-04).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ADJACENCIES, construction, ENERGY_CARRIERS, OPENING_TYPES, SURFACE_TYPES } from '@hb/shared';
import type { Sql } from '../db/index.js';
import { HttpError, notFound, parse } from '../http.js';
import { houseOf, requireHouse } from '../domain/access.js';
import { loadHouse } from '../domain/load.js';
import { assertSameHouse, defined, id, num, uuid, type IdParams } from './houses.js';

const temp = num(-40, 30);
const settingsBody = z
  .object({
    designOutdoorC: num(-40, 20).nullable(),
    airChangeRate: num(0, 10),
    thermalBridgeWM2K: num(0, 1),
    tempUnheatedC: temp,
    tempCellarC: temp,
    tempGroundC: temp,
    tempAtticC: temp.nullable(),
    energyCarrier: z.enum(ENERGY_CARRIERS).nullable(),
    heatingValueKwh: num(0.01, 9999).nullable(),
    efficiency: num(0.01, 10).nullable(),
    hotWaterShare: num(0, 0.99),
    fullLoadHours: z.number().int().min(500).max(8760),
  })
  .partial();

/** API names that differ from the camel-cased columns (thermal_bridge_w_m2k, heating_efficiency). */
const COLUMN: Partial<Record<keyof z.infer<typeof settingsBody>, string>> = {
  thermalBridgeWM2K: 'thermalBridgeWM2k',
  efficiency: 'heatingEfficiency',
};

const constructionKey = z
  .string()
  .max(60)
  .refine((k) => construction(k) != null, { message: 'unknown construction' });

const surfaceFields = z.object({
  kind: z.enum(SURFACE_TYPES),
  parentId: uuid.nullish(),
  edgeIndex: z.number().int().min(0).max(199).nullish(),
  areaM2: num(0.01, 10000).nullish(),
  construction: constructionKey.nullish(),
  uValue: num(0.01, 10).nullish(),
  adjacency: z.enum(ADJACENCIES).nullish(),
  adjacentRoomId: uuid.nullish(),
  sortOrder: z.number().int(),
});
const surfaceCreate = surfaceFields.extend({ sortOrder: surfaceFields.shape.sortOrder.default(0) });
const surfacePatch = surfaceFields.omit({ kind: true, parentId: true }).partial();

type SurfaceRow = { id: string; roomId: string; kind: string; parentId: string | null; edgeIndex: number | null; areaM2: number | null; adjacency: string | null };

/** The rules the table's CHECKs enforce, as 400s with a field instead of a 500. */
function assertShape(s: Omit<SurfaceRow, 'id' | 'roomId'>) {
  const opening = (OPENING_TYPES as readonly string[]).includes(s.kind);
  const fail = (field: string) => {
    throw new HttpError(400, 'invalid_surface', { field });
  };
  if (opening !== (s.parentId != null)) fail('parentId');
  if (!opening && s.adjacency == null) fail('adjacency');
  if (opening && s.areaM2 == null) fail('areaM2');
  if (s.edgeIndex != null && s.kind !== 'wall') fail('edgeIndex');
}

async function assertParent(sql: Sql, roomId: string, parentId: string | null | undefined) {
  if (!parentId) return;
  const [p] = await sql<{ kind: string }[]>`SELECT kind FROM room_surfaces WHERE id = ${parentId} AND room_id = ${roomId}`;
  if (p?.kind !== 'wall') throw new HttpError(400, 'invalid_reference', { field: 'parentId' });
}

export async function envelopeRoutes(app: FastifyInstance, { sql }: { sql: Sql }): Promise<void> {
  const user = (req: FastifyRequest) => req.userId!;

  app.patch('/houses/:id/envelope', async (req: IdParams) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(settingsBody, req.body));
    const row = Object.fromEntries(Object.entries(b).map(([k, v]) => [COLUMN[k as keyof typeof b] ?? k, v]));
    if (Object.keys(row).length > 0) await sql`UPDATE houses SET ${sql(row)}, updated_at = now() WHERE id = ${houseId}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ consumption

  app.put('/houses/:id/consumption/:year', async (req: FastifyRequest<{ Params: { id: string; year: string } }>) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const year = parse(z.coerce.number().int().min(1950).max(2100), req.params.year);
    const { amount } = parse(z.object({ amount: num(0.1, 1e8) }), req.body);
    await sql`
      INSERT INTO house_consumption (house_id, year, amount) VALUES (${houseId}, ${year}, ${amount})
      ON CONFLICT (house_id, year) DO UPDATE SET amount = EXCLUDED.amount`;
    return loadHouse(sql, houseId, 'owner');
  });

  app.delete('/houses/:id/consumption/:year', async (req: FastifyRequest<{ Params: { id: string; year: string } }>) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const year = parse(z.coerce.number().int(), req.params.year);
    await sql`DELETE FROM house_consumption WHERE house_id = ${houseId} AND year = ${year}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ surfaces

  app.post('/rooms/:id/surfaces', async (req: IdParams, reply) => {
    const rid = id(req.params.id);
    const houseId = await houseOf(sql, 'room', rid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(surfaceCreate, req.body));
    assertShape({ kind: b.kind, parentId: b.parentId ?? null, edgeIndex: b.edgeIndex ?? null, areaM2: b.areaM2 ?? null, adjacency: b.adjacency ?? null });
    await assertParent(sql, rid, b.parentId);
    await assertSameHouse(sql, houseId, { roomId: b.adjacentRoomId }, { roomId: 'adjacentRoomId' });
    try {
      await sql`INSERT INTO room_surfaces ${sql({ ...b, roomId: rid })}`;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'edge_taken');
      throw err;
    }
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  /**
   * Walls for every outline edge that has none yet, plus a floor and a ceiling if the
   * room has neither (D-42). New walls count as towards a heated room until the owner
   * picks otherwise; their area follows the outline.
   */
  app.post('/rooms/:id/surfaces/from-outline', async (req: IdParams) => {
    const rid = id(req.params.id);
    const houseId = await houseOf(sql, 'room', rid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const [room] = await sql<{ polygon: unknown[] | null }[]>`SELECT polygon FROM rooms WHERE id = ${rid}`;
    const edges = room?.polygon?.length ?? 0;
    if (edges < 3) throw new HttpError(400, 'no_outline');
    await sql.begin(async (tx) => {
      const have = await tx<{ kind: string; edgeIndex: number | null }[]>`
        SELECT kind, edge_index FROM room_surfaces WHERE room_id = ${rid}`;
      const taken = new Set(have.map((s) => s.edgeIndex));
      const rows = [];
      for (let i = 0; i < edges; i++) {
        if (!taken.has(i)) rows.push({ roomId: rid, kind: 'wall', edgeIndex: i, adjacency: 'heated_room', sortOrder: i });
      }
      for (const kind of ['floor', 'ceiling'] as const) {
        if (!have.some((s) => s.kind === kind)) rows.push({ roomId: rid, kind, edgeIndex: null, adjacency: 'heated_room', sortOrder: 0 });
      }
      if (rows.length > 0) await tx`INSERT INTO room_surfaces ${tx(rows)}`;
      // Walls whose edge exists again are fine again.
      await tx`UPDATE room_surfaces SET needs_review = false WHERE room_id = ${rid} AND edge_index < ${edges}`;
    });
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/surfaces/:id', async (req: IdParams) => {
    const sid = id(req.params.id);
    const houseId = await houseOf(sql, 'surface', sid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(surfacePatch, req.body));
    const [cur] = await sql<SurfaceRow[]>`
      SELECT id, room_id, kind, parent_id, edge_index, area_m2, adjacency FROM room_surfaces WHERE id = ${sid}`;
    if (!cur) throw notFound();
    assertShape({ ...cur, ...b });
    await assertSameHouse(sql, houseId, { roomId: b.adjacentRoomId }, { roomId: 'adjacentRoomId' });
    // Editing a surface is reviewing it.
    try {
      await sql`UPDATE room_surfaces SET ${sql({ ...b, needsReview: false })} WHERE id = ${sid}`;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'edge_taken');
      throw err;
    }
    return loadHouse(sql, houseId, 'owner');
  });

  app.delete('/surfaces/:id', async (req: IdParams) => {
    const sid = id(req.params.id);
    const houseId = await houseOf(sql, 'surface', sid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await sql`DELETE FROM room_surfaces WHERE id = ${sid}`;
    return loadHouse(sql, houseId, 'owner');
  });
}
