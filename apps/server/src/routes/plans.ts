import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { MAX_LEVEL, MIN_LEVEL, type RoomStatus } from '@hb/shared';
import type { Config } from '../config.js';
import type { Sql } from '../db/index.js';
import { HttpError, notFound, parse } from '../http.js';
import { houseOf, requireHouse } from '../domain/access.js';
import { loadHouse } from '../domain/load.js';
import { imageInfo, PLAN_MIME_TYPES } from '../domain/image.js';
import {
  assertSameHouse,
  defined,
  id,
  num,
  placementFields,
  planPoint,
  text,
  uuid,
  type IdParams,
} from './houses.js';

/** D-38: plan images up to 15 MB and 8192 px a side (the web app sends at most 4096). */
export const PLAN_MAX_BYTES = 15 * 1024 * 1024;
const PLAN_MAX_SIDE = 8192;
const PLAN_MIN_SIDE = 16;

const floorFields = z.object({
  label: text(60),
  level: z.number().int().min(MIN_LEVEL).max(MAX_LEVEL),
  elevationM: num(-50, 500).nullish(),
  heightM: num(1, 20).nullish(),
  scalePxPerM: num(0.01, 100_000).nullish(),
});
// D-37: the storey number is required for a new floor; old floors may lack it until edited.
const floorCreate = floorFields.omit({ scalePxPerM: true });
const floorPatch = floorFields.partial();

const manifoldFields = z.object({
  name: text(120),
  circuitId: uuid.nullish(),
  ...placementFields,
});

const pipeFields = z.object({
  circuitId: uuid,
  fromGeneratorId: uuid.nullish(),
  fromManifoldId: uuid.nullish(),
  toManifoldId: uuid.nullish(),
  toRoomId: uuid.nullish(),
  diameterMm: num(4, 300).nullish(),
  estimatedLengthM: num(0, 10_000).nullish(),
  verticalM: num(-100, 100).nullish(),
  floorId: uuid.nullish(),
  path: z.array(planPoint).min(2).max(500).nullish(),
});
const oneOf = (a: unknown, b: unknown) => (a == null) !== (b == null);
const pipeCreate = pipeFields
  .refine((p) => oneOf(p.fromGeneratorId, p.fromManifoldId), { message: 'exactly one start', path: ['fromGeneratorId'] })
  .refine((p) => oneOf(p.toManifoldId, p.toRoomId), { message: 'exactly one end', path: ['toManifoldId'] })
  .refine((p) => p.fromManifoldId == null || p.fromManifoldId !== p.toManifoldId, { message: 'loop', path: ['toManifoldId'] });
const pipePatch = pipeFields.partial();

type PipeBody = z.infer<typeof pipeFields>;

/** Rows a pipe run points at must be in the same house as its circuit. */
async function assertPipeRefs(sql: Sql, houseId: string, p: Partial<PipeBody>) {
  await assertSameHouse(sql, houseId, {
    circuitId: p.circuitId,
    generatorId: p.fromGeneratorId,
    floorId: p.floorId,
    roomId: p.toRoomId,
  });
  await assertSameHouse(sql, houseId, { manifoldId: p.fromManifoldId }, { manifoldId: 'fromManifoldId' });
  await assertSameHouse(sql, houseId, { manifoldId: p.toManifoldId }, { manifoldId: 'toManifoldId' });
}

/** Paths are stored as GeoJSON LineStrings in plan pixels (architecture §5.2). */
function pipeRow(sql: Sql, b: Partial<PipeBody>): Record<string, unknown> {
  const { path: line, ...rest } = b;
  const row: Record<string, unknown> = { ...rest };
  if (line !== undefined) row.pathGeojson = line === null ? null : sql.json({ type: 'LineString', coordinates: line });
  return row;
}

const etag = (key: string) => `"${createHash('sha256').update(key).digest('hex').slice(0, 20)}"`;

