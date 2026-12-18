import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CHANGE_PARAMETERS,
  CHANGE_REASONS,
  CHANGE_TARGET_TYPES,
  FEEDBACK_VALUES,
  evaluateWeatherGate,
  gateAllowsChange,
  type ChangeParameter,
  type ChangeTargetType,
  type ProcessSummary,
} from '@hb/shared';
import type { Sql, Tx } from '../db/index.js';
import { HttpError, notFound, parse } from '../http.js';
import { requireHouse, requireProcess } from '../domain/access.js';
import { loadHouse, loadProcessRow, loadProcessState } from '../domain/load.js';

const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });

const processBody = z.object({
  name: z.string().trim().min(1).max(120),
  settlingDays: z.number().int().min(1).max(21).optional(),
});

const readingBody = z.object({
  id: uuid,
  tempC: z.number().finite().min(-40).max(45),
  recordedAt: isoDate.optional(),
});

const observationBody = z.object({
  id: uuid,
  roomId: uuid,
  feedback: z.enum(FEEDBACK_VALUES),
  valvesOpen: z.boolean(),
  measuredTempC: z.number().finite().min(-10).max(40).nullish(),
  note: z.string().trim().max(2000).nullish(),
  createdAt: isoDate.optional(),
});

const changeBody = z.object({
  id: uuid,
  targetType: z.enum(CHANGE_TARGET_TYPES),
  targetId: uuid,
  parameter: z.enum(CHANGE_PARAMETERS),
  newValue: z.number().finite().min(-99).max(99),
  reason: z.enum(CHANGE_REASONS).exclude(['rollback']),
  note: z.string().trim().max(2000).nullish(),
  gateOverride: z.boolean().optional(),
  expectedVersion: z.number().int().optional(),
  createdAt: isoDate.optional(),
});

const rollbackBody = z.object({ id: uuid, note: z.string().trim().max(2000).nullish(), createdAt: isoDate.optional() });

type P = FastifyRequest<{ Params: { pid: string } }>;
type PC = FastifyRequest<{ Params: { pid: string; cid: string } }>;
type PR = FastifyRequest<{ Params: { pid: string; rid: string } }>;
type H = FastifyRequest<{ Params: { id: string } }>;

function id(value: string): string {
  if (!uuid.safeParse(value).success) throw notFound();
  return value;
}

/** Which column a change touches. Circuits: slope/shift; emitters: valve setting/flow. */
const COLUMN: Record<ChangeTargetType, Partial<Record<ChangeParameter, string>>> = {
  circuit: { slope: 'slope', shift: 'shift' },
  emitter: { valve_setting: 'setting', flow_l_min: 'flow_l_min' },
};

interface Target {
  value: number | null;
  version: number;
  scaleMax: number | null;
}

/** Locks the target row (inside a transaction) and checks it belongs to the house. */
async function lockTarget(tx: Tx, houseId: string, type: ChangeTargetType, targetId: string, column: string): Promise<Target> {
  const rows =
    type === 'circuit'
      ? await tx<Target[]>`
          SELECT ${tx(column)} AS value, version, NULL::numeric AS scale_max
          FROM circuits WHERE id = ${targetId} AND house_id = ${houseId} FOR UPDATE`
      : await tx<Target[]>`
          SELECT e.${tx(column)} AS value, e.version, e.scale_max
          FROM heat_emitters e JOIN rooms r ON r.id = e.room_id
          WHERE e.id = ${targetId} AND r.house_id = ${houseId} FOR UPDATE OF e`;
  if (!rows[0]) throw new HttpError(400, 'invalid_reference', { field: 'targetId' });
  return rows[0];
}

async function writeTarget(tx: Tx, type: ChangeTargetType, targetId: string, column: string, value: number | null) {
  if (type === 'circuit') {
    await tx`UPDATE circuits SET ${tx(column)} = ${value}, version = version + 1, updated_at = now() WHERE id = ${targetId}`;
  } else {
    await tx`UPDATE heat_emitters SET ${tx(column)} = ${value}, version = version + 1, updated_at = now() WHERE id = ${targetId}`;
  }
}

