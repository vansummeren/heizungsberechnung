// FR-01b: pipe network on floor plans. Plain geometry and length estimates, shared by
// the server (export) and the web app (plan screen, 3D view, offline engine input).
import type { Floor, HouseDetail, PipeRun, PlanPoint, Room } from './api.js';
import { floorElevations } from './floors.js';

/** The parts of a house the network calculations read. */
export type NetworkHouse = Pick<HouseDetail, 'floors' | 'generators' | 'manifolds' | 'rooms' | 'pipeRuns'>;

export function distancePx(a: PlanPoint, b: PlanPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function polylineLengthPx(points: readonly PlanPoint[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distancePx(points[i - 1]!, points[i]!);
  return sum;
}

/** Signed area (shoelace); positive or negative depending on the winding. */
function signedArea(points: readonly PlanPoint[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % points.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function polygonAreaPx(points: readonly PlanPoint[]): number {
  return Math.abs(signedArea(points));
}

/** Centre of mass of a polygon; the mean of its corners when it has no area. */
export function polygonCentroid(points: readonly PlanPoint[]): PlanPoint {
  const a = signedArea(points);
  if (points.length < 3 || Math.abs(a) < 1e-9) {
    const n = Math.max(1, points.length);
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % points.length]!;
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** Plan scale from a reference line of known length (D-37). */
export function scaleFromReference(a: PlanPoint, b: PlanPoint, lengthM: number): number | null {
  const px = distancePx(a, b);
  if (!(lengthM > 0) || px < 1) return null;
  return px / lengthM;
}

export type NodeRef =
  | { kind: 'generator'; id: string }
  | { kind: 'manifold'; id: string }
  | { kind: 'room'; id: string };

export function runFrom(run: PipeRun): NodeRef | null {
  if (run.fromGeneratorId) return { kind: 'generator', id: run.fromGeneratorId };
  if (run.fromManifoldId) return { kind: 'manifold', id: run.fromManifoldId };
  return null;
}

export function runTo(run: PipeRun): NodeRef | null {
  if (run.toManifoldId) return { kind: 'manifold', id: run.toManifoldId };
  if (run.toRoomId) return { kind: 'room', id: run.toRoomId };
  return null;
}

interface NodeInfo {
  floorId: string | null;
  /** Position on its floor plan; for a room without a marker, the centre of its outline. */
  pos: PlanPoint | null;
}

export function nodeInfo(house: NetworkHouse, ref: NodeRef): NodeInfo | null {
  const node =
    ref.kind === 'generator'
      ? house.generators.find((g) => g.id === ref.id)
      : ref.kind === 'manifold'
        ? house.manifolds.find((m) => m.id === ref.id)
        : house.rooms.find((r) => r.id === ref.id);
  if (!node) return null;
  let pos: PlanPoint | null = node.posX != null && node.posY != null ? [node.posX, node.posY] : null;
  const polygon = ref.kind === 'room' ? (node as Room).polygon : null;
  if (!pos && polygon && polygon.length >= 3) pos = polygonCentroid(polygon);
  return { floorId: node.floorId, pos };
}

export interface RunLength {
  /** Horizontal length in metres; null when neither a path on a calibrated plan nor an estimate exists. */
  horizontalM: number | null;
  horizontalSource: 'path' | 'estimate' | null;
  /** Rise or drop in metres: as entered, else the elevation difference of the two ends' floors (D-37: entered or from their storey numbers). */
  verticalM: number;
  verticalSource: 'entered' | 'floors' | null;
  totalM: number | null;
}

const floorById = (house: NetworkHouse, id: string | null): Floor | undefined =>
  id ? house.floors.find((f) => f.id === id) : undefined;

export function runLength(house: NetworkHouse, run: PipeRun): RunLength {
  let horizontalM: number | null = null;
  let horizontalSource: RunLength['horizontalSource'] = null;
  const scale = floorById(house, run.floorId)?.scalePxPerM;
  if (run.path && run.path.length >= 2 && scale) {
    horizontalM = polylineLengthPx(run.path) / scale;
    horizontalSource = 'path';
  } else if (run.estimatedLengthM != null) {
    horizontalM = run.estimatedLengthM;
    horizontalSource = 'estimate';
  }

  let verticalM = 0;
  let verticalSource: RunLength['verticalSource'] = null;
  if (run.verticalM != null) {
    verticalM = Math.abs(run.verticalM);
    verticalSource = 'entered';
  } else {
    const from = runFrom(run);
    const to = runTo(run);
    const elevations = floorElevations(house.floors);
    const at = (floorId: string | null | undefined) => (floorId ? elevations.get(floorId) : null);
    const a = at(from ? nodeInfo(house, from)?.floorId : null);
    const b = at(to ? nodeInfo(house, to)?.floorId : null);
    if (a != null && b != null && a !== b) {
      verticalM = Math.abs(b - a);
      verticalSource = 'floors';
    }
  }

  return {
    horizontalM,
    horizontalSource,
    verticalM,
    verticalSource,
    totalM: horizontalM == null ? null : horizontalM + verticalM,
  };
}

export interface RoomSupply {
  roomId: string;
  /** Sum of the known run lengths from the room back towards the heat generator (one way). */
  lengthM: number | null;
  /** The chain reaches the heat generator and every run on it has a length. */
  complete: boolean;
  /** Runs from the room upstream, nearest first. */
  runIds: string[];
}

/**
 * Pipe length from the heat generator to a room: the run into the room, then the runs
 * into each manifold upstream. Prefers runs of the room's own circuit.
 */
export function roomSupply(house: NetworkHouse, roomId: string): RoomSupply {
  const room = house.rooms.find((r) => r.id === roomId);
  const pick = (runs: PipeRun[]) => runs.find((r) => r.circuitId === room?.circuitId) ?? runs[0];
  let run = pick(house.pipeRuns.filter((r) => r.toRoomId === roomId));
  const runIds: string[] = [];
  const seen = new Set<string>();
  let sum: number | null = null;
  let allKnown = true;
  let reachedGenerator = false;
  while (run && !seen.has(run.id)) {
    seen.add(run.id);
    runIds.push(run.id);
    const len = runLength(house, run).totalM;
    if (len == null) allKnown = false;
    else sum = (sum ?? 0) + len;
    if (run.fromGeneratorId) {
      reachedGenerator = true;
      break;
    }
    const upstream = run.fromManifoldId;
    run = upstream ? pick(house.pipeRuns.filter((r) => r.toManifoldId === upstream)) : undefined;
  }
  return { roomId, lengthM: sum, complete: reachedGenerator && allKnown, runIds };
}

/** Pipe length per room (one way), for the rooms that have a run into them. */
export function supplyLengths(house: NetworkHouse): Map<string, RoomSupply> {
  const out = new Map<string, RoomSupply>();
  // Copies cached by an older app version have no network yet.
  if (!house.pipeRuns || house.pipeRuns.length === 0) return out;
  for (const r of house.rooms) {
    const s = roomSupply(house, r.id);
    if (s.runIds.length > 0) out.set(r.id, s);
  }
  return out;
}

/**
 * How a room's pipe length matters for balancing. With standard valves the room on the
 * short pipe gets more water at the same preset (throttle it first), the one on the long
 * pipe less. AFC valves limit the flow themselves, so the length does not matter there.
 */
export type LengthHint = 'short' | 'middle' | 'long' | 'afc';

export interface CircuitLengthRow extends RoomSupply {
  hint: LengthHint | null;
}

export function circuitLengthRows(house: NetworkHouse, circuitId: string): CircuitLengthRow[] {
  const rooms = house.rooms.filter((r) => r.circuitId === circuitId);
  const rows: CircuitLengthRow[] = rooms.map((r) => ({ ...roomSupply(house, r.id), hint: null }));
  const isAfc = (roomId: string) => {
    const em = rooms.find((r) => r.id === roomId)?.emitters ?? [];
    return em.length > 0 && em.every((e) => e.valveType === 'afc');
  };
  const ranked = rows.filter((r) => r.lengthM != null && !isAfc(r.roomId));
  const lengths = ranked.map((r) => r.lengthM!);
  const min = Math.min(...lengths);
  const max = Math.max(...lengths);
  for (const row of rows) {
    if (row.lengthM == null) continue;
    if (isAfc(row.roomId)) row.hint = 'afc';
    else if (ranked.length < 2) row.hint = null; // nothing to compare with
    else if (max - min < 1) row.hint = 'middle';
    else {
      const rel = (row.lengthM - min) / (max - min);
      row.hint = rel <= 1 / 3 ? 'short' : rel >= 2 / 3 ? 'long' : 'middle';
    }
  }
  return rows.sort((a, b) => (a.lengthM ?? Infinity) - (b.lengthM ?? Infinity));
}
