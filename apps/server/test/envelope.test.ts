import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { HouseDetail, HouseExport } from '@hb/shared';
import { buildApp } from '../src/app.js';
import { Sealer } from '../src/auth/crypto.js';
import { SessionStore } from '../src/auth/sessions.js';
import { upsertUser } from '../src/auth/users.js';
import { testConfig, testSql } from './helpers.js';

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

function call(u: User, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) {
  return app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload } : {}) });
}

async function ok<T = HouseDetail>(res: Awaited<ReturnType<typeof call>>, status = 200): Promise<T> {
  if (res.statusCode !== status) throw new Error(`expected ${status}, got ${res.statusCode}: ${res.body}`);
  return res.json() as T;
}

/** A house with a 4 × 5 m room "Wohnen" outlined on a calibrated EG plan, and a room "Bad". */
async function setupHouse(owner: User) {
  let house = await ok(await call(owner, 'POST', '/houses', { name: 'Hüllenhaus' }), 201);
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'EG', level: 0, heightM: 2.5 }), 201);
  const eg = house.floors[0]!;
  house = await ok(await call(owner, 'PATCH', `/floors/${eg.id}`, { scalePxPerM: 100 }));
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/rooms`, { name: 'Wohnen', floorId: eg.id, targetTempC: 20 }), 201);
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/rooms`, { name: 'Bad', floorId: eg.id, targetTempC: 22 }), 201);
  const wohnen = house.rooms.find((r) => r.name === 'Wohnen')!;
  house = await ok(await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { polygon: [[0, 0], [400, 0], [400, 500], [0, 500]] }));
  return { house, wohnen, bad: house.rooms.find((r) => r.name === 'Bad')! };
}

