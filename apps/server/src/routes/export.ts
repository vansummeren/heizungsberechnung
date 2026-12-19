import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  consumptionEstimate,
  estimateSupplyTempC,
  EXPORT_OUTDOOR_TEMPS,
  houseEstimate,
  runLength,
  supplyLengths,
  type HouseExport,
  type PipeRun,
} from '@hb/shared';
import type { Sql } from '../db/index.js';
import { loadHouse, loadProcessState } from '../domain/load.js';
import { requireHouse } from '../domain/access.js';
import { notFound } from '../http.js';

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * D-36: everything recorded about a house as one JSON document. The web app turns it
 * into the printable summary and the CSV, in the person's language.
 */
export async function exportRoutes(app: FastifyInstance, { sql }: { sql: Sql }): Promise<void> {
  app.get('/houses/:id/export', async (req: FastifyRequest<{ Params: { id: string } }>): Promise<HouseExport> => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw notFound();
    const houseId = req.params.id;
    const userId = req.userId!;
    const role = await requireHouse(sql, userId, houseId, 'viewer');
    const house = await loadHouse(sql, houseId, role);

    // Someone with access to one process only gets that process's history.
    const [member] = await sql`SELECT 1 FROM house_memberships WHERE house_id = ${houseId} AND user_id = ${userId}`;
    const shared = member
      ? null
      : new Set(
          (await sql<{ processId: string }[]>`SELECT process_id FROM process_shares WHERE user_id = ${userId}`).map((r) => r.processId),
        );
    const visible = house.processes.filter((p) => !shared || shared.has(p.id));
    const states = await Promise.all(visible.map((p) => loadProcessState(sql, p.id, role)));

    const circuitName = new Map(house.circuits.map((c) => [c.id, c.name]));
    const floorLabel = new Map(house.floors.map((f) => [f.id, f.label]));
    const manifoldName = new Map(house.manifolds.map((m) => [m.id, m.name]));
    const lengths = supplyLengths(house);
    const round2 = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
    const roomName = new Map(house.rooms.map((r) => [r.id, r.name]));
    const from = (p: PipeRun) =>
      p.fromGeneratorId
        ? { kind: 'generator' as const, name: null }
        : { kind: 'manifold' as const, name: manifoldName.get(p.fromManifoldId!) ?? '?' };
    const to = (p: PipeRun) =>
      p.toManifoldId
        ? { kind: 'manifold' as const, name: manifoldName.get(p.toManifoldId) ?? '?' }
        : { kind: 'room' as const, name: roomName.get(p.toRoomId!) ?? '?' };
    const emitterRoom = new Map(house.rooms.flatMap((r) => r.emitters.map((e) => [e.id, r.name] as const)));
    const observations = states.flatMap((s) => s.observations);
    const lastFeedback = (roomId: string) => {
      const last = observations.filter((o) => o.roomId === roomId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      return last ? { feedback: last.feedback, at: last.createdAt } : null;
    };

    const estimate = houseEstimate(house);
    const consumption = consumptionEstimate(house.consumption);
    const roomEnvelope = (roomId: string): HouseExport['rooms'][number]['envelope'] => {
      const e = estimate.rooms.find((x) => x.roomId === roomId);
      if (!e) return null;
      const own = house.surfaces.filter((s) => s.roomId === roomId);
      return {
        floorAreaM2: round2(e.floorAreaM2),
        airChangeRate: e.airChangeRate,
        hWK: round1(e.hTransWK + e.hVentWK),
        zoneW: Math.round(e.zoneW),
        loadW: e.loadW == null ? null : Math.round(e.loadW),
        incomplete: e.incomplete,
        surfaces: own.map((s, i) => ({
          kind: s.kind,
          inWall: s.parentId ? own.findIndex((p) => p.id === s.parentId) : null,
          adjacency: s.adjacency,
          adjacentRoom: s.adjacentRoomId ? (roomName.get(s.adjacentRoomId) ?? null) : null,
          areaM2: round2(e.surfaces[i]!.areaM2),
          netAreaM2: round2(e.surfaces[i]!.netAreaM2),
          construction: s.construction,
          uValue: e.surfaces[i]!.u,
        })),
      };
    };

    return {
      format: 'heizungsabgleich-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      house: { name: house.name, insulationGrade: house.insulationGrade },
      generators: house.generators.map(({ id: _id, floorId: _f, posX: _x, posY: _y, ...g }) => g),
      floors: house.floors.map((f) => ({
        label: f.label,
        level: f.level,
        elevationM: f.elevationM,
        heightM: f.heightM,
        hasPlan: f.plan != null,
        calibrated: f.scalePxPerM != null,
      })),
      manifolds: house.manifolds.map((m) => ({
        name: m.name,
        circuitName: m.circuitId ? (circuitName.get(m.circuitId) ?? null) : null,
        floor: m.floorId ? (floorLabel.get(m.floorId) ?? null) : null,
      })),
      pipeRuns: house.pipeRuns.map((p) => {
        const l = runLength(house, p);
        return {
          circuitName: circuitName.get(p.circuitId) ?? '?',
          from: from(p),
          to: to(p),
          diameterMm: p.diameterMm,
          horizontalM: round2(l.horizontalM),
          verticalM: round2(l.verticalM)!,
          totalM: round2(l.totalM),
        };
      }),
      circuits: house.circuits.map((c) => ({
        id: c.id,
        name: c.name,
        supplyLevel: c.supplyLevel,
        slope: c.slope,
        shift: c.shift,
        slopeLabel: c.slopeLabel,
        shiftLabel: c.shiftLabel,
        minSupplyTempC: c.minSupplyTempC,
        status: c.status,
        supplyTempC:
          c.slope == null
            ? []
            : EXPORT_OUTDOOR_TEMPS.map((outdoorC) => ({ outdoorC, supplyC: round1(estimateSupplyTempC(c.slope!, c.shift ?? 0, outdoorC)) })),
      })),
      rooms: house.rooms.map((r) => ({
        id: r.id,
        name: r.name,
        floor: r.floorLabel,
        circuitId: r.circuitId,
        circuitName: r.circuitId ? (circuitName.get(r.circuitId) ?? null) : null,
        targetTempC: r.targetTempC,
        volumeM3: r.volumeM3,
        undersizedSuspect: r.undersizedSuspect,
        undersizedNote: r.undersizedNote,
        lastFeedback: lastFeedback(r.id),
        supplyLengthM: round2(lengths.get(r.id)?.lengthM ?? null),
        emitters: r.emitters.map(({ id: _i, roomId: _r, version: _v, ...e }) => e),
        envelope: roomEnvelope(r.id),
      })),
      heatLoad: {
        settings: house.envelope,
        hWK: round1(estimate.hWK),
        zoneW: Math.round(estimate.zoneW),
        loadW: estimate.loadW == null ? null : Math.round(estimate.loadW),
        consumption: house.consumption.energyCarrier
          ? { ...house.consumption, loadW: consumption ? Math.round(consumption.loadW) : null }
          : null,
      },
      processes: states.map((s) => ({
        id: s.process.id,
        name: s.process.name,
        status: s.process.status,
        startedAt: s.process.startedAt,
        completedAt: s.process.completedAt,
        readings: s.readings.map(({ tempC, recordedAt }) => ({ tempC, recordedAt })),
        changes: s.changes.map((c) => ({
          target: (c.targetType === 'circuit' ? circuitName.get(c.targetId) : emitterRoom.get(c.targetId)) ?? '?',
          targetType: c.targetType,
          parameter: c.parameter,
          oldValue: c.oldValue,
          newValue: c.newValue,
          outdoorTempC: c.outdoorTempC,
          reason: c.reason,
          note: c.note,
          rolledBack: c.rolledBack,
          by: c.createdByName,
          at: c.createdAt,
        })),
        observations: s.observations.map((o) => ({
          room: roomName.get(o.roomId) ?? '?',
          feedback: o.feedback,
          outdoorTempC: o.outdoorTempC,
          valvesOpen: o.valvesOpen,
          at: o.createdAt,
        })),
      })),
    };
  });
}
