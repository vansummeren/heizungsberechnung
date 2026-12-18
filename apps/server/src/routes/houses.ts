import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  EMITTER_TYPES,
  GENERATOR_TYPES,
  INSULATION_GRADES,
  SUPPLY_LEVELS,
  VALVE_TYPES,
  type HouseSummary,
} from '@hb/shared';
import type { Sql } from '../db/index.js';
import { HttpError, notFound, parse } from '../http.js';
import { atLeast, houseOf, requireHouse } from '../domain/access.js';
import { loadHouse } from '../domain/load.js';

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const num = (min: number, max: number) => z.number().finite().min(min).max(max);

const houseBody = z.object({
  name: text(120),
  insulationGrade: z.enum(INSULATION_GRADES).nullish(),
});

const generatorBody = z.object({
  type: z.enum(GENERATOR_TYPES),
  manufacturer: optText(120),
  model: optText(120),
  manualNotes: optText(4000),
});

// Field sets without defaults: zod 4 applies .default() even inside .partial(), which
// would reset fields on PATCH. Defaults are added for create only.
const circuitFields = z.object({
  name: text(120),
  generatorId: uuid.nullish(),
  supplyLevel: z.enum(SUPPLY_LEVELS),
  slope: num(0, 5).nullish(),
  shift: num(-30, 30).nullish(),
  shiftStep: num(0.5, 10),
  slopeLabel: optText(60),
  shiftLabel: optText(60),
  minSupplyTempC: num(10, 90).nullish(),
  sortOrder: z.number().int(),
});
const circuitCreate = circuitFields.extend({
  supplyLevel: circuitFields.shape.supplyLevel.default('medium'),
  shiftStep: circuitFields.shape.shiftStep.default(3),
  sortOrder: circuitFields.shape.sortOrder.default(0),
});
const circuitPatch = circuitFields.partial();

const roomFields = z.object({
  name: text(120),
  circuitId: uuid.nullish(),
  floorLabel: optText(60),
  targetTempC: num(10, 30),
  volumeM3: num(0, 10000).nullish(),
  sortOrder: z.number().int(),
});
const roomCreate = roomFields.extend({
  targetTempC: roomFields.shape.targetTempC.default(20),
  sortOrder: roomFields.shape.sortOrder.default(0),
});
const roomPatch = roomFields.partial();

const emitterCreate = z
  .object({
    name: optText(120),
    type: z.enum(EMITTER_TYPES),
    valveType: z.enum(VALVE_TYPES).default('standard'),
    setting: num(0, 99).nullish(),
    scaleMax: num(0, 99).nullish(),
    flowLMin: num(0, 50).nullish(),
  })
  .refine((e) => e.setting == null || e.scaleMax == null || e.setting <= e.scaleMax, {
    message: 'setting must not exceed scaleMax',
    path: ['setting'],
  });

type IdParams = FastifyRequest<{ Params: { id: string } }>;

/** Drops absent keys, so an update never turns "not sent" into NULL. */
function defined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

function id(value: string): string {
  if (!uuid.safeParse(value).success) throw notFound();
  return value;
}

/** Curve and valve values belong to the change log while a process is active (FR-02). */
async function assertNoActiveProcess(sql: Sql, houseId: string): Promise<void> {
  const [p] = await sql`SELECT 1 FROM balancing_processes WHERE house_id = ${houseId} AND status = 'active'`;
  if (p) throw new HttpError(409, 'use_change_log');
}

/**
 * D-32: a circuit, room or emitter that appears in a change log or in room feedback
 * cannot be deleted; deleting it would drop or orphan that history.
 */
async function assertNoHistory(sql: Sql, kind: 'circuit' | 'room' | 'emitter', targetId: string): Promise<void> {
  const [row] =
    kind === 'circuit'
      ? await sql`SELECT 1 FROM change_logs WHERE target_type = 'circuit' AND target_id = ${targetId} LIMIT 1`
      : kind === 'emitter'
        ? await sql`SELECT 1 FROM change_logs WHERE target_type = 'emitter' AND target_id = ${targetId} LIMIT 1`
        : await sql`
            SELECT 1 FROM observations WHERE room_id = ${targetId}
            UNION ALL
            SELECT 1 FROM change_logs c JOIN heat_emitters e ON e.id = c.target_id
            WHERE c.target_type = 'emitter' AND e.room_id = ${targetId}
            LIMIT 1`;
  if (row) throw new HttpError(409, 'has_history');
}