export async function planRoutes(app: FastifyInstance, { sql, cfg }: { sql: Sql; cfg: Config }): Promise<void> {
  const user = (req: FastifyRequest) => req.userId!;
  const file = (key: string) => path.join(cfg.PLAN_STORAGE_PATH, key);
  const removeFile = (key: string | null | undefined) => (key ? rm(file(key), { force: true }) : Promise.resolve());

  // Raw image bodies for the upload; everything else stays JSON with the 1 MB limit.
  app.addContentTypeParser([...PLAN_MIME_TYPES], { parseAs: 'buffer', bodyLimit: PLAN_MAX_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  // ------------------------------------------------------------ floors

  app.post('/houses/:id/floors', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(floorCreate, req.body));
    try {
      await sql`INSERT INTO floors ${sql({ ...b, houseId })}`;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'duplicate_label');
      throw err;
    }
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/floors/:id', async (req: IdParams) => {
    const fid = id(req.params.id);
    const houseId = await houseOf(sql, 'floor', fid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(floorPatch, req.body));
    if (Object.keys(b).length > 0) {
      try {
        await sql`UPDATE floors SET ${sql(b)} WHERE id = ${fid}`;
      } catch (err) {
        if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'duplicate_label');
        throw err;
      }
    }
    return loadHouse(sql, houseId, 'owner');
  });

  // Rooms keep existing without a floor; positions on the removed plan are cleared.
  app.delete('/floors/:id', async (req: IdParams) => {
    const fid = id(req.params.id);
    const houseId = await houseOf(sql, 'floor', fid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const key = await sql.begin(async (tx) => {
      await tx`UPDATE heat_generators SET pos_x = NULL, pos_y = NULL WHERE floor_id = ${fid}`;
      await tx`UPDATE manifolds SET pos_x = NULL, pos_y = NULL WHERE floor_id = ${fid}`;
      await tx`UPDATE rooms SET pos_x = NULL, pos_y = NULL, polygon = NULL WHERE floor_id = ${fid}`;
      await tx`UPDATE pipe_runs SET path_geojson = NULL WHERE floor_id = ${fid}`;
      const [row] = await tx<{ planStorageKey: string | null }[]>`DELETE FROM floors WHERE id = ${fid} RETURNING plan_storage_key`;
      return row?.planStorageKey ?? null;
    });
    await removeFile(key);
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ plan image (D-38)

  // Upload or replace: the body is the image itself. A new image has new pixels, so the
  // scale is reset; placements stay and can be moved.
  app.put('/floors/:id/plan', async (req: FastifyRequest<{ Params: { id: string }; Querystring: { pdfPage?: string } }>) => {
    const fid = id(req.params.id);
    const houseId = await houseOf(sql, 'floor', fid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const body = req.body;
    if (!Buffer.isBuffer(body)) throw new HttpError(415, 'unsupported_media_type');
    const info = imageInfo(body);
    if (!info) throw new HttpError(415, 'unsupported_media_type');
    if (info.width > PLAN_MAX_SIDE || info.height > PLAN_MAX_SIDE || info.width < PLAN_MIN_SIDE || info.height < PLAN_MIN_SIDE) {
      throw new HttpError(400, 'image_size', { min: PLAN_MIN_SIDE, max: PLAN_MAX_SIDE });
    }
    const page = z.coerce.number().int().min(1).max(10_000).optional().safeParse(req.query.pdfPage);
    if (!page.success) throw new HttpError(400, 'validation_failed', { field: 'pdfPage' });

    // Random name: nothing about the house or the file name ends up on disk.
    const key = randomBytes(16).toString('hex');
    await writeFile(`${file(key)}.part`, body, { mode: 0o600 });
    await rename(`${file(key)}.part`, file(key));
    let old: string | null = null;
    try {
      old = await sql.begin(async (tx) => {
        const [cur] = await tx<{ planStorageKey: string | null }[]>`
          SELECT plan_storage_key FROM floors WHERE id = ${fid} FOR UPDATE`;
        await tx`
          UPDATE floors SET plan_storage_key = ${key}, plan_mime_type = ${info.mimeType},
            plan_width_px = ${info.width}, plan_height_px = ${info.height}, plan_pdf_page = ${page.data ?? null},
            plan_uploaded_at = now(), scale_px_per_m = NULL
          WHERE id = ${fid}`;
        return cur?.planStorageKey ?? null;
      });
    } catch (err) {
      await removeFile(key);
      throw err;
    }
    await removeFile(old);
    return loadHouse(sql, houseId, 'owner');
  });

  app.get('/floors/:id/plan', async (req: IdParams, reply) => {
    const fid = id(req.params.id);
    const houseId = await houseOf(sql, 'floor', fid);
    await requireHouse(sql, user(req), houseId, 'viewer');
    const [f] = await sql<{ planStorageKey: string | null; planMimeType: string | null }[]>`
      SELECT plan_storage_key, plan_mime_type FROM floors WHERE id = ${fid}`;
    if (!f?.planStorageKey || !f.planMimeType) throw notFound();
    const tag = etag(f.planStorageKey);
    reply.header('Cache-Control', 'private, no-cache').header('ETag', tag);
    if (req.headers['if-none-match'] === tag) return reply.code(304).send();
    const size = await stat(file(f.planStorageKey)).then(
      (s) => s.size,
      () => null,
    );
    if (size == null) throw new HttpError(404, 'plan_missing');
    return reply.type(f.planMimeType).header('Content-Length', size).send(createReadStream(file(f.planStorageKey)));
  });

  app.delete('/floors/:id/plan', async (req: IdParams) => {
    const fid = id(req.params.id);
    const houseId = await houseOf(sql, 'floor', fid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const [row] = await sql<{ planStorageKey: string | null }[]>`
      UPDATE floors f SET plan_storage_key = NULL, plan_mime_type = NULL, plan_width_px = NULL, plan_height_px = NULL,
        plan_pdf_page = NULL, plan_uploaded_at = NULL, scale_px_per_m = NULL
      FROM floors prev WHERE f.id = ${fid} AND prev.id = f.id
      RETURNING prev.plan_storage_key`;
    await removeFile(row?.planStorageKey);
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ manifolds

  app.post('/houses/:id/manifolds', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(manifoldFields, req.body));
    await assertSameHouse(sql, houseId, b);
    await sql`INSERT INTO manifolds ${sql({ ...b, houseId })}`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/manifolds/:id', async (req: IdParams) => {
    const mid = id(req.params.id);
    const houseId = await houseOf(sql, 'manifold', mid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(manifoldFields.partial(), req.body));
    await assertSameHouse(sql, houseId, b);
    if (Object.keys(b).length > 0) await sql`UPDATE manifolds SET ${sql(b)} WHERE id = ${mid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // Pipe runs from or to it go with it (ON DELETE CASCADE): they describe its pipes.
  app.delete('/manifolds/:id', async (req: IdParams) => {
    const mid = id(req.params.id);
    const houseId = await houseOf(sql, 'manifold', mid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await sql`DELETE FROM manifolds WHERE id = ${mid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ pipe runs

  app.post('/houses/:id/pipe-runs', async (req: IdParams, reply) => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(pipeCreate, req.body));
    await assertPipeRefs(sql, houseId, b);
    await sql`INSERT INTO pipe_runs ${sql(pipeRow(sql, b))}`;
    reply.code(201);
    return loadHouse(sql, houseId, 'owner');
  });

  app.patch('/pipe-runs/:id', async (req: IdParams) => {
    const pid = id(req.params.id);
    const houseId = await houseOf(sql, 'pipe_run', pid);
    await requireHouse(sql, user(req), houseId, 'owner');
    const b = defined(parse(pipePatch, req.body));
    // Start and end are replaced as a pair, so switching from generator to manifold works.
    if ('fromGeneratorId' in b || 'fromManifoldId' in b) {
      b.fromGeneratorId ??= null;
      b.fromManifoldId ??= null;
    }
    if ('toManifoldId' in b || 'toRoomId' in b) {
      b.toManifoldId ??= null;
      b.toRoomId ??= null;
    }
    await assertPipeRefs(sql, houseId, b);
    if (Object.keys(b).length > 0) {
      try {
        await sql`UPDATE pipe_runs SET ${sql(pipeRow(sql, b))} WHERE id = ${pid}`;
      } catch (err) {
        if ((err as { code?: string }).code === '23514') throw new HttpError(400, 'invalid_endpoints');
        throw err;
      }
    }
    return loadHouse(sql, houseId, 'owner');
  });

  app.delete('/pipe-runs/:id', async (req: IdParams) => {
    const pid = id(req.params.id);
    const houseId = await houseOf(sql, 'pipe_run', pid);
    await requireHouse(sql, user(req), houseId, 'owner');
    await sql`DELETE FROM pipe_runs WHERE id = ${pid}`;
    return loadHouse(sql, houseId, 'owner');
  });

  // ------------------------------------------------------------ room status (FR-01d)

  // Latest feedback per room from the processes this person may see: all of them for
  // house members, only the shared ones otherwise (as the export, D-36).
  app.get('/houses/:id/room-status', async (req: IdParams): Promise<RoomStatus[]> => {
    const houseId = id(req.params.id);
    await requireHouse(sql, user(req), houseId, 'viewer');
    const rows = await sql<{ roomId: string; undersizedSuspect: boolean; feedback: RoomStatus['feedback']; at: Date | null }[]>`
      WITH visible AS (
        SELECT p.id FROM balancing_processes p
        WHERE p.house_id = ${houseId}
          AND (EXISTS (SELECT 1 FROM house_memberships m WHERE m.house_id = ${houseId} AND m.user_id = ${user(req)})
               OR EXISTS (SELECT 1 FROM process_shares s WHERE s.process_id = p.id AND s.user_id = ${user(req)}))
      ), latest AS (
        SELECT DISTINCT ON (o.room_id) o.room_id, o.feedback, o.created_at
        FROM observations o JOIN visible v ON v.id = o.process_id
        ORDER BY o.room_id, o.created_at DESC
      )
      SELECT r.id AS room_id, r.undersized_suspect, l.feedback, l.created_at AS at
      FROM rooms r LEFT JOIN latest l ON l.room_id = r.id LEFT JOIN floors f ON f.id = r.floor_id
      WHERE r.house_id = ${houseId} ORDER BY f.level NULLS LAST, r.sort_order, r.name`;
    return rows.map((r) => ({ roomId: r.roomId, feedback: r.feedback, at: r.at ? r.at.toISOString() : null, undersizedSuspect: r.undersizedSuspect }));
  });
}
