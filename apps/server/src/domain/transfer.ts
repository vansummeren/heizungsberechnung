import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { z } from 'zod';
import { TRANSFER_FORMAT, TRANSFER_MAX_BYTES, TRANSFER_VERSION, type TransferResult } from '@hb/shared';
import type { Sql, Tx } from '../db/index.js';
import { HttpError } from '../http.js';
import { imageInfo } from './image.js';
import { PLAN_MAX_BYTES, planSizeOk, type planStore } from './planStore.js';

// D-47: moves whole houses between instances. The file holds the rows of a house as
// they are in the database (column names included) plus its plan images. The schemas
// below are the contract: strict, so nothing is dropped silently. Ranges, enums and
// cross-field rules are left to the database's own types and checks.
//
// A new column goes in here too (a test compares with the database). Give it a
// `.default()` so that older files stay importable, and raise TRANSFER_VERSION.

const str = z.string().max(4000);
const optStr = str.nullable();
const n = z.number();
const optN = n.nullable();
const ts = z.string().datetime({ offset: true });
const optTs = ts.nullable();
const uid = z.string().uuid();
const optUid = uid.nullable();
const point = z.tuple([n, n]);

const houseRow = z.strictObject({
  id: uid,
  name: z.string().trim().min(1).max(120),
  insulation_grade: optStr,
  created_at: ts,
  updated_at: ts,
  design_outdoor_c: optN,
  air_change_rate: n,
  thermal_bridge_w_m2k: n,
  temp_unheated_c: n,
  temp_cellar_c: n,
  temp_ground_c: n,
  temp_attic_c: optN,
  energy_carrier: optStr,
  heating_value_kwh: optN,
  heating_efficiency: optN,
  hot_water_share: n,
  full_load_hours: n,
});

/** Tables of a house in the order they are inserted: a row only points at earlier tables or its own. */
const ROWS = {
  floors: z.strictObject({
    id: uid,
    label: str,
    level: optN,
    elevation_m: optN,
    height_m: optN,
    scale_px_per_m: optN,
    plan_pdf_page: optN,
    plan_uploaded_at: optTs,
    /** The image itself, base64. Type and size are read from it again on import. */
    plan: z.string().nullable(),
  }),
  heat_generators: z.strictObject({
    id: uid,
    type: str,
    manufacturer: optStr,
    model: optStr,
    manual_notes: optStr,
    floor_id: optUid,
    pos_x: optN,
    pos_y: optN,
  }),
  circuits: z.strictObject({
    id: uid,
    generator_id: optUid,
    name: str,
    supply_level: str,
    slope: optN,
    shift: optN,
    shift_step: n,
    slope_label: optStr,
    shift_label: optStr,
    min_supply_temp_c: optN,
    status: str,
    sort_order: n,
    version: n,
    updated_at: ts,
  }),
  manifolds: z.strictObject({
    id: uid,
    circuit_id: optUid,
    floor_id: optUid,
    name: str,
    pos_x: optN,
    pos_y: optN,
    pos_z: optN,
  }),
  rooms: z.strictObject({
    id: uid,
    circuit_id: optUid,
    manifold_id: optUid,
    floor_id: optUid,
    name: str,
    target_temp_c: n,
    volume_m3: optN,
    polygon: z.array(point).nullable(),
    undersized_suspect: z.boolean(),
    undersized_note: optStr,
    sort_order: n,
    pos_x: optN,
    pos_y: optN,
    air_change_rate: optN,
  }),
  heat_emitters: z.strictObject({
    id: uid,
    room_id: uid,
    name: optStr,
    type: str,
    valve_type: str,
    setting: optN,
    scale_max: optN,
    flow_l_min: optN,
    version: n,
    updated_at: ts,
  }),
  pipe_runs: z.strictObject({
    id: uid,
    circuit_id: uid,
    from_generator_id: optUid,
    from_manifold_id: optUid,
    to_manifold_id: optUid,
    to_room_id: optUid,
    diameter_mm: optN,
    estimated_length_m: optN,
    vertical_m: optN,
    path_geojson: z.strictObject({ type: z.literal('LineString'), coordinates: z.array(point).min(2) }).nullable(),
    floor_id: optUid,
    created_at: ts,
  }),
  room_surfaces: z.strictObject({
    id: uid,
    room_id: uid,
    kind: str,
    parent_id: optUid,
    edge_index: optN,
    area_m2: optN,
    construction: optStr,
    u_value: optN,
    adjacency: optStr,
    adjacent_room_id: optUid,
    needs_review: z.boolean(),
    sort_order: n,
    created_at: ts,
  }),
  house_consumption: z.strictObject({ year: n, amount: n }),
  balancing_processes: z.strictObject({
    id: uid,
    name: str,
    status: str,
    settling_days: n,
    created_at: ts,
    started_at: optTs,
    completed_at: optTs,
    thermostats_opened_at: optTs,
  }),
  outdoor_readings: z.strictObject({
    id: uid,
    process_id: uid,
    temp_c: n,
    recorded_at: ts,
    received_at: ts,
    /** Made by the person who exported; becomes the person who imports. */
    own: z.boolean(),
  }),
  change_logs: z.strictObject({
    id: uid,
    process_id: uid,
    target_type: z.enum(['circuit', 'emitter']),
    target_id: uid,
    parameter: str,
    old_value: optN,
    new_value: optN,
    outdoor_temp_c: optN,
    note: optStr,
    rollback_of: optUid,
    gate_override: z.boolean(),
    stable_at: optTs,
    created_at: ts,
    received_at: ts,
    reason: str,
    /** Name of someone else who made the change. */
    author_name: optStr,
    own: z.boolean(),
  }),
  observations: z.strictObject({
    id: uid,
    process_id: uid,
    room_id: uid,
    outdoor_temp_c: optN,
    feedback: str,
    measured_temp_c: optN,
    valves_open: z.boolean(),
    note: optStr,
    created_at: ts,
    received_at: ts,
    own: z.boolean(),
  }),
} as const;
type Table = keyof typeof ROWS;
type Row = Record<string, unknown>;
export const TABLES = Object.keys(ROWS) as Table[];