async function floorId(sql: Sql, houseId: string, label: string | null): Promise<string | null> {
  if (!label) return null;
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO floors (house_id, label) VALUES (${houseId}, ${label})
    ON CONFLICT (house_id, label) DO UPDATE SET label = EXCLUDED.label
    RETURNING id`;
  return row!.id;
}

/** A referenced circuit or generator must belong to the same house. */
async function assertSameHouse(sql: Sql, houseId: string, ref: { circuitId?: string | null; generatorId?: string | null }) {
  if (ref.circuitId) {
    const [c] = await sql`SELECT 1 FROM circuits WHERE id = ${ref.circuitId} AND house_id = ${houseId}`;
    if (!c) throw new HttpError(400, 'invalid_reference', { field: 'circuitId' });
  }
  if (ref.generatorId) {
    const [g] = await sql`SELECT 1 FROM heat_generators WHERE id = ${ref.generatorId} AND house_id = ${houseId}`;
    if (!g) throw new HttpError(400, 'invalid_reference', { field: 'generatorId' });
  }
}

export async function houseRoutes(app: FastifyInstance, { sql }: { sql: Sql }): Promise<void> {
  const user = (req: FastifyRequest) => req.userId!;

  // ------------------------------------------------------------ houses

  app.get('/houses', async (req): Promise<HouseSummary[]> => {
    const rows = await sql<HouseSummary[]>`
      WITH access AS (
        SELECT house_id, role FROM house_memberships WHERE user_id = ${user(req)}
        UNION ALL
        SELECT p.house_id, s.role::text::house_role FROM process_shares s
        JOIN balancing_processes p ON p.id = s.process_id WHERE s.user_id = ${user(req)}
      ), best AS (
        -- enum order is owner < editor < viewer, so min() is the strongest role
        SELECT house_id, min(role) AS role FROM access GROUP BY house_id
      )
      SELECT h.id, h.name, h.insulation_grade, b.role,
             (SELECT p.id FROM balancing_processes p WHERE p.house_id = h.id AND p.status = 'active') AS active_process_id
      FROM houses h JOIN best b ON b.house_id = h.id
      WHERE h.archived_at IS NULL ORDER BY h.name`;
    return [...rows];
  });

  app.post('/houses', async (req, reply) => {
    const body = parse(houseBody, req.body);
    const houseId = await sql.begin(async (tx) => {
      const [h] = await tx<{ id: string }[]>`
        INSERT INTO houses (name, insulation_grade, created_by)
        VALUES (${body.name}, ${body.insulationGrade ?? null}, ${user(req)}) RETURNING id`;
      await tx`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${h!.id}, ${user(req)}, 'owner')`;
      return h!.id;
    });
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.get('/houses/:id', async (req: IdParams) => {
    const houseId = id(req.params.id);
    const role = await requireHouse(sql, user(req), houseId, 'viewer');
    return loadHouse(sql, houseId, role);
  });

  app.patch('/houses/:id', async (req: IdParams) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const body = parse(houseBody.partial(), req.body);
    await sql`
      UPDATE houses SET name = coalesce(${body.name ?? null}, name),
        insulation_grade = ${body.insulationGrade === undefined ? sql`insulation_grade` : body.insulationGrade},
        updated_at = now()
      WHERE id = ${houseId}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // Archive, not delete: processes and logs stay recoverable.
  app.delete('/houses/:id', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    await sql`UPDATE houses SET archived_at = now() WHERE id = ${houseId}`;
    return reply.code(204).send();
  });

  // ------------------------------------------------------------ generators

  app.post('/houses/:id/generators', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = parse(generatorBody, req.body);
    await sql`
      INSERT INTO heat_generators (house_id, type, manufacturer, model, manual_notes)
      VALUES (${houseId}, ${b.type}, ${b.manufacturer}, ${b.model}, ${b.manualNotes})`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/generators/:id', async (req: IdParams) => {
    const gid = id(req.params.id);
    const houseId = await houseOf(sql, 'generator', gid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(generatorBody.partial(), req.body));
    if (Object.keys(b).length > 0) await sql`UPDATE heat_generators SET ${sql(b)} WHERE id = ${gid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  app.delete('/generators/:id', async (req: IdParams) => {
    const gid = id(req.params.id);
    const houseId = await houseOf(sql, 'generator', gid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await sql`DELETE FROM heat_generators WHERE id = ${gid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ circuits

  app.post('/houses/:id/circuits', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = parse(circuitCreate, req.body);
    await assertSameHouse(sql, houseId, b);
    await sql`INSERT INTO circuits ${sql({ ...b, houseId })}`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/circuits/:id', async (req: IdParams) => {
    const cid = id(req.params.id);
    const houseId = await houseOf(sql, 'circuit', cid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(circuitPatch, req.body));
    if (b.slope !== undefined || b.shift !== undefined) await assertNoActiveProcess(sql, houseId);
    await assertSameHouse(sql, houseId, b);
    if (Object.keys(b).length > 0) {
      await sql`UPDATE circuits SET ${sql(b)}, version = version + 1, updated_at = now() WHERE id = ${cid}`;
    }
    return loadHouse(sql, houseId, 'owner');
  });

  app.delete('/circuits/:id', async (req: IdParams) => {
    const cid = id(req.params.id);
    const houseId = await houseOf(sql, 'circuit', cid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await assertNoHistory(sql, 'circuit', cid);
    await sql`DELETE FROM circuits WHERE id = ${cid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ rooms

  app.post('/houses/:id/rooms', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const { floorLabel, ...b } = parse(roomCreate, req.body);
    await assertSameHouse(sql, houseId, b);
    const fid = await floorId(sql, houseId, floorLabel);
    await sql`INSERT INTO rooms ${sql({ ...b, houseId, floorId: fid })}`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  // Editors may change the target temperature; everything else is structure (owner).
  app.patch('/rooms/:id', async (req: IdParams) => {
    const rid = id(req.params.id);
    const houseId = await houseOf(sql, 'room', rid);
    const role = await requireHouse(sql, user(req), houseId, 'editor');
    const { floorLabel, ...b } = defined(parse(roomPatch, req.body));
    const structural = Object.keys(b).some((k) => k !== 'targetTempC') || floorLabel !== undefined;
    if (structural && !atLeast(role, 'owner')) throw new HttpError(403, 'forbidden');
    // Moving a room to another circuit mid-process would mix two circuits' feedback (D-32).
    if (b.circuitId !== undefined) {
      const [cur] = await sql<{ circuitId: string | null }[]>`SELECT circuit_id FROM rooms WHERE id = ${rid}`;
      if (cur && cur.circuitId !== b.circuitId) await assertNoActiveProcess(sql, houseId);
    }
    await assertSameHouse(sql, houseId, b);
    const patch: Record<string, unknown> = { ...b };
    if (floorLabel !== undefined) patch.floorId = await floorId(sql, houseId, floorLabel);
    if (Object.keys(patch).length > 0) await sql`UPDATE rooms SET ${sql(patch)} WHERE id = ${rid}`;
    return loadHouse(sql, houseId, role);
  });

  app.delete('/rooms/:id', async (req: IdParams) => {
    const rid = id(req.params.id);
    const houseId = await houseOf(sql, 'room', rid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await assertNoHistory(sql, 'room', rid);
    await sql`DELETE FROM rooms WHERE id = ${rid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ emitters

  app.post('/rooms/:id/emitters', async (req: IdParams, reply) => {
    const rid = id(req.params.id);
    const houseId = await houseOf(sql, 'room', rid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = parse(emitterCreate, req.body);
    await sql`INSERT INTO heat_emitters ${sql({ ...b, roomId: rid })}`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  // Editors may record valve settings (FR-05: "read the setting under the thermostat head").
  app.patch('/emitters/:id', async (req: IdParams) => {
    const eid = id(req.params.id);
    const houseId = await houseOf(sql, 'emitter', eid);
    const role = await requireHouse(sql, user(req), houseId, 'editor');
    const b = parse(
      z.object({
        name: optText(120).optional(),
        type: z.enum(EMITTER_TYPES).optional(),
        valveType: z.enum(VALVE_TYPES).optional(),
        setting: num(0, 99).nullish(),
        scaleMax: num(0, 99).nullish(),
        flowLMin: num(0, 50).nullish(),
      }),
      req.body,
    );
    Object.keys(b).forEach((k) => b[k as keyof typeof b] === undefined && delete b[k as keyof typeof b]);
    const valueKeys = ['setting', 'flowLMin'] as const;
    const structural = Object.keys(b).some((k) => !(valueKeys as readonly string[]).includes(k) && k !== 'scaleMax');
    if (structural && !atLeast(role, 'owner')) throw new HttpError(403, 'forbidden');
    if (b.setting !== undefined || b.flowLMin !== undefined) await assertNoActiveProcess(sql, houseId);
    if (Object.keys(b).length > 0) {
      try {
        await sql`UPDATE heat_emitters SET ${sql(b)}, version = version + 1, updated_at = now() WHERE id = ${eid}`;
      } catch (err) {
        if ((err as { code?: string }).code === '23514') throw new HttpError(400, 'setting_above_scale');
        throw err;
      }
    }
    return loadHouse(sql, houseId, role);
  });

  app.delete('/emitters/:id', async (req: IdParams) => {
    const eid = id(req.params.id);
    const houseId = await houseOf(sql, 'emitter', eid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await assertNoHistory(sql, 'emitter', eid);
    await sql`DELETE FROM heat_emitters WHERE id = ${eid}`;
    return loadHouse(sql, houseId, 'owner');
  });
}
