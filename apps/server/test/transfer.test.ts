import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { HouseDetail, HouseExport, ProcessState, TransferResult } from '@hb/shared';
import { buildApp } from '../src/app.js';
import { Sealer } from '../src/auth/crypto.js';
import { SessionStore } from '../src/auth/sessions.js';
import { upsertUser } from '../src/auth/users.js';
import { columnsOf, DERIVED, EXTRA, NOT_MOVED, TABLES } from '../src/domain/transfer.js';
import { makePng, testConfig, testSql } from './helpers.js';

const sql = testSql();
const cfg = testConfig();
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp({ cfg, sql });
});
afterAll(async () => {
  await app.close();
  await sql.end();
});

async function newUser(name: string) {
  const userId = await upsertUser(sql, { issuer: 'test', subject: randomUUID(), email: `${name}@example.ch`, displayName: name });
  const token = await new SessionStore(sql, new Sealer(cfg.SESSION_SECRET), 1).create(userId, null);
  return { userId, cookie: `hb_session=${token}` };
}
type User = Awaited<ReturnType<typeof newUser>>;
type Method = 'GET' | 'POST' | 'PATCH';

const call = (u: User, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload } : {}) });

async function ok<T>(res: Awaited<ReturnType<typeof call>>, status = 200): Promise<T> {
  if (res.statusCode !== status) throw new Error(`expected ${status}, got ${res.statusCode}: ${res.body}`);
  return res.json() as T;
}

const files = () => readdirSync(cfg.PLAN_STORAGE_PATH);
const png = makePng(80, 60);

/** A house that uses every table, with a change of its own, one of someone else and a rollback. */
async function fullHouse(owner: User, other: User) {
  let h = await ok<HouseDetail>(await call(owner, 'POST', '/houses', { name: 'Umzugshaus', insulationGrade: 'renovated' }), 201);
  const url = `/houses/${h.id}`;
  h = await ok(await call(owner, 'POST', `${url}/generators`, { type: 'gas', manufacturer: 'Testkessel' }), 201);
  h = await ok(await call(owner, 'POST', `${url}/circuits`, { name: 'Heizkörper', slope: 1.2, shift: 3, generatorId: h.generators[0]!.id, shiftLabel: 'Niveau' }), 201);
  const circuitId = h.circuits[0]!.id;
  for (const name of ['Wohnen', 'Bad']) h = await ok(await call(owner, 'POST', `${url}/rooms`, { name, floorLabel: 'EG', circuitId }), 201);
  // Sorted by name: Bad, Wohnen
  const [room, neighbour] = h.rooms as [HouseDetail['rooms'][number], HouseDetail['rooms'][number]];
  const floorId = h.floors[0]!.id;
  await ok(await call(owner, 'POST', `/rooms/${room.id}/emitters`, { type: 'radiator', setting: 4, scaleMax: 6 }), 201);
  await app.inject({ method: 'PUT', url: `/api/v1/floors/${floorId}/plan`, headers: { cookie: owner.cookie, 'content-type': 'image/png' }, payload: png });
  await ok(await call(owner, 'PATCH', `/floors/${floorId}`, { scalePxPerM: 10 }));
  await ok(await call(owner, 'PATCH', `/rooms/${room.id}`, { floorId, posX: 10, posY: 10, polygon: [[0, 0], [40, 0], [40, 30], [0, 30]] }));
  h = await ok(await call(owner, 'POST', `${url}/manifolds`, { name: 'Verteiler EG', circuitId, floorId, posX: 5, posY: 5 }), 201);
  await ok(
    await call(owner, 'POST', `${url}/pipe-runs`, { circuitId, fromManifoldId: h.manifolds[0]!.id, toRoomId: room.id, floorId, path: [[5, 5], [10, 10]] }),
    201,
  );
  // Surfaces and consumption directly: their routes are covered in envelope.test.ts
  const [wall] = await sql<{ id: string }[]>`
    INSERT INTO room_surfaces (room_id, kind, edge_index, adjacency, adjacent_room_id, u_value)
    VALUES (${room.id}, 'wall', 0, 'heated_room', ${neighbour.id}, 0.25) RETURNING id`;
  await sql`INSERT INTO room_surfaces (room_id, kind, parent_id, area_m2) VALUES (${room.id}, 'window', ${wall!.id}, 1.5)`;
  await sql`INSERT INTO house_consumption (house_id, year, amount) VALUES (${h.id}, 2025, 1800.5)`;

  const p = await ok<{ id: string }>(await call(owner, 'POST', `${url}/processes`, { name: 'Winter 2026' }), 201);
  await ok(await call(owner, 'POST', `/processes/${p.id}/readings`, { id: randomUUID(), tempC: 1.5 }), 201);
  await ok(await call(owner, 'POST', `/processes/${p.id}/thermostats-opened`));
  await ok(await call(owner, 'POST', `/processes/${p.id}/observations`, { id: randomUUID(), roomId: room.id, feedback: 'too_warm', valvesOpen: true }), 201);
  const change = randomUUID();
  await ok(await call(owner, 'POST', `/processes/${p.id}/changes`, { id: change, targetType: 'circuit', targetId: circuitId, parameter: 'shift', newValue: 0, reason: 'lower_shift' }), 201);
  await ok(await call(owner, 'POST', `/processes/${p.id}/changes/${change}/rollback`, { id: randomUUID() }), 201);
  await sql`UPDATE change_logs SET created_by = ${other.userId} WHERE id = ${change}`;
  return h.id;
}