/** Columns that point at another row of the same house. */
const REFS: Record<string, Table> = {
  floor_id: 'floors',
  generator_id: 'heat_generators',
  from_generator_id: 'heat_generators',
  circuit_id: 'circuits',
  manifold_id: 'manifolds',
  from_manifold_id: 'manifolds',
  to_manifold_id: 'manifolds',
  room_id: 'rooms',
  to_room_id: 'rooms',
  adjacent_room_id: 'rooms',
  parent_id: 'room_surfaces',
  process_id: 'balancing_processes',
  rollback_of: 'change_logs',
};

/** Columns not in the file as such: set on import, or replaced by a field of the file. */
export const DERIVED: Partial<Record<Table | 'houses', readonly string[]>> = {
  houses: ['created_by', 'archived_at'],
  floors: ['house_id', 'plan_storage_key', 'plan_mime_type', 'plan_width_px', 'plan_height_px'],
  heat_generators: ['house_id'],
  circuits: ['house_id'],
  manifolds: ['house_id'],
  rooms: ['house_id'],
  house_consumption: ['house_id'],
  balancing_processes: ['house_id', 'created_by'],
  outdoor_readings: ['created_by'],
  change_logs: ['created_by'],
  observations: ['created_by'],
};
/** Fields of the file that are no columns. */
export const EXTRA = ['own', 'plan'];
/** Tables that stay behind: accounts and access belong to an instance. */
export const NOT_MOVED = ['users', 'sessions', 'house_memberships', 'process_shares', 'invites'];

export const columnsOf = (table: Table | 'houses'): string[] =>
  Object.keys((table === 'houses' ? houseRow : ROWS[table]).shape);

const transferSchema = z.strictObject({
  format: z.literal(TRANSFER_FORMAT),
  version: z.number().int().min(1),
  exportedAt: ts,
  houses: z
    .array(
      z.strictObject({
        house: houseRow,
        tables: z.strictObject(Object.fromEntries(TABLES.map((t) => [t, z.array(ROWS[t])])) as unknown as Record<Table, z.ZodType<Row[]>>),
      }),
    )
    .min(1),
});
type TransferFile = z.infer<typeof transferSchema>;

