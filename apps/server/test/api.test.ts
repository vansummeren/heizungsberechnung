import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CreatedInvite, DueItem, HouseDetail, HouseExport, InvitePreview, ProcessState, Sharing } from '@hb/shared';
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
    // Rooms by storey (D-37: EG 0 before OG 1), then by name
    expect(house.rooms.map((r) => [r.name, r.floorLabel, r.emitters.length])).toEqual([
      ['Küche', 'EG', 1],
      ['Wohnen', 'EG', 1],
      ['Bad', 'OG', 1],
    ]);
    expect(house.floors.map((f) => [f.label, f.level])).toEqual([
      ['EG', 0],
      ['OG', 1],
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

  it('accepts an empty chunked POST without Content-Type, as some proxies forward it', async () => {
    const owner = await newUser('owner6b');
    const house = await setupHouse(owner);
    const p = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Proxy' }), 201);
    const headers = { cookie: owner.cookie, 'transfer-encoding': 'chunked' };
    const url = `/api/v1/processes/${p.id}/thermostats-opened`;
    const state = await ok<ProcessState>(await app.inject({ method: 'POST', url, headers, payload: '' }));
    expect(state.process.status).toBe('active');
    const res = await app.inject({ method: 'POST', url, headers, payload: 'x' });
    expect(res.statusCode).toBe(415);
    expect(res.json().error).toBe('unsupported_media_type');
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

  it('judges a change sent later from the outbox by the weather when it was made (D-35)', async () => {
    const owner = await newUser('offline1');
    const house = await setupHouse(owner);
    // The reading was current when the change was made 14 h ago, but is stale now.
    const state = await startProcess(owner, house, [{ tempC: 2, hoursAgo: 15 }]);
    const madeAt = new Date(Date.now() - 14 * 3_600_000).toISOString();
    const pid = state.process.id;
    expect((await call(owner, 'POST', `/processes/${pid}/changes`, shiftChange(state, -3))).json().error).toBe('weather_gate');
    const sent = await ok<ProcessState>(await call(owner, 'POST', `/processes/${pid}/changes`, shiftChange(state, -3, { createdAt: madeAt })), 201);
    expect(sent.changes[0]).toMatchObject({ createdAt: madeAt, outdoorTempC: 2 });
    // A time in the future counts as now (stale reading: refused).
    const future = shiftChange(sent, -6, { createdAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await call(owner, 'POST', `/processes/${pid}/changes`, future)).json().error).toBe('weather_gate');
    // A reading recorded after the change does not count for it.
    await ok(await call(owner, 'POST', `/processes/${pid}/readings`, { id: randomUUID(), tempC: 1 }), 201);
    const before = shiftChange(sent, -6, { createdAt: new Date(Date.now() - 20 * 3_600_000).toISOString() });
    expect((await call(owner, 'POST', `/processes/${pid}/changes`, before)).json().error).toBe('weather_gate');
    const rolled = await ok<ProcessState>(
      await call(owner, 'POST', `/processes/${pid}/changes/${sent.changes[0]!.id}/rollback`, { id: randomUUID(), createdAt: madeAt }),
      201,
    );
    expect(rolled.changes.find((c) => c.reason === 'rollback')?.createdAt).toBe(madeAt);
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

describe('editing the topology (D-32)', () => {
  it('keeps entries with history: no delete of logged circuits, rooms or emitters, no circuit move mid-process', async () => {
    const owner = await newUser('owner20');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const pid = state.process.id;
    const [wohnen, kueche] = house.rooms;
    await ok(await call(owner, 'POST', `/processes/${pid}/observations`, { id: randomUUID(), roomId: wohnen!.id, feedback: 'perfect', valvesOpen: true }), 201);
    await ok(await call(owner, 'POST', `/processes/${pid}/changes`, shiftChange(state, -3)), 201);
    await ok(
      await call(owner, 'POST', `/processes/${pid}/changes`, {
        id: randomUUID(), targetType: 'emitter', targetId: kueche!.emitters[0]!.id, parameter: 'valve_setting', newValue: 5, reason: 'throttle',
      }),
      201,
    );

    const refused = async (url: string) => (await call(owner, 'DELETE', url)).json().error;
    expect(await refused(`/rooms/${wohnen!.id}`)).toBe('has_history'); // feedback
    expect(await refused(`/rooms/${kueche!.id}`)).toBe('has_history'); // its emitter was changed
    expect(await refused(`/emitters/${kueche!.emitters[0]!.id}`)).toBe('has_history');
    expect(await refused(`/circuits/${house.circuits[0]!.id}`)).toBe('has_history');

    // Renaming is fine mid-process; moving a room to another circuit is not.
    let h = await ok<HouseDetail>(await call(owner, 'PATCH', `/rooms/${wohnen!.id}`, { name: 'Wohnzimmer', targetTempC: 21.5 }));
    expect(h.rooms.find((r) => r.id === wohnen!.id)).toMatchObject({ name: 'Wohnzimmer', targetTempC: 21.5 });
    h = await ok(await call(owner, 'POST', `/houses/${house.id}/circuits`, { name: 'Boden', supplyLevel: 'low' }), 201);
    const boden = h.circuits.find((c) => c.name === 'Boden')!;
    expect((await call(owner, 'PATCH', `/rooms/${wohnen!.id}`, { circuitId: boden.id })).json().error).toBe('use_change_log');
    // Same circuit again is not a move.
    expect((await call(owner, 'PATCH', `/rooms/${wohnen!.id}`, { circuitId: house.circuits[0]!.id })).statusCode).toBe(200);

    // A room added during the process and never observed can still go.
    h = await ok(await call(owner, 'POST', `/houses/${house.id}/rooms`, { name: 'Gäste', circuitId: house.circuits[0]!.id }), 201);
    const gaeste = h.rooms.find((r) => r.name === 'Gäste')!;
    expect((await call(owner, 'DELETE', `/rooms/${gaeste.id}`)).statusCode).toBe(200);
    expect((await call(owner, 'DELETE', `/circuits/${boden.id}`)).statusCode).toBe(200);

    // Circuit and house details are editable.
    h = await ok(await call(owner, 'PATCH', `/circuits/${house.circuits[0]!.id}`, { name: 'Radiatoren', shiftStep: 2, minSupplyTempC: 35 }));
    expect(h.circuits[0]).toMatchObject({ name: 'Radiatoren', shiftStep: 2, minSupplyTempC: 35 });
    h = await ok(await call(owner, 'PATCH', `/houses/${house.id}`, { name: 'Haus Beispiel', insulationGrade: 'renovated' }));
    expect(h).toMatchObject({ name: 'Haus Beispiel', insulationGrade: 'renovated' });
  });
});

describe('sharing (D-33)', () => {
  async function invite(owner: User, houseId: string, body: object) {
    const created = await ok<CreatedInvite>(await call(owner, 'POST', `/houses/${houseId}/invites`, body), 201);
    return { ...created, token: created.url.split('/einladung/')[1]! };
  }

  it('invites to a house with a one-time link that grants the role', async () => {
    const owner = await newUser('owner21');
    const anna = await newUser('anna21');
    const ben = await newUser('ben21');
    const house = await setupHouse(owner);
    const inv = await invite(owner, house.id, { role: 'editor' });
    expect(inv.url).toMatch(/^http:\/\/app\.test\/einladung\/[\w-]{43}$/);
    expect(inv.invite).toMatchObject({ role: 'editor', uses: 0, maxUses: 1, processId: null });

    const preview = await ok<InvitePreview>(await call(anna, 'GET', `/invites/${inv.token}`));
    expect(preview).toMatchObject({ houseName: 'Haus Muster', role: 'editor', status: 'valid', alreadyMember: false, invitedByName: 'owner21' });
    expect(await ok(await call(anna, 'POST', `/invites/${inv.token}/accept`))).toEqual({ houseId: house.id, processId: null });
    expect((await ok<HouseDetail>(await call(anna, 'GET', `/houses/${house.id}`))).role).toBe('editor');

    // used up: nobody else gets in; the token itself is not stored
    expect((await ok<InvitePreview>(await call(ben, 'GET', `/invites/${inv.token}`))).status).toBe('used_up');
    expect((await call(ben, 'POST', `/invites/${inv.token}/accept`)).json().error).toBe('invite_used_up');
    const [row] = await sql`SELECT token_hash FROM invites WHERE id = ${inv.invite.id}`;
    expect(row!.tokenHash).not.toBe(inv.token);
    expect((await call(ben, 'GET', '/invites/not-a-token')).statusCode).toBe(404);
  });

  it('shares one process; expiry and an existing stronger role are respected', async () => {
    const owner = await newUser('owner22');
    const helper = await newUser('helper22');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const inv = await invite(owner, house.id, { role: 'viewer', processId: state.process.id, maxUses: 2 });
    expect(inv.invite.processName).toBe('Winter 2027');
    await ok(await call(helper, 'POST', `/invites/${inv.token}/accept`));
    expect((await ok<{ role: string }[]>(await call(helper, 'GET', '/houses'))).map((h) => h.role)).toEqual(['viewer']);
    const obs = { id: randomUUID(), roomId: house.rooms[0]!.id, feedback: 'perfect', valvesOpen: true };
    expect((await call(helper, 'POST', `/processes/${state.process.id}/observations`, obs)).statusCode).toBe(403);

    // The owner already has more than the invite grants: accepting changes nothing and uses nothing.
    expect((await ok<InvitePreview>(await call(owner, 'GET', `/invites/${inv.token}`))).alreadyMember).toBe(true);
    await ok(await call(owner, 'POST', `/invites/${inv.token}/accept`));
    expect((await ok<HouseDetail>(await call(owner, 'GET', `/houses/${house.id}`))).role).toBe('owner');
    const [row] = await sql<{ uses: number }[]>`SELECT uses FROM invites WHERE id = ${inv.invite.id}`;
    expect(row!.uses).toBe(1);

    await sql`UPDATE invites SET expires_at = now() - interval '1 minute' WHERE id = ${inv.invite.id}`;
    const late = await newUser('late22');
    expect((await call(late, 'POST', `/invites/${inv.token}/accept`)).json().error).toBe('invite_expired');

    // invites must point at a process of this house
    const other = await setupHouse(owner);
    expect((await call(owner, 'POST', `/houses/${other.id}/invites`, { role: 'viewer', processId: state.process.id })).json().error).toBe(
      'invalid_reference',
    );
  });

  it('lets owners manage members, everyone else see them, and never removes the last owner', async () => {
    const owner = await newUser('owner23');
    const editor = await newUser('editor23');
    const viewer = await newUser('viewer23');
    const helper = await newUser('helper23');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES
              (${house.id}, ${editor.userId}, 'editor'), (${house.id}, ${viewer.userId}, 'viewer')`;
    await sql`INSERT INTO process_shares (process_id, user_id, role) VALUES (${state.process.id}, ${helper.userId}, 'editor')`;
    await invite(owner, house.id, { role: 'viewer' });

    const seen = await ok<Sharing>(await call(editor, 'GET', `/houses/${house.id}/sharing`));
    expect(seen.members.map((m) => [m.displayName, m.role, m.processName])).toEqual([
      ['owner23', 'owner', null],
      ['editor23', 'editor', null],
      ['viewer23', 'viewer', null],
      ['helper23', 'editor', 'Winter 2027'],
    ]);
    expect(seen.members.find((m) => m.isMe)?.displayName).toBe('editor23');
    expect(seen.invites).toEqual([]); // owners only
    expect((await ok<Sharing>(await call(owner, 'GET', `/houses/${house.id}/sharing`))).invites).toHaveLength(1);
    // Email addresses: owners see them, everyone else only their own.
    expect(seen.members.filter((x) => !x.isMe).every((x) => x.email === null)).toBe(true);
    const asOwner = await ok<Sharing>(await call(owner, 'GET', `/houses/${house.id}/sharing`));
    expect(asOwner.members.filter((x) => !x.isMe).every((x) => x.email !== null)).toBe(true);
    expect((await ok<Sharing>(await call(viewer, 'GET', `/houses/${house.id}/sharing`))).invites).toEqual([]);
    expect((await call(editor, 'POST', `/houses/${house.id}/invites`, { role: 'viewer' })).statusCode).toBe(403);
    expect((await call(editor, 'PATCH', `/houses/${house.id}/members/${viewer.userId}`, { role: 'editor' })).statusCode).toBe(403);

    // last owner
    expect((await call(owner, 'PATCH', `/houses/${house.id}/members/${owner.userId}`, { role: 'editor' })).json().error).toBe('last_owner');
    expect((await call(owner, 'DELETE', `/houses/${house.id}/members/${owner.userId}`)).json().error).toBe('last_owner');
    await ok(await call(owner, 'PATCH', `/houses/${house.id}/members/${editor.userId}`, { role: 'owner' }));
    expect((await call(owner, 'PATCH', `/houses/${house.id}/members/${owner.userId}`, { role: 'editor' })).statusCode).toBe(200);

    // leaving and removing
    expect((await call(viewer, 'DELETE', `/houses/${house.id}/members/${viewer.userId}`)).statusCode).toBe(204);
    expect((await call(viewer, 'GET', `/houses/${house.id}`)).statusCode).toBe(404);
    await ok(await call(editor, 'PATCH', `/processes/${state.process.id}/shares/${helper.userId}`, { role: 'viewer' }));
    expect((await call(editor, 'DELETE', `/processes/${state.process.id}/shares/${helper.userId}`)).statusCode).toBe(204);
    expect((await call(helper, 'GET', `/processes/${state.process.id}`)).statusCode).toBe(404);
  });
});

describe('due list (D-34)', () => {
  it('shows the next step of each open process to those who can act', async () => {
    const owner = await newUser('owner24');
    const viewer = await newUser('viewer24');
    const house = await setupHouse(owner);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${house.id}, ${viewer.userId}, 'viewer')`;
    const p = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Winter 2027' }), 201);

    let due = await ok<DueItem[]>(await call(owner, 'GET', '/due'));
    expect(due).toEqual([expect.objectContaining({ processId: p.id, houseName: 'Haus Muster', kind: 'open_thermostats' })]);
    expect(await ok(await call(viewer, 'GET', '/due'))).toEqual([]);

    // Thermostats opened, settling period running: due when it ends.
    await ok(await call(owner, 'POST', `/processes/${p.id}/readings`, { id: randomUUID(), tempC: 3 }), 201);
    const state = await ok<ProcessState>(await call(owner, 'POST', `/processes/${p.id}/thermostats-opened`));
    due = await ok(await call(owner, 'GET', '/due'));
    const opened = new Date(state.process.thermostatsOpenedAt!).getTime();
    expect(due).toEqual([expect.objectContaining({ kind: 'wait', at: new Date(opened + 3 * 86_400_000).toISOString() })]);

    // Settled: feedback is due for all three rooms.
    await sql`UPDATE balancing_processes SET thermostats_opened_at = now() - interval '4 days' WHERE id = ${p.id}`;
    due = await ok(await call(owner, 'GET', '/due'));
    expect(due).toEqual([expect.objectContaining({ kind: 'give_feedback', rooms: 3 })]);

    // Without a current outdoor reading, the reading comes first.
    await sql`UPDATE outdoor_readings SET recorded_at = now() - interval '2 days' WHERE process_id = ${p.id}`;
    due = await ok(await call(owner, 'GET', '/due'));
    expect(due).toEqual([expect.objectContaining({ kind: 'record_outdoor' })]);
  });
});

describe('data export (D-36)', () => {
  it('exports the house with curves, rooms and history; process shares see only their process', async () => {
    const owner = await newUser('export1');
    const helper = await newUser('export2');
    const house = await setupHouse(owner);
    const state = await startProcess(owner, house);
    const pid = state.process.id;
    const withChange = await ok<ProcessState>(await call(owner, 'POST', `/processes/${pid}/changes`, shiftChange(state, -3)), 201);
    await ok(await call(owner, 'POST', `/processes/${pid}/observations`, { id: randomUUID(), roomId: house.rooms.find((r) => r.name === 'Wohnen')!.id, feedback: 'too_warm', valvesOpen: true }), 201);
    await sql`INSERT INTO process_shares (process_id, user_id, role) VALUES (${pid}, ${helper.userId}, 'viewer')`;

    const x = await ok<HouseExport>(await call(owner, 'GET', `/houses/${house.id}/export`));
    expect(x).toMatchObject({ format: 'heizungsabgleich-export', version: 1, house: { name: 'Haus Muster' } });
    expect(x.circuits[0]).toMatchObject({ name: 'Heizkörper', slope: 1.4, shift: -3 });
    expect(x.circuits[0]!.supplyTempC.map((p) => p.outdoorC)).toEqual([-10, -5, 0, 5, 10]);
    expect(x.circuits[0]!.supplyTempC[0]!.supplyC).toBeGreaterThan(x.circuits[0]!.supplyTempC[4]!.supplyC);
    expect(x.rooms.find((r) => r.name === 'Wohnen')).toMatchObject({ circuitName: 'Heizkörper', lastFeedback: { feedback: 'too_warm' } });
    expect(x.rooms[0]!.emitters[0]).toEqual({ name: null, type: 'radiator', valveType: 'standard', setting: 6, scaleMax: 6, flowLMin: null });
    expect(x.processes[0]!.changes[0]).toMatchObject({ target: 'Heizkörper', parameter: 'shift', oldValue: 0, newValue: -3 });
    expect(withChange.changes).toHaveLength(1);

    // A second process the helper has no share on stays out of their export.
    await ok(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Später' }), 201);
    expect((await ok<HouseExport>(await call(owner, 'GET', `/houses/${house.id}/export`))).processes).toHaveLength(2);
    expect((await ok<HouseExport>(await call(helper, 'GET', `/houses/${house.id}/export`))).processes.map((p) => p.name)).toEqual(['Winter 2027']);
    expect((await call(await newUser('export3'), 'GET', `/houses/${house.id}/export`)).statusCode).toBe(404);
  });
});
