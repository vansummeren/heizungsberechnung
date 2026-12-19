import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { runLength, type HouseDetail, type HouseExport, type RoomStatus } from '@hb/shared';
import { buildApp } from '../src/app.js';
import { Sealer } from '../src/auth/crypto.js';
import { SessionStore } from '../src/auth/sessions.js';
import { upsertUser } from '../src/auth/users.js';
import { imageInfo } from '../src/domain/image.js';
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

function call(u: User, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  return app.inject({ method, url: `/api/v1${url}`, headers: { cookie: u.cookie }, ...(payload !== undefined ? { payload } : {}) });
}

function upload(u: User, floorId: string, body: Buffer, type = 'image/png', query = '') {
  return app.inject({ method: 'PUT', url: `/api/v1/floors/${floorId}/plan${query}`, headers: { cookie: u.cookie, 'content-type': type }, payload: body });
}

async function ok<T>(res: Awaited<ReturnType<typeof call>>, status = 200): Promise<T> {
  if (res.statusCode !== status) throw new Error(`expected ${status}, got ${res.statusCode}: ${res.body}`);
  return res.json() as T;
}

async function setupHouse(owner: User) {
  let house = await ok<HouseDetail>(await call(owner, 'POST', '/houses', { name: 'Planhaus' }), 201);
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/generators`, { type: 'heat_pump' }), 201);
  house = await ok(await call(owner, 'POST', `/houses/${house.id}/circuits`, { name: 'Bodenheizung', supplyLevel: 'low', slope: 0.5, shift: 0 }), 201);
  const circuitId = house.circuits[0]!.id;
  for (const name of ['Wohnen', 'Bad']) {
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/rooms`, { name, floorLabel: 'EG', circuitId }), 201);
  }
  return house;
}

const files = () => readdirSync(cfg.PLAN_STORAGE_PATH);

