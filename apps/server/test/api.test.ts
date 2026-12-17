import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { HouseDetail, ProcessState } from '@hb/shared';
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

function call(u: User, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  return app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload } : {}) });
}

async function ok<T>(res: Awaited<ReturnType<typeof call>>, status = 200): Promise<T> {
  if (res.statusCode !== status) throw new Error(`expected ${status}, got ${res.statusCode}: ${res.body}`);
  return res.json() as T;
}

/** A radiator house: one circuit, three rooms, all valves 6 of 6. */
async function setupHouse(owner: User) {
  let house = await ok<HouseDetail>(await call(owner, 'POST', '/houses', { name: 'Haus Muster', insulationGrade: 'partly_renovated' }), 201);
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/generators`, { type: 'gas', manufacturer: 'Viessmann' }), 201);
  house = await ok(
    await call(owner, 'POST', `/houses/${house.id}/circuits`, {
      name: 'Heizkörper',
      supplyLevel: 'high',
      slope: 1.4,
      shift: 0,
      shiftStep: 3,
      slopeLabel: 'Neigung',
      shiftLabel: 'Niveau',
    }),
    201,
  );
  const circuitId = house.circuits[0]!.id;
  for (const [name, floorLabel] of [
    ['Wohnen', 'EG'],
    ['Küche', 'EG'],
    ['Bad', 'OG'],
  ]) {
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/rooms`, { name, floorLabel, circuitId, targetTempC: name === 'Bad' ? 24 : 21 }), 201);
  }
  for (const room of house.rooms) {
    house = await ok(await call(owner, 'POST', `/rooms/${room.id}/emitters`, { type: 'radiator', setting: 6, scaleMax: 6 }), 201);
  }
  return house;
}

async function startProcess(owner: User, house: HouseDetail, temps: { tempC: number; hoursAgo: number }[] = [{ tempC: 3, hoursAgo: 0 }]) {
  const p = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Winter 2027' }), 201);
  for (const t of temps) {
    await ok(
      await call(owner, 'POST', `/processes/${p.id}/readings`, {
        id: randomUUID(),
        tempC: t.tempC,
        recordedAt: new Date(Date.now() - t.hoursAgo * 3_600_000).toISOString(),
      }),
      201,
    );
  }
  return ok<ProcessState>(await call(owner, 'POST', `/processes/${p.id}/thermostats-opened`));
}

function shiftChange(state: ProcessState, newValue: number, extra: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    targetType: 'circuit',
    targetId: state.house.circuits[0]!.id,
    parameter: 'shift',
    newValue,
    reason: 'lower_shift',
    ...extra,
  };
}

describe('houses and topology', () => {
  it('creates a house with its owner and keeps it invisible to others', async () => {
    const owner = await newUser('owner1');
    const other = await newUser('other1');
    const house = await setupHouse(owner);

    expect(house.role).toBe('owner');
    expect(house.rooms.map((r) => [r.name, r.floorLabel, r.emitters.length])).toEqual([
      ['Bad', 'OG', 1],
      ['Küche', 'EG', 1],
      ['Wohnen', 'EG', 1],
    ]);
    const list = await ok<{ id: string; role: string }[]>(await call(owner, 'GET', '/houses'));
    expect(list).toEqual([expect.objectContaining({ id: house.id, role: 'owner', activeProcessId: null })]);

    expect((await call(other, 'GET', `/houses/${house.id}`)).statusCode).toBe(404);
    expect((await call(other, 'PATCH', `/circuits/${house.circuits[0]!.id}`, { name: 'x' })).statusCode).toBe(404);
    expect(await ok(await call(other, 'GET', '/houses'))).toEqual([]);
  });

  it('keeps unsent fields on PATCH (no defaults applied)', async () => {
    const owner = await newUser('owner2');
    const house = await setupHouse(owner);
    const c = house.circuits[0]!;
    const after = await ok<HouseDetail>(await call(owner, 'PATCH', `/circuits/${c.id}`, { name: 'Radiatoren' }));
    expect(after.circuits[0]).toMatchObject({ name: 'Radiatoren', supplyLevel: 'high', shiftStep: 3, slope: 1.4, slopeLabel: 'Neigung' });
  });

  it('validates bodies and references', async () => {
    const owner = await newUser('owner3');
    const house = await setupHouse(owner);
    const foreign = await setupHouse(await newUser('owner3b'));
    const room = house.rooms[0]!;

    const tooHigh = await call(owner, 'POST', `/rooms/${room.id}/emitters`, { type: 'radiator', setting: 7, scaleMax: 6 });
    expect(tooHigh.statusCode).toBe(400);
    expect(tooHigh.json().error).toBe('invalid_body');

    const crossHouse = await call(owner, 'POST', `/houses/${house.id}/rooms`, { name: 'X', circuitId: foreign.circuits[0]!.id });
    expect(crossHouse.statusCode).toBe(400);
    expect(crossHouse.json()).toEqual({ error: 'invalid_reference', details: { field: 'circuitId' } });

    expect((await call(owner, 'GET', '/houses/not-a-uuid')).statusCode).toBe(404);
  });
});