describe('building envelope (D-42)', () => {
  it('starts with the defaults and stores the house settings', async () => {
    const owner = await newUser('hull-settings');
    let { house } = await setupHouse(owner);
    expect(house.envelope).toEqual({
      designOutdoorC: null,
      airChangeRate: 0.5,
      thermalBridgeWM2K: 0.1,
      tempUnheatedC: 10,
      tempCellarC: 10,
      tempGroundC: 10,
      tempAtticC: null,
    });
    expect(house.consumption).toEqual({ energyCarrier: null, heatingValueKwh: null, efficiency: null, hotWaterShare: 0.15, fullLoadHours: 2000, years: [] });
    expect(house.surfaces).toEqual([]);

    house = await ok(
      await call(owner, 'PATCH', `/houses/${house.id}/envelope`, {
        designOutdoorC: -8,
        thermalBridgeWM2K: 0.05,
        tempAtticC: 2,
        energyCarrier: 'oil',
        efficiency: 0.85,
        fullLoadHours: 1900,
      }),
    );
    expect(house.envelope).toMatchObject({ designOutdoorC: -8, thermalBridgeWM2K: 0.05, tempAtticC: 2, airChangeRate: 0.5 });
    expect(house.consumption).toMatchObject({ energyCarrier: 'oil', efficiency: 0.85, fullLoadHours: 1900 });
    house = await ok(await call(owner, 'PATCH', `/houses/${house.id}/envelope`, { designOutdoorC: null }));
    expect(house.envelope.designOutdoorC).toBeNull();
    expect((await call(owner, 'PATCH', `/houses/${house.id}/envelope`, { hotWaterShare: 1 })).statusCode).toBe(400);
    expect((await call(owner, 'PATCH', `/houses/${house.id}/envelope`, { energyCarrier: 'coal' })).statusCode).toBe(400);

    // Consumption years: one per year, replaced when entered again
    house = await ok(await call(owner, 'PUT', `/houses/${house.id}/consumption/2023`, { amount: 2100 }));
    house = await ok(await call(owner, 'PUT', `/houses/${house.id}/consumption/2024`, { amount: 1900 }));
    house = await ok(await call(owner, 'PUT', `/houses/${house.id}/consumption/2023`, { amount: 2000 }));
    expect(house.consumption.years).toEqual([{ year: 2023, amount: 2000 }, { year: 2024, amount: 1900 }]);
    house = await ok(await call(owner, 'DELETE', `/houses/${house.id}/consumption/2023`));
    expect(house.consumption.years).toEqual([{ year: 2024, amount: 1900 }]);
    expect((await call(owner, 'PUT', `/houses/${house.id}/consumption/1800`, { amount: 1 })).statusCode).toBe(400);
  });

  it('creates walls from the outline, checks surface shapes and marks walls of vanished edges', async () => {
    const owner = await newUser('hull-surfaces');
    let { house, wohnen, bad } = await setupHouse(owner);

    house = await ok(await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces/from-outline`));
    const own = () => house.surfaces.filter((s) => s.roomId === wohnen.id);
    expect(own().map((s) => [s.kind, s.edgeIndex])).toEqual([
      ['wall', 0], ['wall', 1], ['wall', 2], ['wall', 3], ['floor', null], ['ceiling', null],
    ]);
    // Again: nothing new
    house = await ok(await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces/from-outline`));
    expect(own()).toHaveLength(6);
    expect((await call(owner, 'POST', `/rooms/${bad.id}/surfaces/from-outline`)).statusCode).toBe(400);

    const wall = own()[0]!;
    house = await ok(await call(owner, 'PATCH', `/surfaces/${wall.id}`, { adjacency: 'outside', construction: 'wall_brick_30' }));
    house = await ok(
      await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces`, { kind: 'window', parentId: wall.id, areaM2: 2, construction: 'window_double' }),
      201,
    );
    expect(own().find((s) => s.kind === 'window')).toMatchObject({ parentId: wall.id, adjacency: null, areaM2: 2 });

    // Shapes the table would refuse are 400s with the field
    const bad400 = async (body: object, field: string) => {
      const res = await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces`, body);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ details: { field } });
    };
    await bad400({ kind: 'window', areaM2: 1 }, 'parentId');
    await bad400({ kind: 'wall', areaM2: 1 }, 'adjacency');
    await bad400({ kind: 'door', parentId: wall.id }, 'areaM2');
    await bad400({ kind: 'floor', edgeIndex: 1, adjacency: 'cellar' }, 'edgeIndex');
    await bad400({ kind: 'window', parentId: own().find((s) => s.kind === 'floor')!.id, areaM2: 1 }, 'parentId');
    const gold = await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces`, { kind: 'wall', adjacency: 'outside', construction: 'gold' });
    expect(gold.json()).toMatchObject({ error: 'invalid_body', details: { issues: [{ path: 'construction' }] } });
    expect((await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces`, { kind: 'wall', edgeIndex: 0, adjacency: 'outside' })).statusCode).toBe(409);

    // Heated neighbour must be in the house
    const other = await setupHouse(owner);
    expect(
      (await call(owner, 'PATCH', `/surfaces/${own()[1]!.id}`, { adjacentRoomId: other.bad.id })).statusCode,
    ).toBe(400);
    house = await ok(await call(owner, 'PATCH', `/surfaces/${own()[1]!.id}`, { adjacentRoomId: bad.id }));
    expect(own()[1]!.adjacentRoomId).toBe(bad.id);

    // A triangle outline drops edge 3: that wall stays, marked; the others not
    house = await ok(await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { polygon: [[0, 0], [400, 0], [400, 500]] }));
    expect(own().filter((s) => s.needsReview).map((s) => s.edgeIndex)).toEqual([3]);
    // Editing it is reviewing it
    house = await ok(await call(owner, 'PATCH', `/surfaces/${own().find((s) => s.edgeIndex === 3)!.id}`, { edgeIndex: null, areaM2: 6 }));
    expect(own().some((s) => s.needsReview)).toBe(false);

    // Deleting a wall deletes its windows
    house = await ok(await call(owner, 'DELETE', `/surfaces/${wall.id}`));
    expect(own().some((s) => s.kind === 'window')).toBe(false);
    // Deleting the room deletes its surfaces
    house = await ok(await call(owner, 'DELETE', `/rooms/${wohnen.id}`));
    expect(house.surfaces).toEqual([]);
  });

  it('is owner-only and part of the export', async () => {
    const owner = await newUser('hull-owner');
    const editor = await newUser('hull-editor');
    let { house, wohnen } = await setupHouse(owner);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${house.id}, ${editor.userId}, 'editor')`;
    expect((await call(editor, 'POST', `/rooms/${wohnen.id}/surfaces/from-outline`)).statusCode).toBe(403);
    expect((await call(editor, 'PATCH', `/houses/${house.id}/envelope`, { designOutdoorC: -8 })).statusCode).toBe(403);
    expect((await call(editor, 'PUT', `/houses/${house.id}/consumption/2024`, { amount: 1 })).statusCode).toBe(403);
    expect((await call(editor, 'PATCH', `/rooms/${wohnen.id}`, { airChangeRate: 1 })).statusCode).toBe(403);

    house = await ok(await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { airChangeRate: 0.7 }));
    expect(house.rooms.find((r) => r.id === wohnen.id)!.airChangeRate).toBe(0.7);
    house = await ok(await call(owner, 'POST', `/rooms/${wohnen.id}/surfaces`, { kind: 'wall', adjacency: 'outside', areaM2: 10, uValue: 0.5 }), 201);
    expect((await call(editor, 'PATCH', `/surfaces/${house.surfaces[0]!.id}`, { uValue: 1 })).statusCode).toBe(403);
    expect((await call(editor, 'DELETE', `/surfaces/${house.surfaces[0]!.id}`)).statusCode).toBe(403);
    house = await ok(await call(owner, 'PATCH', `/houses/${house.id}/envelope`, { designOutdoorC: -10, thermalBridgeWM2K: 0, energyCarrier: 'gas' }));
    house = await ok(await call(owner, 'PUT', `/houses/${house.id}/consumption/2024`, { amount: 1000 }));

    const exp = await ok<HouseExport>(await call(editor, 'GET', `/houses/${house.id}/export`));
    const room = exp.rooms.find((r) => r.name === 'Wohnen')!;
    // 10 m² × 0.5 = 5 W/K; ventilation 0.34 × 0.7 × 50 m³ = 11.9 W/K; × 30 K
    expect(room.envelope).toMatchObject({ floorAreaM2: 20, airChangeRate: 0.7, hWK: 16.9, loadW: 507, incomplete: false });
    expect(room.envelope!.surfaces).toEqual([
      { kind: 'wall', inWall: null, adjacency: 'outside', adjacentRoom: null, areaM2: 10, netAreaM2: 10, construction: null, uValue: 0.5 },
    ]);
    expect(exp.rooms.find((r) => r.name === 'Bad')!.envelope).toBeNull();
    expect(exp.heatLoad).toMatchObject({ hWK: 16.9, loadW: 507 });
    // 1000 m³ × 10 kWh × 0.9 × 0.85 / 2000 h
    expect(exp.heatLoad.consumption).toMatchObject({ energyCarrier: 'gas', loadW: 3825, years: [{ year: 2024, amount: 1000 }] });
  });
});