/** The expert's export describes everything by name: equal documents mean equal houses. */
async function described(u: User, houseId: string) {
  const x = await ok<HouseExport>(await call(u, 'GET', `/houses/${houseId}/export`));
  const drop = new Set(['id', 'circuitId', 'exportedAt', 'by']);
  return JSON.parse(JSON.stringify(x, (k, v: unknown) => (drop.has(k) ? undefined : v))) as unknown;
}

interface File {
  version: number;
  houses: { house: Record<string, unknown>; tables: Record<string, Record<string, unknown>[]> }[];
}

describe('moving houses (D-47)', () => {
  it('covers every table and column of the database', async () => {
    const cols = await sql<{ tableName: string; columnName: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> 'schema_migrations'`;
    const db = new Map<string, string[]>();
    for (const c of cols) db.set(c.tableName, [...(db.get(c.tableName) ?? []), c.columnName]);
    for (const t of NOT_MOVED) expect(db.delete(t), t).toBe(true);
    expect([...db.keys()].sort()).toEqual(['houses', ...TABLES].sort());
    for (const t of ['houses', ...TABLES] as const) {
      const moved = [...columnsOf(t).filter((c) => !EXTRA.includes(c)), ...(DERIVED[t] ?? [])];
      expect(moved.sort(), t).toEqual(db.get(t)!.sort());
    }
  });

  it('brings a house with plans and history to another person, as a new house', async () => {
    const [owner, other, target] = [await newUser('Anna'), await newUser('Beat'), await newUser('Carla')];
    const houseId = await fullHouse(owner, other);
    const file = await ok<File>(await call(owner, 'GET', `/transfer?house=${houseId}`));
    for (const t of TABLES) expect(file.houses[0]!.tables[t]!.length, t).toBeGreaterThan(0);
    const text = JSON.stringify(file);
    expect(text).not.toContain('example.ch');
    expect(text).not.toContain(owner.userId);

    const before = await described(owner, houseId);
    const { houses } = await ok<TransferResult>(await call(target, 'POST', '/transfer', file), 201);
    expect(houses).toEqual([{ id: expect.any(String) as string, name: 'Umzugshaus' }]);
    const newId = houses[0]!.id;
    expect(newId).not.toBe(houseId);
    expect(await described(target, newId)).toEqual(before);
    expect(await described(owner, houseId)).toEqual(before);

    const moved = await ok<HouseDetail>(await call(target, 'GET', `/houses/${newId}`));
    expect(moved.role).toBe('owner');
    expect(moved.rooms.find((r) => r.name === 'Bad')!.polygon).toHaveLength(4);
    const plan = await call(target, 'GET', `/floors/${moved.floors[0]!.id}/plan`);
    expect(plan.rawPayload.equals(png)).toBe(true);

    // The exporter's entries become the importer's, someone else's keep their name.
    const state = await ok<ProcessState>(await call(target, 'GET', `/processes/${moved.processes[0]!.id}`));
    expect(state.changes.map((c) => c.createdByName).sort()).toEqual(['Beat', 'Carla']);
    const rollback = state.changes.find((c) => c.rollbackOf)!;
    expect(state.changes.some((c) => c.id === rollback.rollbackOf)).toBe(true);

    // Neither person sees the other's house, and a second move keeps the name too.
    expect((await call(owner, 'GET', `/houses/${newId}`)).statusCode).toBe(404);
    const again = await ok<File>(await call(target, 'GET', `/transfer?house=${newId}`));
    expect(again.houses[0]!.tables.change_logs!.map((c) => c.author_name).sort()).toEqual(['Beat', null]);
  });

  it('takes a file above the usual 1 MB body limit', async () => {
    const u = await newUser('Ida');
    const h = await ok<HouseDetail>(await call(u, 'POST', '/houses', { name: 'Gross' }), 201);
    const file = await ok<File>(await call(u, 'GET', `/transfer?house=${h.id}`));
    // Bytes after the image data are part of the file but not of the picture
    const plan = Buffer.concat([png, Buffer.alloc(14 * 1024 * 1024, 7)]).toString('base64');
    const floor = { level: 0, elevation_m: null, height_m: null, scale_px_per_m: null, plan_pdf_page: null, plan_uploaded_at: null, plan };
    file.houses[0]!.tables.floors = [0, 1, 2].map((i) => ({ ...floor, id: randomUUID(), label: `G${i}` }));
    const { houses } = await ok<TransferResult>(await call(u, 'POST', '/transfer', file), 201);
    const back = await ok<File>(await call(u, 'GET', `/transfer?house=${houses[0]!.id}`));
    expect(back.houses[0]!.tables.floors!.every((f) => f.plan === plan)).toBe(true);
  });

  it('exports for owners only', async () => {
    const [owner, other] = [await newUser('Dora'), await newUser('Emil')];
    const h = await ok<HouseDetail>(await call(owner, 'POST', '/houses', { name: 'Privat' }), 201);
    expect((await call(other, 'GET', `/transfer?house=${h.id}`)).statusCode).toBe(404);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${h.id}, ${other.userId}, 'editor')`;
    expect((await call(other, 'GET', `/transfer?house=${h.id}`)).statusCode).toBe(403);
    expect((await call(owner, 'GET', '/transfer')).statusCode).toBe(400);
  });

  it('refuses files that do not fit and leaves nothing behind', async () => {
    const [owner, other, target] = [await newUser('Fritz'), await newUser('Gabi'), await newUser('Hans')];
    const good = await ok<File>(await call(owner, 'GET', `/transfer?house=${await fullHouse(owner, other)}`));
    const plans = files().length;
    const broken = async (change: (f: File) => void) => {
      const f = structuredClone(good);
      change(f);
      const res = await call(target, 'POST', '/transfer', f);
      return `${res.statusCode} ${(res.json() as { error: string }).error}`;
    };
    const t = (f: File) => f.houses[0]!.tables;
    expect(await broken((f) => Object.assign(f, { format: 'heizungsabgleich-export' }))).toBe('400 not_a_transfer');
    expect(await broken((f) => (f.version = 99))).toBe('400 transfer_newer');
    expect(await broken((f) => (t(f).rooms![0]!.surprise = 1))).toBe('400 invalid_transfer');
    // A row of another house, or one that does not exist
    expect(await broken((f) => (t(f).observations![0]!.room_id = randomUUID()))).toBe('400 invalid_transfer');
    // Refused by the database, after the plan was written
    expect(await broken((f) => (t(f).observations![0]!.feedback = 'lukewarm'))).toBe('400 invalid_transfer');
    expect(await broken((f) => (t(f).heat_emitters![0]!.setting = 9))).toBe('400 invalid_transfer');
    expect(await broken((f) => (t(f).floors![0]!.plan = Buffer.from('<svg/>').toString('base64')))).toBe('400 invalid_transfer');
    expect(files()).toHaveLength(plans);
    expect(await ok<unknown[]>(await call(target, 'GET', '/houses'))).toEqual([]);
  });
});
