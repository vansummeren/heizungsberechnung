import {
  buildProcessState,
  type ChangeRecord,
  type Circuit,
  type Emitter,
  type Floor,
  type Generator,
  type HouseDetail,
  type HouseRole,
  type Manifold,
  type PipeRun,
  type PlanPoint,
  type ObservationDto,
  type ProcessState,
  type ProcessSummary,
  type Room,
} from '@hb/shared';
import type { Sql } from '../db/index.js';
import { notFound } from '../http.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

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

  const [generators, circuits, rooms, emitters, processes, floors, manifolds, pipeRuns] = await Promise.all([
    sql<Generator[]>`
      SELECT id, type, manufacturer, model, manual_notes, floor_id, pos_x, pos_y FROM heat_generators
      WHERE house_id = ${houseId} ORDER BY id`,
    sql<Circuit[]>`
      SELECT id, generator_id, name, supply_level, slope, shift, shift_step, slope_label, shift_label,
             min_supply_temp_c, status, sort_order, version
      FROM circuits WHERE house_id = ${houseId} ORDER BY sort_order, name`,
    sql<Omit<Room, 'emitters'>[]>`
      SELECT r.id, r.circuit_id, f.label AS floor_label, r.floor_id, r.pos_x, r.pos_y, r.polygon, r.name,
             r.target_temp_c, r.volume_m3, r.undersized_suspect, r.undersized_note, r.sort_order
      FROM rooms r LEFT JOIN floors f ON f.id = r.floor_id
      WHERE r.house_id = ${houseId} ORDER BY f.level NULLS LAST, r.sort_order, r.name`,
    sql<Emitter[]>`
      SELECT e.id, e.room_id, e.name, e.type, e.valve_type, e.setting, e.scale_max, e.flow_l_min, e.version
      FROM heat_emitters e JOIN rooms r ON r.id = e.room_id
      WHERE r.house_id = ${houseId} ORDER BY e.name NULLS LAST, e.id`,
    sql<ProcessRow[]>`
      SELECT id, house_id, name, status, settling_days, created_at, started_at, completed_at, thermostats_opened_at
      FROM balancing_processes WHERE house_id = ${houseId} ORDER BY created_at DESC`,
    sql<FloorRow[]>`
      SELECT id, label, level, elevation_m, height_m, plan_storage_key, plan_mime_type, plan_pdf_page,
             plan_width_px, plan_height_px, plan_uploaded_at, scale_px_per_m
      FROM floors WHERE house_id = ${houseId} ORDER BY level NULLS LAST, elevation_m NULLS LAST, label`,
    sql<Manifold[]>`
      SELECT id, name, circuit_id, floor_id, pos_x, pos_y FROM manifolds
      WHERE house_id = ${houseId} ORDER BY name, id`,
    sql<(Omit<PipeRun, 'path'> & { pathGeojson: { coordinates?: PlanPoint[] } | null })[]>`
      SELECT p.id, p.circuit_id, p.from_generator_id, p.from_manifold_id, p.to_manifold_id, p.to_room_id,
             p.diameter_mm, p.estimated_length_m, p.vertical_m, p.floor_id, p.path_geojson
      FROM pipe_runs p JOIN circuits c ON c.id = p.circuit_id
      WHERE c.house_id = ${houseId} ORDER BY c.sort_order, c.name, p.created_at, p.id`,
  ]);

  return {
    ...house,
    role,
    generators: [...generators],
    circuits: [...circuits],
    rooms: rooms.map((r) => ({ ...r, emitters: emitters.filter((e) => e.roomId === r.id) })),
    processes: processes.map(toProcessSummary),
    floors: floors.map(toFloor),
    manifolds: [...manifolds],
    pipeRuns: pipeRuns.map(({ pathGeojson, ...p }) => ({ ...p, path: pathGeojson?.coordinates ?? null })),
  };
}

export interface FloorRow {
  id: string;
  label: string;
  level: number | null;
  elevationM: number | null;
  heightM: number | null;
  planStorageKey: string | null;
  planMimeType: string | null;
  planPdfPage: number | null;
  planWidthPx: number | null;
  planHeightPx: number | null;
  planUploadedAt: Date | null;
  scalePxPerM: number | null;
}

function toFloor(f: FloorRow): Floor {
  return {
    id: f.id,
    label: f.label,
    level: f.level,
    elevationM: f.elevationM,
    heightM: f.heightM,
    plan:
      f.planStorageKey && f.planMimeType && f.planWidthPx && f.planHeightPx && f.planUploadedAt
        ? {
            mimeType: f.planMimeType,
            widthPx: f.planWidthPx,
            heightPx: f.planHeightPx,
            pdfPage: f.planPdfPage,
            uploadedAt: f.planUploadedAt.toISOString(),
          }
        : null,
    scalePxPerM: f.scalePxPerM,
  };
}

export async function loadProcessRow(sql: Sql, processId: string): Promise<ProcessRow> {
  const [p] = await sql<ProcessRow[]>`
    SELECT id, house_id, name, status, settling_days, created_at, started_at, completed_at, thermostats_opened_at
    FROM balancing_processes WHERE id = ${processId}`;
  if (!p) throw notFound();
  return p;
}

interface ChangeRow extends Omit<ChangeRecord, 'createdAt' | 'stableAt'> {
  createdAt: Date;
  stableAt: Date | null;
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

  return buildProcessState(
    {
      process: toProcessSummary(process),
      house,
      readings: readings.map((r) => ({ id: r.id, tempC: r.tempC, recordedAt: r.recordedAt.toISOString() })),
      changes: changes.map((c) => ({ ...c, stableAt: iso(c.stableAt), createdAt: c.createdAt.toISOString() })),
      observations: observations.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
    },
    now,
  );
}