describe('roles', () => {
  it('lets a viewer read but not change, and an editor change only target temperatures and valves', async () => {
    const owner = await newUser('owner4');
    const viewer = await newUser('viewer4');
    const editor = await newUser('editor4');
    const house = await setupHouse(owner);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES
              (${house.id}, ${viewer.userId}, 'viewer'), (${house.id}, ${editor.userId}, 'editor')`;
    const room = house.rooms[0]!;

    expect((await call(viewer, 'GET', `/houses/${house.id}`)).statusCode).toBe(200);
    expect((await call(viewer, 'PATCH', `/rooms/${room.id}`, { targetTempC: 22 })).statusCode).toBe(403);

    expect((await call(editor, 'PATCH', `/rooms/${room.id}`, { targetTempC: 22 })).statusCode).toBe(200);
    expect((await call(editor, 'PATCH', `/rooms/${room.id}`, { name: 'Neu' })).statusCode).toBe(403);
    expect((await call(editor, 'PATCH', `/emitters/${room.emitters[0]!.id}`, { setting: 5 })).statusCode).toBe(200);
    expect((await call(editor, 'POST', `/houses/${house.id}/circuits`, { name: 'x' })).statusCode).toBe(403);
  });

  it('gives a process editor tuning rights on that process only (D-04)', async () => {
    const owner = await newUser('owner5');
    const helper = await newUser('helper5');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    await sql`INSERT INTO process_shares (process_id, user_id, role) VALUES (${state.process.id}, ${helper.userId}, 'editor')`;

    // sees the house (read) and can log feedback and changes
    expect((await call(helper, 'GET', `/houses/${house.id}`)).statusCode).toBe(200);
    const obs = await call(helper, 'POST', `/processes/${state.process.id}/observations`, {
      id: randomUUID(),
      roomId: house.rooms[0]!.id,
      feedback: 'perfect',
      valvesOpen: true,
    });
    expect(obs.statusCode).toBe(201);
    expect((await call(helper, 'POST', `/processes/${state.process.id}/changes`, shiftChange(state, -3))).statusCode).toBe(201);
    // but cannot change structure or complete
    expect((await call(helper, 'PATCH', `/rooms/${house.rooms[0]!.id}`, { name: 'x' })).statusCode).toBe(403);
    expect((await call(helper, 'POST', `/processes/${state.process.id}/complete`, { force: true })).statusCode).toBe(403);
  });
});

describe('process guardrails', () => {
  it('starts on "thermostats opened" and allows only one active process per house', async () => {
    const owner = await newUser('owner6');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    expect(state.process.status).toBe('active');
    expect(state.process.thermostatsOpenedAt).toBeTruthy();
    expect(state.house.circuits[0]!.status).toBe('tuning');

    const second = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Zweiter' }), 201);
    const res = await call(owner, 'POST', `/processes/${second.id}/thermostats-opened`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('other_process_active');
  });

  it('refuses changes before the process is active', async () => {
    const owner = await newUser('owner7');
    const house = await setupHouse(owner);
    const p = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'P' }), 201);
    const res = await call(owner, 'POST', `/processes/${p.id}/changes`, {
      id: randomUUID(), targetType: 'circuit', targetId: house.circuits[0]!.id, parameter: 'shift', newValue: -3, reason: 'lower_shift',
    });
    expect(res.json().error).toBe('process_not_active');
  });

  it.each([
    [15, false, 409],
    [8, false, 409],
    [8, true, 201],
    [3, false, 201],
    [-10, false, 201],
  ])('weather gate at %s °C (override %s) → %s (AC 6)', async (tempC, gateOverride, status) => {
    const owner = await newUser(`gate${tempC}${gateOverride}`);
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house, [{ tempC, hoursAgo: 0 }]);
    const res = await call(owner, 'POST', `/processes/${state.process.id}/changes`, shiftChange(state, -3, { gateOverride }));
    expect(res.statusCode).toBe(status);
    if (status === 409) expect(res.json().error).toBe('weather_gate');
    else expect(res.json().changes[0]).toMatchObject({ gateOverride: tempC === 8, outdoorTempC: tempC });
  });

  it('keeps curve and valve values in the change log while a process is active', async () => {
    const owner = await newUser('owner8');
    const house = await setupHouse(owner);
    await startProcess(owner, house);
    expect((await call(owner, 'PATCH', `/circuits/${house.circuits[0]!.id}`, { shift: 5 })).json().error).toBe('use_change_log');
    expect((await call(owner, 'PATCH', `/emitters/${house.rooms[0]!.emitters[0]!.id}`, { setting: 3 })).json().error).toBe('use_change_log');
    // names and other structure stay editable
    expect((await call(owner, 'PATCH', `/circuits/${house.circuits[0]!.id}`, { name: 'HK' })).statusCode).toBe(200);
  });
});

describe('change log and rollback (FR-02, AC 5)', () => {
  it('records old value, new value, time and outdoor temperature, and rolls back to the old value', async () => {
    const owner = await newUser('owner9');
    const house = await setupHouse(owner);
    let state = await startProcess(owner, house);
    const change = shiftChange(state, -3);
    state = await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes`, change), 201);
    expect(state.house.circuits[0]!.shift).toBe(-3);
    expect(state.changes[0]).toMatchObject({
      id: change.id, parameter: 'shift', oldValue: 0, newValue: -3, outdoorTempC: 3, reason: 'lower_shift', createdByName: 'owner9',
    });

    state = await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes/${change.id}/rollback`, { id: randomUUID() }), 201);
    expect(state.house.circuits[0]!.shift).toBe(0);
    expect(state.changes[1]).toMatchObject({ reason: 'rollback', rollbackOf: change.id, oldValue: -3, newValue: 0 });
    expect(state.changes[0]!.rolledBack).toBe(true);

    const again = await call(owner, 'POST', `/processes/${state.process.id}/changes/${change.id}/rollback`, { id: randomUUID() });
    expect(again.json().error).toBe('already_rolled_back');
  });

  it('refuses a rollback when the value was changed again since', async () => {
    const owner = await newUser('owner10');
    const house = await setupHouse(owner);
    let state = await startProcess(owner, house);
    const first = shiftChange(state, -3);
    await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes`, first), 201);
    state = await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes`, shiftChange(state, -6)), 201);
    const res = await call(owner, 'POST', `/processes/${state.process.id}/changes/${first.id}/rollback`, { id: randomUUID() });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'changed_since', details: { currentValue: -6 } });
  });

  it('detects conflicting offline edits by version and accepts replays idempotently', async () => {
    const owner = await newUser('owner11');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const version = state.house.circuits[0]!.version;
    const change = shiftChange(state, -3, { expectedVersion: version });
    await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes`, change), 201);

    // same change sent again by the outbox: no second entry
    const replay = await ok<ProcessState>(await call(owner, 'POST', `/processes/${state.process.id}/changes`, change));
    expect(replay.changes).toHaveLength(1);

    // a different change based on the old version
    const stale = await call(owner, 'POST', `/processes/${state.process.id}/changes`, shiftChange(state, -2, { expectedVersion: version }));
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ error: 'conflict', details: { currentValue: -3, currentVersion: version + 1 } });
  });

  it('refuses a valve setting above the scale and a parameter that does not fit the target', async () => {
    const owner = await newUser('owner12');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const emitterId = house.rooms[0]!.emitters[0]!.id;
    const base = { id: randomUUID(), targetType: 'emitter', targetId: emitterId, reason: 'throttle' };
    expect((await call(owner, 'POST', `/processes/${state.process.id}/changes`, { ...base, parameter: 'valve_setting', newValue: 7 })).json().error).toBe(
      'setting_above_scale',
    );
    expect((await call(owner, 'POST', `/processes/${state.process.id}/changes`, { ...base, parameter: 'slope', newValue: 1 })).json().error).toBe(
      'parameter_not_for_target',
    );
  });

  it('marks a change as stable', async () => {
    const owner = await newUser('owner13');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const change = shiftChange(state, -3);
    await ok(await call(owner, 'POST', `/processes/${state.process.id}/changes`, change), 201);
    const after = await ok<ProcessState>(await call(owner, 'POST', `/processes/${state.process.id}/changes/${change.id}/stable`));
    expect(after.changes[0]).toMatchObject({ stable: true, stableAt: expect.any(String) });
  });
});

