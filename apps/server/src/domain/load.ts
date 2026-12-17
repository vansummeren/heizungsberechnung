import {
  evaluateProcess,
  isStableAfter,
  circuitChanges,
  type ChangeLogEntry,
  type Circuit,
  type Emitter,
  type EngineChange,
  type EngineInput,
  type Generator,
  type HouseDetail,
  type HouseRole,
  type ObservationDto,
  type OutdoorReadingDto,
  type ProcessState,
  type ProcessSummary,
  type Room,
  type Serialized,
} from '@hb/shared';
import type { Sql } from '../db/index.js';
import { notFound } from '../http.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Dates → ISO strings, recursively (what JSON.stringify would do, but typed). */
function serialize<T>(value: T): Serialized<T> {
  return JSON.parse(JSON.stringify(value)) as Serialized<T>;
}

interface ProcessRow {
  id: string;
  houseId: string;
  name: string;
  status: ProcessSummary['status'];
  settlingDays: number;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  thermostatsOpenedAt: Date | null;
}

function toProcessSummary(p: ProcessRow): ProcessSummary {
  return {
    id: p.id,
    name: p.name,
    status: p.status,
    settlingDays: p.settlingDays,
    createdAt: p.createdAt.toISOString(),
    startedAt: iso(p.startedAt),
    completedAt: iso(p.completedAt),
    thermostatsOpenedAt: iso(p.thermostatsOpenedAt),
  };
}

export async function loadHouse(sql: Sql, houseId: string, role: HouseRole): Promise<HouseDetail> {
  const [house] = await sql<{ id: string; name: string; insulationGrade: HouseDetail['insulationGrade'] }[]>`
    SELECT id, name, insulation_grade FROM houses WHERE id = ${houseId} AND archived_at IS NULL`;
  if (!house) throw notFound();

  const [generators, circuits, rooms, emitters, processes] = await Promise.all([
    sql<Generator[]>`
      SELECT id, type, manufacturer, model, manual_notes FROM heat_generators
      WHERE house_id = ${houseId} ORDER BY id`,
    sql<Circuit[]>`
      SELECT id, generator_id, name, supply_level, slope, shift, shift_step, slope_label, shift_label,
             min_supply_temp_c, status, sort_order, version
      FROM circuits WHERE house_id = ${houseId} ORDER BY sort_order, name`,
    sql<Omit<Room, 'emitters'>[]>`
      SELECT r.id, r.circuit_id, f.label AS floor_label, r.name, r.target_temp_c, r.volume_m3,
             r.undersized_suspect, r.undersized_note, r.sort_order
      FROM rooms r LEFT JOIN floors f ON f.id = r.floor_id
      WHERE r.house_id = ${houseId} ORDER BY r.sort_order, r.name`,
    sql<Emitter[]>`
      SELECT e.id, e.room_id, e.name, e.type, e.valve_type, e.setting, e.scale_max, e.flow_l_min, e.version
      FROM heat_emitters e JOIN rooms r ON r.id = e.room_id
      WHERE r.house_id = ${houseId} ORDER BY e.name NULLS LAST, e.id`,
    sql<ProcessRow[]>`
      SELECT id, house_id, name, status, settling_days, created_at, started_at, completed_at, thermostats_opened_at
      FROM balancing_processes WHERE house_id = ${houseId} ORDER BY created_at DESC`,
  ]);

  return {
    ...house,
    role,
    generators: [...generators],
    circuits: [...circuits],
    rooms: rooms.map((r) => ({ ...r, emitters: emitters.filter((e) => e.roomId === r.id) })),
    processes: processes.map(toProcessSummary),
  };
}

export async function loadProcessRow(sql: Sql, processId: string): Promise<ProcessRow> {
  const [p] = await sql<ProcessRow[]>`
    SELECT id, house_id, name, status, settling_days, created_at, started_at, completed_at, thermostats_opened_at
    FROM balancing_processes WHERE id = ${processId}`;
  if (!p) throw notFound();
  return p;
}

interface ChangeRow extends Omit<ChangeLogEntry, 'createdAt' | 'stableAt' | 'stable' | 'rolledBack'> {
  createdAt: Date;
  stableAt: Date | null;
}