const invalid = (details: Record<string, unknown>) => new HttpError(400, 'invalid_transfer', details);

function parseTransfer(body: unknown): TransferFile {
  const head = z.object({ format: z.literal(TRANSFER_FORMAT), version: z.number() }).safeParse(body);
  if (!head.success) throw new HttpError(400, 'not_a_transfer');
  if (head.data.version > TRANSFER_VERSION) throw new HttpError(400, 'transfer_newer');
  const r = transferSchema.safeParse(body);
  if (r.success) return r.data;
  throw invalid({ issues: r.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })) });
}

// ---------------------------------------------------------------- export

/** The rows of a table that belong to a house, as JSON the way the database writes it. */
async function rowsOf(tx: Tx, table: Table | 'houses', houseId: string): Promise<Row[]> {
  const t = tx(table);
  const byRoom = tx`room_id IN (SELECT id FROM rooms WHERE house_id = ${houseId})`;
  const byProcess = tx`process_id IN (SELECT id FROM balancing_processes WHERE house_id = ${houseId})`;
  const where =
    table === 'houses'
      ? tx`id = ${houseId}`
      : table === 'heat_emitters' || table === 'room_surfaces'
        ? byRoom
        : table === 'pipe_runs'
          ? tx`circuit_id IN (SELECT id FROM circuits WHERE house_id = ${houseId})`
          : table === 'outdoor_readings' || table === 'change_logs' || table === 'observations'
            ? byProcess
            : tx`house_id = ${houseId}`;
  // As text: the client would turn the column names into camelCase.
  const rows = await tx<{ row: string }[]>`SELECT to_jsonb(x)::text AS row FROM ${t} x WHERE ${where}`;
  return rows.map((r) => JSON.parse(r.row) as Row);
}

const pick = (row: Row, keys: string[]): Row => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));

/** All of the given houses as one file. The caller has checked that the person owns them. */
export async function exportTransfer(sql: Sql, store: ReturnType<typeof planStore>, userId: string, houseIds: string[]): Promise<TransferFile> {
  return sql.begin('isolation level repeatable read read only', async (tx) => {
    const names = new Map(
      (
        await tx<{ id: string; displayName: string | null }[]>`
          SELECT DISTINCT u.id, u.display_name FROM users u
          JOIN change_logs c ON c.created_by = u.id JOIN balancing_processes p ON p.id = c.process_id
          WHERE p.house_id IN ${tx(houseIds)}`
      ).map((u) => [u.id, u.displayName]),
    );
    const houses: TransferFile['houses'] = [];
    let planBytes = 0;
    for (const houseId of houseIds) {
      const [house] = await rowsOf(tx, 'houses', houseId);
      const tables = {} as Record<Table, Row[]>;
      for (const table of TABLES) {
        const out: Row[] = [];
        for (const row of await rowsOf(tx, table, houseId)) {
          const r = pick(row, columnsOf(table));
          if ('own' in r) r.own = row.created_by === userId;
          if (table === 'change_logs') {
            r.author_name = r.own ? null : (names.get(row.created_by as string) ?? row.author_name ?? null);
          }
          if (table === 'floors' && row.plan_storage_key) {
            // A plan that cannot be read stops the export: better than a file that lacks it.
            const file = store.file(row.plan_storage_key as string);
            const missing = () => new HttpError(409, 'plan_missing', { floor: row.label });
            planBytes += (await stat(file).catch(() => Promise.reject(missing()))).size;
            if ((planBytes * 4) / 3 > TRANSFER_MAX_BYTES * 0.95) throw new HttpError(413, 'transfer_too_large');
            r.plan = (await readFile(file).catch(() => Promise.reject(missing()))).toString('base64');
          }
          out.push(r);
        }
        tables[table] = out;
      }
      houses.push({ house: pick(house!, columnsOf('houses')) as TransferFile['houses'][number]['house'], tables });
    }
    return { format: TRANSFER_FORMAT, version: TRANSFER_VERSION, exportedAt: new Date().toISOString(), houses };
  }) as Promise<TransferFile>;
}