describe('recommendations through the API', () => {
  /** Moves the process start 4 days back, adds steady readings and feedback for all rooms. */
  async function readyForFeedback(owner: User, house: HouseDetail, feedback: Record<string, string>) {
    const state = await startProcess(owner, house, [
      { tempC: 3, hoursAgo: 30 },
      { tempC: 2, hoursAgo: 1 },
    ]);
    await sql`UPDATE balancing_processes SET thermostats_opened_at = now() - interval '4 days' WHERE id = ${state.process.id}`;
    for (const room of house.rooms) {
      await ok(
        await call(owner, 'POST', `/processes/${state.process.id}/observations`, {
          id: randomUUID(), roomId: room.id, feedback: feedback[room.name] ?? 'perfect', valvesOpen: true,
        }),
        201,
      );
    }
    return ok<ProcessState>(await call(owner, 'GET', `/processes/${state.process.id}`));
  }

  it('recommends lowering the shift when all rooms are warm enough; completion needs the shift search or force', async () => {
    const owner = await newUser('owner14');
    const house = await setupHouse(owner);
    const state = await readyForFeedback(owner, house, {});
    expect(state.evaluation.gate).toMatchObject({ level: 'released', steady: true });
    expect(state.evaluation.circuits[0]).toMatchObject({ kind: 'lower_shift', curve: { parameter: 'shift', from: 0, to: -3 } });
    expect(state.evaluation.readyToComplete).toBe(false);
    expect((await call(owner, 'POST', `/processes/${state.process.id}/complete`, {})).json().error).toBe('not_ready');

    const done = await ok<ProcessState>(await call(owner, 'POST', `/processes/${state.process.id}/complete`, { force: true }));
    expect(done.process.status).toBe('completed');
    expect(done.house.circuits[0]!.status).toBe('balanced');
  });

  it('detects missing balancing and suggests throttling the too warm room (AC 7)', async () => {
    const owner = await newUser('owner15');
    const house = await setupHouse(owner);
    const state = await readyForFeedback(owner, house, { Wohnen: 'perfect', Küche: 'too_warm', Bad: 'too_cold' });
    const rec = state.evaluation.circuits[0]!;
    const kueche = house.rooms.find((r) => r.name === 'Küche')!;
    expect(rec.kind).toBe('balance');
    expect(rec.hints).toContain('no_hydraulic_balance');
    expect(rec.emitterActions).toEqual([
      expect.objectContaining({ emitterId: kueche.emitters[0]!.id, from: 6, to: 5, reason: 'throttle' }),
    ]);
    expect(state.evaluation.readyToComplete).toBe(false);
    expect((await call(owner, 'POST', `/processes/${state.process.id}/complete`, {})).json().error).toBe('not_ready');
  });

  it('flags a room as suspected undersized', async () => {
    const owner = await newUser('owner16');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const bad = house.rooms.find((r) => r.name === 'Bad')!;
    const after = await ok<ProcessState>(
      await call(owner, 'POST', `/processes/${state.process.id}/rooms/${bad.id}/undersized`, { suspect: true, note: 'Heizkörper zu klein' }),
    );
    expect(after.house.rooms.find((r) => r.id === bad.id)).toMatchObject({ undersizedSuspect: true, undersizedNote: 'Heizkörper zu klein' });
  });
});