async function latestReading(sql: Sql, processId: string) {
  return sql<{ tempC: number; recordedAt: Date }[]>`
    SELECT temp_c, recorded_at FROM outdoor_readings WHERE process_id = ${processId} ORDER BY recorded_at`;
}

export async function processRoutes(app: FastifyInstance, { sql }: { sql: Sql }): Promise<void> {
  const user = (req: FastifyRequest) => req.userId!;

  app.post('/houses/:id/processes', async (req: H, reply): Promise<ProcessSummary> => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = parse(processBody, req.body);
    const [p] = await sql<{ id: string }[]>`
      INSERT INTO balancing_processes (house_id, name, settling_days, created_by)
      VALUES (${houseId}, ${b.name}, ${b.settlingDays ?? 3}, ${user(req)}) RETURNING id`;
    reply.code(201);
    const house = await loadHouse(sql, houseId, 'owner');
    return house.processes.find((x) => x.id === p!.id)!;
  });

  app.get('/processes/:pid', async (req: P) => {
    const pid = id(req.params.pid);
    const { role } = await requireProcess(sql, user(req), pid, 'viewer');
    return loadProcessState(sql, pid, role);
  });

  app.patch('/processes/:pid', async (req: P) => {
    const pid = id(req.params.pid);
    const { role } = await requireProcess(sql, user(req), pid, 'owner');
    const b = parse(processBody.partial(), req.body);
    await sql`
      UPDATE balancing_processes
      SET name = coalesce(${b.name ?? null}, name), settling_days = coalesce(${b.settlingDays ?? null}, settling_days)
      WHERE id = ${pid}`;
    return loadProcessState(sql, pid, role);
  });

  /**
   * Phase 2 checklist done: all thermostat heads fully open or removed. Starts the
   * process; only one process per house can be active (D-04).
   */
  app.post('/processes/:pid/thermostats-opened', async (req: P) => {
    const pid = id(req.params.pid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'editor');
    const p = await loadProcessRow(sql, pid);
    if (p.status === 'completed' || p.status === 'archived') throw new HttpError(409, 'process_closed');
    try {
      await sql.begin(async (tx) => {
        await tx`
          UPDATE balancing_processes
          SET thermostats_opened_at = coalesce(thermostats_opened_at, now()),
              status = 'active', started_at = coalesce(started_at, now())
          WHERE id = ${pid}`;
        await tx`UPDATE circuits SET status = 'tuning' WHERE house_id = ${houseId} AND status = 'locked'`;
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'other_process_active');
      throw err;
    }
    return loadProcessState(sql, pid, role);
  });

  /** Phase 6. Without `force`, only when every room reports "perfect". */
  app.post('/processes/:pid/complete', async (req: P) => {
    const pid = id(req.params.pid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'owner');
    const { force } = parse(z.object({ force: z.boolean().optional() }), req.body ?? {});
    const state = await loadProcessState(sql, pid, role);
    if (state.process.status !== 'active') throw new HttpError(409, 'process_not_active');
    if (!state.evaluation.readyToComplete && !force) throw new HttpError(409, 'not_ready');
    await sql.begin(async (tx) => {
      await tx`UPDATE balancing_processes SET status = 'completed', completed_at = now() WHERE id = ${pid}`;
      await tx`UPDATE circuits SET status = 'balanced' WHERE house_id = ${houseId}`;
    });
    return loadProcessState(sql, pid, role);
  });

  // Idempotent by client id (offline outbox replays). ON CONFLICT on the id only
  // accepts a replay into the same process.
  app.post('/processes/:pid/readings', async (req: P, reply) => {
    const pid = id(req.params.pid);
    const { role } = await requireProcess(sql, user(req), pid, 'editor');
    const b = parse(readingBody, req.body);
    const [row] = await sql<{ processId: string }[]>`
      INSERT INTO outdoor_readings (id, process_id, temp_c, recorded_at, created_by)
      VALUES (${b.id}, ${pid}, ${b.tempC}, ${b.recordedAt ?? new Date()}, ${user(req)})
      ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id RETURNING process_id`;
    if (row!.processId !== pid) throw new HttpError(409, 'id_conflict');
    reply.code(201);
    return loadProcessState(sql, pid, role);
  });

  app.post('/processes/:pid/observations', async (req: P, reply) => {
    const pid = id(req.params.pid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'editor');
    const b = parse(observationBody, req.body);
    const [room] = await sql`SELECT 1 FROM rooms WHERE id = ${b.roomId} AND house_id = ${houseId}`;
    if (!room) throw new HttpError(400, 'invalid_reference', { field: 'roomId' });
    const latest = (await latestReading(sql, pid)).at(-1);
    const [row] = await sql<{ processId: string }[]>`
      INSERT INTO observations (id, process_id, room_id, outdoor_temp_c, feedback, measured_temp_c, valves_open, note, created_by, created_at)
      VALUES (${b.id}, ${pid}, ${b.roomId}, ${latest?.tempC ?? null}, ${b.feedback}, ${b.measuredTempC ?? null},
              ${b.valvesOpen}, ${b.note ?? null}, ${user(req)}, ${b.createdAt ?? new Date()})
      ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id RETURNING process_id`;
    if (row!.processId !== pid) throw new HttpError(409, 'id_conflict');
    reply.code(201);
    return loadProcessState(sql, pid, role);
  });

  /**
   * FR-02: applies a curve or valve change and logs it with the old value from the
   * database. Guardrails: process active (thermostats opened), weather gate (FR-03,
   * D-05), optimistic version check for offline edits.
   */
  app.post('/processes/:pid/changes', async (req: P, reply) => {
    const pid = id(req.params.pid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'editor');
    const b = parse(changeBody, req.body);
    const column = COLUMN[b.targetType][b.parameter];
    if (!column) throw new HttpError(400, 'parameter_not_for_target');

    const [existing] = await sql<{ processId: string }[]>`SELECT process_id FROM change_logs WHERE id = ${b.id}`;
    if (existing) {
      if (existing.processId !== pid) throw new HttpError(409, 'id_conflict');
      return loadProcessState(sql, pid, role); // replay of an already applied change
    }

    const process = await loadProcessRow(sql, pid);
    if (process.status !== 'active') throw new HttpError(409, 'process_not_active');

    // D-35: judged at the time the change was made (a change recorded offline arrives
    // later); only readings up to that time count, and never a time in the future.
    const now = new Date();
    const madeAt = b.createdAt && new Date(b.createdAt) < now ? new Date(b.createdAt) : now;
    const readings = (await latestReading(sql, pid)).filter((r) => r.recordedAt <= madeAt);
    const gate = evaluateWeatherGate(readings, madeAt);
    if (!gateAllowsChange(gate, b.gateOverride ?? false)) {
      throw new HttpError(409, 'weather_gate', { level: gate.level });
    }

    await sql.begin(async (tx) => {
      const target = await lockTarget(tx, houseId, b.targetType, b.targetId, column);
      if (b.expectedVersion !== undefined && b.expectedVersion !== target.version) {
        throw new HttpError(409, 'conflict', { currentValue: target.value, currentVersion: target.version });
      }
      if (b.parameter === 'valve_setting' && target.scaleMax != null && b.newValue > target.scaleMax) {
        throw new HttpError(400, 'setting_above_scale');
      }
      await writeTarget(tx, b.targetType, b.targetId, column, b.newValue);
      await tx`
        INSERT INTO change_logs (id, process_id, target_type, target_id, parameter, old_value, new_value,
                                 outdoor_temp_c, note, reason, gate_override, created_by, created_at)
        VALUES (${b.id}, ${pid}, ${b.targetType}, ${b.targetId}, ${b.parameter}, ${target.value}, ${b.newValue},
                ${readings.at(-1)?.tempC ?? null}, ${b.note ?? null}, ${b.reason},
                ${gate.level === 'warning' && (b.gateOverride ?? false)}, ${user(req)}, ${madeAt})`;
    });
    reply.code(201);
    return loadProcessState(sql, pid, role);
  });

  /**
   * Rollback (FR-02, D-07): a new log entry with the values swapped. Refused when the
   * value was changed again since, so a rollback never silently overwrites a newer
   * change. Not subject to the weather gate.
   */
  app.post('/processes/:pid/changes/:cid/rollback', async (req: PC, reply) => {
    const pid = id(req.params.pid);
    const cid = id(req.params.cid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'editor');
    const b = parse(rollbackBody, req.body);

    const [replay] = await sql<{ processId: string }[]>`SELECT process_id FROM change_logs WHERE id = ${b.id}`;
    if (replay) {
      if (replay.processId !== pid) throw new HttpError(409, 'id_conflict');
      return loadProcessState(sql, pid, role);
    }

    const [orig] = await sql<
      { targetType: ChangeTargetType; targetId: string; parameter: ChangeParameter; oldValue: number | null; newValue: number | null }[]
    >`SELECT target_type, target_id, parameter, old_value, new_value FROM change_logs WHERE id = ${cid} AND process_id = ${pid}`;
    if (!orig) throw notFound();
    const [done] = await sql`SELECT 1 FROM change_logs WHERE rollback_of = ${cid}`;
    if (done) throw new HttpError(409, 'already_rolled_back');
    const column = COLUMN[orig.targetType][orig.parameter]!;
    const latest = (await latestReading(sql, pid)).at(-1);

    await sql.begin(async (tx) => {
      const target = await lockTarget(tx, houseId, orig.targetType, orig.targetId, column);
      if (target.value !== orig.newValue) {
        throw new HttpError(409, 'changed_since', { currentValue: target.value });
      }
      await writeTarget(tx, orig.targetType, orig.targetId, column, orig.oldValue);
      await tx`
        INSERT INTO change_logs (id, process_id, target_type, target_id, parameter, old_value, new_value,
                                 outdoor_temp_c, note, reason, rollback_of, created_by, created_at)
        VALUES (${b.id}, ${pid}, ${orig.targetType}, ${orig.targetId}, ${orig.parameter}, ${orig.newValue},
                ${orig.oldValue}, ${latest?.tempC ?? null}, ${b.note ?? null}, 'rollback', ${cid}, ${user(req)}, ${b.createdAt ?? new Date()})`;
    });
    reply.code(201);
    return loadProcessState(sql, pid, role);
  });

  app.post('/processes/:pid/changes/:cid/stable', async (req: PC) => {
    const pid = id(req.params.pid);
    const cid = id(req.params.cid);
    const { role } = await requireProcess(sql, user(req), pid, 'editor');
    const res = await sql`
      UPDATE change_logs SET stable_at = coalesce(stable_at, now()) WHERE id = ${cid} AND process_id = ${pid}`;
    if (res.count === 0) throw notFound();
    return loadProcessState(sql, pid, role);
  });

  /** FR-06: note a room as suspected undersized (emitter or pipe), or clear the note. */
  app.post('/processes/:pid/rooms/:rid/undersized', async (req: PR) => {
    const pid = id(req.params.pid);
    const rid = id(req.params.rid);
    const { role, houseId } = await requireProcess(sql, user(req), pid, 'editor');
    const b = parse(z.object({ suspect: z.boolean(), note: z.string().trim().max(2000).nullish() }), req.body);
    const res = await sql`
      UPDATE rooms SET undersized_suspect = ${b.suspect}, undersized_note = ${b.suspect ? (b.note ?? null) : null}
      WHERE id = ${rid} AND house_id = ${houseId}`;
    if (res.count === 0) throw notFound();
    return loadProcessState(sql, pid, role);
  });

  /** Recommendations only (cheap poll); the full state also contains them. */
  app.get('/processes/:pid/recommendations', async (req: P) => {
    const pid = id(req.params.pid);
    const { role } = await requireProcess(sql, user(req), pid, 'viewer');
    const state = await loadProcessState(sql, pid, role);
    return state.evaluation;
  });

}