// ---------------------------------------------------------------- import

/** One statement per table, so rows may point at each other (openings → wall, rollback → change). */
async function insertRows(tx: Tx, table: Table | 'houses', rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const cols = tx(Object.keys(rows[0]!));
  await tx`
    INSERT INTO ${tx(table)} (${cols})
    SELECT ${cols} FROM jsonb_populate_recordset(NULL::${tx(table)}, ${JSON.stringify(rows)}::text::jsonb)`;
}

/**
 * Creates every house of the file as a new one owned by this person. All ids are new,
 * so nothing existing is touched, also when the file comes from this very instance.
 * All or nothing: a file that does not fit leaves neither rows nor plan images.
 */
export async function importTransfer(sql: Sql, store: ReturnType<typeof planStore>, userId: string, body: unknown): Promise<TransferResult> {
  const file = parseTransfer(body);
  const saved: string[] = [];
  try {
    return (await sql.begin(async (tx) => {
      const result: TransferResult = { houses: [] };
      for (const { house, tables } of file.houses) {
        const houseId = randomUUID();
        await insertRows(tx, 'houses', [{ ...house, id: houseId, created_by: userId }]);
        await tx`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${houseId}, ${userId}, 'owner')`;

        const ids = new Map<string, string>();
        const key = (table: Table, old: unknown) => `${table}:${String(old).toLowerCase()}`;
        for (const table of TABLES) for (const r of tables[table]) if ('id' in r) ids.set(key(table, r.id), randomUUID());

        for (const table of TABLES) {
          const rows: Row[] = [];
          for (const [i, source] of tables[table].entries()) {
            const { own, plan, ...r } = source;
            if ('id' in r) r.id = ids.get(key(table, r.id));
            for (const [col, target] of Object.entries(REFS)) {
              if (r[col] == null) continue;
              const id = ids.get(key(target, r[col]));
              if (!id) throw invalid({ path: `${table}.${i}.${col}` });
              r[col] = id;
            }
            if (table === 'change_logs') {
              // No foreign key: the log may name something that no longer exists.
              const target = key(r.target_type === 'circuit' ? 'circuits' : 'heat_emitters', r.target_id);
              if (!ids.has(target)) ids.set(target, randomUUID());
              r.target_id = ids.get(target);
            }
            const derived = DERIVED[table] ?? [];
            if (derived.includes('house_id')) r.house_id = houseId;
            if (table === 'balancing_processes') r.created_by = userId;
            else if (derived.includes('created_by')) r.created_by = own ? userId : null;
            if (table === 'floors') Object.assign(r, await savePlan(plan as string | null, `floors.${i}.plan`));
            rows.push(r);
          }
          await insertRows(tx, table, rows);
        }
        result.houses.push({ id: houseId, name: house.name });
      }
      return result;
    })) as TransferResult;
  } catch (err) {
    await Promise.all(saved.map((k) => store.remove(k)));
    // Class 22 and 23: a value the column or a check does not accept.
    const code = (err as { code?: string }).code;
    if (!(err instanceof HttpError) && /^2[23]/.test(code ?? '')) {
      throw invalid({ table: (err as { table_name?: string }).table_name, constraint: (err as { constraint_name?: string }).constraint_name });
    }
    throw err;
  }

  async function savePlan(plan: string | null, path: string): Promise<Row> {
    if (plan == null) {
      return { plan_storage_key: null, plan_mime_type: null, plan_width_px: null, plan_height_px: null, plan_pdf_page: null, plan_uploaded_at: null };
    }
    const image = Buffer.from(plan, 'base64');
    const info = image.length <= PLAN_MAX_BYTES ? imageInfo(image) : null;
    if (!info || !planSizeOk(info)) throw invalid({ path });
    const storageKey = await store.save(image);
    saved.push(storageKey);
    return { plan_storage_key: storageKey, plan_mime_type: info.mimeType, plan_width_px: info.width, plan_height_px: info.height };
  }
}