export function engineInput(
  house: HouseDetail,
  process: ProcessRow,
  readings: { tempC: number; recordedAt: Date }[],
  changes: ChangeRow[],
  observations: { roomId: string; feedback: ObservationDto['feedback']; valvesOpen: boolean; createdAt: Date }[],
  now: Date,
): EngineInput {
  return {
    process: { settlingDays: process.settlingDays, thermostatsOpenedAt: process.thermostatsOpenedAt },
    circuits: house.circuits.map((c) => ({ id: c.id, name: c.name, slope: c.slope, shift: c.shift, shiftStep: c.shiftStep })),
    rooms: house.rooms.map((r) => ({ id: r.id, name: r.name, circuitId: r.circuitId })),
    emitters: house.rooms.flatMap((r) =>
      r.emitters.map((e) => ({
        id: e.id,
        roomId: e.roomId,
        type: e.type,
        valveType: e.valveType,
        setting: e.setting,
        scaleMax: e.scaleMax,
        flowLMin: e.flowLMin,
      })),
    ),
    observations,
    changes: changes.map((c) => ({
      id: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
      parameter: c.parameter,
      oldValue: c.oldValue,
      newValue: c.newValue,
      reason: c.reason,
      rollbackOf: c.rollbackOf,
      stableAt: c.stableAt,
      createdAt: c.createdAt,
    })),
    readings,
    now,
  };
}

export async function loadProcessState(
  sql: Sql,
  processId: string,
  role: HouseRole,
  now = new Date(),
): Promise<ProcessState> {
  const process = await loadProcessRow(sql, processId);
  const house = await loadHouse(sql, process.houseId, role);

  const [readings, changes, observations] = await Promise.all([
    sql<{ id: string; tempC: number; recordedAt: Date }[]>`
      SELECT id, temp_c, recorded_at FROM outdoor_readings
      WHERE process_id = ${processId} ORDER BY recorded_at`,
    sql<ChangeRow[]>`
      SELECT c.id, c.target_type, c.target_id, c.parameter, c.old_value, c.new_value, c.outdoor_temp_c,
             c.note, c.reason, c.rollback_of, c.gate_override, c.stable_at, c.created_by,
             u.display_name AS created_by_name, c.created_at
      FROM change_logs c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.process_id = ${processId} ORDER BY c.created_at`,
    sql<(Omit<ObservationDto, 'createdAt'> & { createdAt: Date })[]>`
      SELECT id, room_id, outdoor_temp_c, feedback, measured_temp_c, valves_open, note, created_at
      FROM observations WHERE process_id = ${processId} ORDER BY created_at`,
  ]);

  const input = engineInput(house, process, [...readings], [...changes], [...observations], now);
  const evaluation = evaluateProcess(input);

  // Stable flag per change (D-07, D-18), judged within its circuit's history.
  const roomCircuit = new Map(house.rooms.map((r) => [r.id, r.circuitId]));
  const emitterCircuit = new Map(house.rooms.flatMap((r) => r.emitters.map((e) => [e.id, r.circuitId] as const)));
  const rolledBack = new Set(changes.map((c) => c.rollbackOf).filter(Boolean));
  const entries: ChangeLogEntry[] = changes.map((c) => {
    const circuitId = c.targetType === 'circuit' ? c.targetId : emitterCircuit.get(c.targetId) ?? null;
    const engineChange = input.changes.find((e) => e.id === c.id)! as EngineChange;
    const stable =
      circuitId != null &&
      isStableAfter(
        engineChange,
        [...roomCircuit].filter(([, cid]) => cid === circuitId).map(([rid]) => rid),
        circuitChanges(circuitId, input.changes, input.rooms, input.emitters),
        input.observations,
        process.settlingDays,
        now,
      );
    return {
      ...c,
      rolledBack: rolledBack.has(c.id),
      stable,
      stableAt: iso(c.stableAt),
      createdAt: c.createdAt.toISOString(),
    };
  });

  return {
    process: toProcessSummary(process),
    house,
    readings: readings.map((r) => ({ id: r.id, tempC: r.tempC, recordedAt: r.recordedAt.toISOString() }) satisfies OutdoorReadingDto),
    changes: entries,
    observations: observations.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
    evaluation: serialize(evaluation),
  };
}