describe('plan images (D-38)', () => {
  it('reads type and size from the file header', () => {
    expect(imageInfo(makePng(40, 20))).toEqual({ mimeType: 'image/png', width: 40, height: 20 });
    // JPEG: SOI, APP0 (len 16), SOF0 with height 300, width 400
    const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
    const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0x90, 0x03]);
    expect(imageInfo(Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(16)]))).toEqual({
      mimeType: 'image/jpeg',
      width: 400,
      height: 300,
    });
    // WebP VP8X: canvas 1000 × 500 stored minus one, 24 bit little endian
    const vp8x = Buffer.alloc(30);
    vp8x.write('RIFF', 0, 'ascii');
    vp8x.write('WEBP', 8, 'ascii');
    vp8x.write('VP8X', 12, 'ascii');
    vp8x.writeUIntLE(999, 24, 3);
    vp8x.writeUIntLE(499, 27, 3);
    expect(imageInfo(vp8x)).toEqual({ mimeType: 'image/webp', width: 1000, height: 500 });
    expect(imageInfo(Buffer.from('%PDF-1.7 not an image'))).toBeNull();
    expect(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });

  it('uploads, streams to members only, replaces and removes a floor plan', async () => {
    const owner = await newUser('planowner');
    const viewer = await newUser('planviewer');
    const stranger = await newUser('planstranger');
    let house = await setupHouse(owner);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${house.id}, ${viewer.userId}, 'viewer')`;

    // D-37: a new floor needs its storey number
    expect((await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'KG' })).statusCode).toBe(400);
    expect((await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'KG', level: 100 })).statusCode).toBe(400);
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'KG', level: -1, elevationM: -2.6, heightM: 2.3 }), 201);
    expect((await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'KG', level: -1 })).statusCode).toBe(409);
    // EG exists already: created through the rooms' floorLabel, its number guessed from the label
    expect(house.floors.map((f) => [f.label, f.level])).toEqual([
      ['KG', -1],
      ['EG', 0],
    ]);
    const kg = house.floors.find((f) => f.label === 'KG')!;
    expect(kg).toMatchObject({ level: -1, elevationM: -2.6, heightM: 2.3, plan: null, scalePxPerM: null });

    // Ordered by number, not by when they were added: the attic goes above
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'Dach', level: 2 }), 201);
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'OG', level: 1 }), 201);
    expect(house.floors.map((f) => f.label)).toEqual(['KG', 'EG', 'OG', 'Dach']);
    const dach = house.floors.find((f) => f.label === 'Dach')!;
    house = await ok(await call(owner, 'PATCH', `/floors/${dach.id}`, { level: -2 }));
    expect(house.floors.map((f) => f.label)).toEqual(['Dach', 'KG', 'EG', 'OG']);
    house = await ok(await call(owner, 'DELETE', `/floors/${dach.id}`));
    // Rooms follow their floor's number: a room moved to the OG goes after the EG rooms
    const first = house.rooms[0]!;
    house = await ok(await call(owner, 'PATCH', `/rooms/${first.id}`, { floorLabel: 'OG' }));
    expect(house.rooms.at(-1)!.id).toBe(first.id);

    const before = files().length;
    const png = makePng(400, 300);
    house = await ok(await upload(owner, kg.id, png, 'image/png', '?pdfPage=2'));
    let floor = house.floors.find((f) => f.id === kg.id)!;
    expect(floor.plan).toMatchObject({ mimeType: 'image/png', widthPx: 400, heightPx: 300, pdfPage: 2 });
    expect(files().length).toBe(before + 1);

    house = await ok(await call(owner, 'PATCH', `/floors/${kg.id}`, { scalePxPerM: 50 }));
    expect(house.floors.find((f) => f.id === kg.id)!.scalePxPerM).toBe(50);

    const got = await call(viewer, 'GET', `/floors/${kg.id}/plan`);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['cache-control']).toBe('private, no-cache');
    expect(got.rawPayload.equals(png)).toBe(true);
    const again = await app.inject({
      method: 'GET',
      url: `/api/v1/floors/${kg.id}/plan`,
      headers: { cookie: viewer.cookie, 'if-none-match': String(got.headers.etag) },
    });
    expect(again.statusCode).toBe(304);
    expect((await call(stranger, 'GET', `/floors/${kg.id}/plan`)).statusCode).toBe(404);
    expect((await upload(viewer, kg.id, png)).statusCode).toBe(403);
    expect((await upload(stranger, kg.id, png)).statusCode).toBe(404);

    // Only real images: the header decides, not the declared type
    expect((await upload(owner, kg.id, Buffer.from('<svg onload="alert(1)"/>'))).statusCode).toBe(415);
    expect((await upload(owner, kg.id, Buffer.from('%PDF-1.7'), 'application/pdf')).statusCode).toBe(415);
    expect((await upload(owner, kg.id, makePng(8, 8))).statusCode).toBe(400);
    expect((await upload(owner, kg.id, Buffer.alloc(16 * 1024 * 1024, 1))).statusCode).toBe(413);

    // A new image resets the scale and replaces the file
    house = await ok(await upload(owner, kg.id, makePng(200, 100)));
    floor = house.floors.find((f) => f.id === kg.id)!;
    expect(floor).toMatchObject({ scalePxPerM: null, plan: { widthPx: 200, heightPx: 100, pdfPage: null } });
    expect(files().length).toBe(before + 1);

    house = await ok(await call(owner, 'DELETE', `/floors/${kg.id}/plan`));
    expect(house.floors.find((f) => f.id === kg.id)!.plan).toBeNull();
    expect(files().length).toBe(before);
    expect((await call(owner, 'GET', `/floors/${kg.id}/plan`)).statusCode).toBe(404);
  });
});

describe('manifolds and pipe runs (FR-01b)', () => {
  it('places nodes, records pipe runs with lengths, and keeps references in the house', async () => {
    const owner = await newUser('netowner');
    let house = await setupHouse(owner);
    const other = await setupHouse(owner);
    const circuitId = house.circuits[0]!.id;
    const eg = house.floors.find((f) => f.label === 'EG')!;
    house = await ok(await call(owner, 'PATCH', `/floors/${eg.id}`, { elevationM: 0, scalePxPerM: 100 }));
    house = await ok(await call(owner, 'POST', `/houses/${house.id}/floors`, { label: 'KG', level: -1, elevationM: -2.6 }), 201);
    const kg = house.floors.find((f) => f.label === 'KG')!;
    house = await ok(await call(owner, 'PATCH', `/floors/${kg.id}`, { scalePxPerM: 50 }));

    const gen = house.generators[0]!;
    house = await ok(await call(owner, 'PATCH', `/generators/${gen.id}`, { floorId: kg.id, posX: 10, posY: 10 }));
    expect(house.generators[0]).toMatchObject({ floorId: kg.id, posX: 10, posY: 10 });
    expect((await call(owner, 'PATCH', `/generators/${gen.id}`, { floorId: other.floors[0]!.id })).statusCode).toBe(400);

    house = await ok(
      await call(owner, 'POST', `/houses/${house.id}/manifolds`, { name: 'Verteiler EG', circuitId, floorId: eg.id, posX: 300, posY: 200 }),
      201,
    );
    const m = house.manifolds[0]!;
    expect(m).toMatchObject({ name: 'Verteiler EG', circuitId, floorId: eg.id, posX: 300, posY: 200 });

    const wohnen = house.rooms.find((r) => r.name === 'Wohnen')!;
    house = await ok(
      await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { posX: 700, posY: 250, polygon: [[600, 100], [900, 100], [900, 400], [600, 400]] }),
    );
    expect(house.rooms.find((r) => r.id === wohnen.id)).toMatchObject({ floorLabel: 'EG', posX: 700, posY: 250 });
    expect(house.rooms.find((r) => r.id === wohnen.id)!.polygon).toHaveLength(4);
    expect((await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { polygon: [[0, 0], [1, 1]] })).statusCode).toBe(400);
    expect((await call(owner, 'PATCH', `/rooms/${wohnen.id}`, { floorLabel: 'OG', floorId: eg.id })).statusCode).toBe(400);

    // Generator → manifold: 500 px at 50 px/m on the cellar plan, up 2.6 m from the floors
    house = await ok(
      await call(owner, 'POST', `/houses/${house.id}/pipe-runs`, {
        circuitId,
        fromGeneratorId: gen.id,
        toManifoldId: m.id,
        diameterMm: 28,
        floorId: kg.id,
        path: [[10, 10], [510, 10]],
      }),
      201,
    );
    house = await ok(
      await call(owner, 'POST', `/houses/${house.id}/pipe-runs`, { circuitId, fromManifoldId: m.id, toRoomId: wohnen.id, diameterMm: 16, estimatedLengthM: 4 }),
      201,
    );
    const [main, branch] = house.pipeRuns;
    expect(main).toMatchObject({ fromGeneratorId: gen.id, toManifoldId: m.id, diameterMm: 28, path: [[10, 10], [510, 10]] });
    expect(runLength(house, main!).totalM).toBeCloseTo(12.6);
    expect(runLength(house, branch!).totalM).toBe(4);

    const bad = (body: object) => call(owner, 'POST', `/houses/${house.id}/pipe-runs`, { circuitId, ...body });
    expect((await bad({ fromGeneratorId: gen.id, fromManifoldId: m.id, toRoomId: wohnen.id })).statusCode).toBe(400);
    expect((await bad({ fromManifoldId: m.id })).statusCode).toBe(400);
    expect((await bad({ fromManifoldId: m.id, toManifoldId: m.id })).statusCode).toBe(400);
    expect((await bad({ fromGeneratorId: other.generators[0]!.id, toRoomId: wohnen.id })).statusCode).toBe(400);
    expect((await bad({ fromManifoldId: m.id, toRoomId: other.rooms[0]!.id })).statusCode).toBe(400);
    expect((await call(owner, 'PATCH', `/pipe-runs/${branch!.id}`, { toManifoldId: m.id })).statusCode).toBe(400);

    // Start and end change as a pair
    house = await ok(await call(owner, 'PATCH', `/pipe-runs/${branch!.id}`, { fromGeneratorId: gen.id, verticalM: 1 }));
    expect(house.pipeRuns.find((p) => p.id === branch!.id)).toMatchObject({ fromGeneratorId: gen.id, fromManifoldId: null, verticalM: 1 });
    house = await ok(await call(owner, 'PATCH', `/pipe-runs/${branch!.id}`, { fromManifoldId: m.id, verticalM: null }));

    const exp = await ok<HouseExport>(await call(owner, 'GET', `/houses/${house.id}/export`));
    // Same order as everywhere: by storey number, cellar first
    expect(exp.floors.map((f) => [f.label, f.calibrated])).toEqual([
      ['KG', true],
      ['EG', true],
    ]);
    expect(exp.manifolds).toEqual([{ name: 'Verteiler EG', circuitName: 'Bodenheizung', floor: 'EG' }]);
    expect(exp.pipeRuns[0]).toMatchObject({ from: { kind: 'generator', name: null }, to: { kind: 'manifold', name: 'Verteiler EG' }, totalM: 12.6 });
    expect(exp.rooms.find((r) => r.name === 'Wohnen')!.supplyLengthM).toBe(16.6);
    expect(exp.rooms.find((r) => r.name === 'Bad')!.supplyLengthM).toBeNull();
    expect(exp.generators[0]).not.toHaveProperty('posX');

    // Removing the cellar clears what was drawn on its plan; the runs stay
    house = await ok(await call(owner, 'DELETE', `/floors/${kg.id}`));
    expect(house.generators[0]).toMatchObject({ floorId: null, posX: null });
    expect(house.pipeRuns.find((p) => p.id === main!.id)).toMatchObject({ floorId: null, path: null });

    // Editing: moving it to another floor drops the old position, as the form sends it
    house = await ok(await call(owner, 'PATCH', `/manifolds/${m.id}`, { name: 'Verteiler OG', circuitId: null, floorId: null, posX: null, posY: null }));
    expect(house.manifolds[0]).toMatchObject({ name: 'Verteiler OG', circuitId: null, floorId: null, posX: null, posY: null });
    expect(house.pipeRuns).toHaveLength(2);

    // Removing the manifold removes its pipes
    house = await ok(await call(owner, 'DELETE', `/manifolds/${m.id}`));
    expect(house.manifolds).toEqual([]);
    expect(house.pipeRuns).toEqual([]);
  });

  it('lets only owners change the network; viewers read it', async () => {
    const owner = await newUser('netowner2');
    const editor = await newUser('neteditor');
    const house = await setupHouse(owner);
    await sql`INSERT INTO house_memberships (house_id, user_id, role) VALUES (${house.id}, ${editor.userId}, 'editor')`;
    expect((await call(editor, 'POST', `/houses/${house.id}/manifolds`, { name: 'V' })).statusCode).toBe(403);
    expect((await call(editor, 'POST', `/houses/${house.id}/floors`, { label: 'OG', level: 1 })).statusCode).toBe(403);
    expect((await call(editor, 'PATCH', `/rooms/${house.rooms[0]!.id}`, { posX: 1, posY: 1 })).statusCode).toBe(403);
    expect((await call(editor, 'GET', `/houses/${house.id}`)).json().pipeRuns).toEqual([]);
  });
});

describe('room status for the 3D view (FR-01d)', () => {
  it('returns the latest feedback per room from visible processes', async () => {
    const owner = await newUser('statusowner');
    const stranger = await newUser('statusstranger');
    const house = await setupHouse(owner);
    const p = await ok<{ id: string }>(await call(owner, 'POST', `/houses/${house.id}/processes`, { name: 'Winter' }), 201);
    await ok(await call(owner, 'POST', `/processes/${p.id}/readings`, { id: randomUUID(), tempC: 3 }), 201);
    await ok(await call(owner, 'POST', `/processes/${p.id}/thermostats-opened`));
    const bad = house.rooms.find((r) => r.name === 'Bad')!;
    for (const feedback of ['too_cold', 'perfect']) {
      await ok(await call(owner, 'POST', `/processes/${p.id}/observations`, { id: randomUUID(), roomId: bad.id, feedback, valvesOpen: true }), 201);
    }
    const status = await ok<RoomStatus[]>(await call(owner, 'GET', `/houses/${house.id}/room-status`));
    expect(status.find((s) => s.roomId === bad.id)).toMatchObject({ feedback: 'perfect', undersizedSuspect: false });
    expect(status.find((s) => s.roomId !== bad.id)).toMatchObject({ feedback: null, at: null });
    expect((await call(stranger, 'GET', `/houses/${house.id}/room-status`)).statusCode).toBe(404);
  });
});
