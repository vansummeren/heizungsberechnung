// FR-01d, architecture §5.3: the house as a plain 3D model (metres, y up), built from
// floors, plans, rooms, manifolds and pipe runs. No three.js here, so it can be tested
// without a browser; components/Scene3D.tsx draws it.
import {
  nodeInfo,
  polygonAreaPx,
  compareFloors,
  DEFAULT_STOREY_HEIGHT_M,
  floorElevations,
  runFrom,
  SLAB_M,
  runTo,
  type Feedback,
  type HouseDetail,
  type NodeRef,
  type PlanPoint,
  type RoomStatus,
  type SupplyLevel,
} from '@hb/shared';

export type Vec3 = [number, number, number];

/** Storey height and slab when nothing is recorded. */
const DEFAULT_HEIGHT = DEFAULT_STOREY_HEIGHT_M;
const SLAB = SLAB_M;
/** An uncalibrated plan is assumed this wide (a typical house), so it still shows. */
const ASSUMED_PLAN_WIDTH_M = 12;
/** D-10: a room without outline and volume. */
const DEFAULT_ROOM_AREA_M2 = 16;
const EXPLODE_GAP = 3;
const PIPE_Y = 0.15;

export type RoomTone = Feedback | 'undersized' | 'none';

export interface FloorModel {
  id: string;
  label: string;
  /** Floor level in the drawing (exploded if asked). */
  y: number;
  height: number;
  /** Metres per plan pixel; null when the floor has no plan. */
  metresPerPx: number | null;
  calibrated: boolean;
  plan: { widthM: number; heightM: number } | null;
  /** Extent of everything on the floor, for a slab when there is no plan. */
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
}

export interface RoomModel {
  id: string;
  name: string;
  floorId: string;
  tone: RoomTone;
  height: number;
  /** Outline in metres (x, z), or a placeholder box (D-10). */
  shape: { kind: 'outline'; points: [number, number][] } | { kind: 'box'; center: [number, number]; width: number; depth: number };
}

export interface NodeModel {
  kind: 'generator' | 'manifold';
  id: string;
  name: string;
  position: Vec3;
}

export interface PipeModel {
  id: string;
  level: SupplyLevel;
  diameterMm: number | null;
  points: Vec3[];
}

export interface HouseModel {
  floors: FloorModel[];
  rooms: RoomModel[];
  nodes: NodeModel[];
  pipes: PipeModel[];
  /** Names of manifolds and the generator that have no position. */
  unplaced: string[];
  /** Labels of floors whose plan has no scale yet. */
  uncalibrated: string[];
}

export interface ModelOptions {
  explode: boolean;
  hiddenFloors: ReadonlySet<string>;
  generatorName: string;
  noFloorLabel: string;
}

export const NO_FLOOR = '__none__';

export function toneOf(status: RoomStatus | undefined): RoomTone {
  if (!status) return 'none';
  if (status.undersizedSuspect) return 'undersized';
  return status.feedback ?? 'none';
}

export function buildModel(house: HouseDetail, statuses: readonly RoomStatus[], opts: ModelOptions): HouseModel {
  // Floors at their height (D-37: entered, else from the storey number); floors without
  // either above the others, plus a virtual one for rooms without a floor.
  const sorted = [...house.floors].sort(compareFloors);
  const known = floorElevations(house.floors);
  const levels: { id: string; label: string; elevation: number; height: number; floor?: (typeof sorted)[number] }[] = [];
  for (const f of sorted) {
    const height = f.heightM ?? DEFAULT_HEIGHT;
    const top = levels.reduce((y, l) => Math.max(y, l.elevation + l.height + SLAB), 0);
    levels.push({ id: f.id, label: f.label, elevation: known.get(f.id) ?? (levels.length ? top : 0), height, floor: f });
  }
  if (house.rooms.some((r) => !r.floorId || !house.floors.some((f) => f.id === r.floorId))) {
    const top = levels.reduce((y, l) => Math.max(y, l.elevation + l.height + SLAB), 0);
    levels.push({ id: NO_FLOOR, label: opts.noFloorLabel, elevation: levels.length ? top : 0, height: DEFAULT_HEIGHT });
  }
  levels.sort((a, b) => a.elevation - b.elevation);

  const floors: FloorModel[] = [];
  const uncalibrated: string[] = [];
  levels.forEach((l, i) => {
    const plan = l.floor?.plan;
    const scale = l.floor?.scalePxPerM ?? null;
    const metresPerPx = plan ? (scale ? 1 / scale : ASSUMED_PLAN_WIDTH_M / plan.widthPx) : scale ? 1 / scale : null;
    if (plan && !scale) uncalibrated.push(l.label);
    floors.push({
      id: l.id,
      label: l.label,
      y: l.elevation + (opts.explode ? i * EXPLODE_GAP : 0),
      height: l.height,
      metresPerPx,
      calibrated: !!scale,
      plan: plan && metresPerPx ? { widthM: plan.widthPx * metresPerPx, heightM: plan.heightPx * metresPerPx } : null,
      bounds: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 },
    });
  });
  const floorOf = (id: string | null) => floors.find((f) => f.id === (id && floors.some((x) => x.id === id) ? id : NO_FLOOR));
  const toMetres = (f: FloorModel | undefined, p: PlanPoint): [number, number] | null =>
    f && f.metresPerPx ? [p[0] * f.metresPerPx, p[1] * f.metresPerPx] : null;

  // ------------------------------------------------------------ rooms
  const status = new Map(statuses.map((s) => [s.roomId, s]));
  const rooms: RoomModel[] = [];
  const unplacedBoxes = new Map<string, RoomModel[]>();
  for (const r of house.rooms) {
    const floor = floorOf(r.floorId);
    if (!floor) continue;
    const height = floor.height;
    const base = { id: r.id, name: r.name, floorId: floor.id, tone: toneOf(status.get(r.id)), height };
    const outline = r.polygon && r.polygon.length >= 3 && floor.metresPerPx && polygonAreaPx(r.polygon) > 0 ? r.polygon : null;
    if (outline) {
      rooms.push({ ...base, shape: { kind: 'outline', points: outline.map((p) => toMetres(floor, p)!) } });
      continue;
    }
    const area = r.volumeM3 ? Math.max(2, r.volumeM3 / height) : DEFAULT_ROOM_AREA_M2;
    const side = Math.sqrt(area);
    const marker = r.posX != null && r.posY != null ? toMetres(floor, [r.posX, r.posY]) : null;
    const room: RoomModel = { ...base, shape: { kind: 'box', center: marker ?? [0, 0], width: side, depth: side } };
    rooms.push(room);
    if (!marker) unplacedBoxes.set(floor.id, [...(unplacedBoxes.get(floor.id) ?? []), room]);
  }

  // ------------------------------------------------------------ nodes
  const nodes: NodeModel[] = [];
  const unplaced: string[] = [];
  const position = (ref: NodeRef, lift: number): Vec3 | null => {
    const info = nodeInfo(house, ref);
    if (!info?.pos || !info.floorId) return null;
    const floor = floors.find((f) => f.id === info.floorId);
    const m = toMetres(floor, info.pos);
    return floor && m ? [m[0], floor.y + lift, m[1]] : null;
  };
  for (const g of house.generators) {
    const p = position({ kind: 'generator', id: g.id }, 0.8);
    if (p) nodes.push({ kind: 'generator', id: g.id, name: opts.generatorName, position: p });
    else unplaced.push(opts.generatorName);
  }
  for (const x of house.manifolds) {
    const p = position({ kind: 'manifold', id: x.id }, 0.5);
    if (p) nodes.push({ kind: 'manifold', id: x.id, name: x.name, position: p });
    else unplaced.push(x.name);
  }

  // ------------------------------------------------------------ extents, placeholder layout
  for (const f of floors) {
    const xs: number[] = [0];
    const zs: number[] = [0];
    if (f.plan) {
      xs.push(f.plan.widthM);
      zs.push(f.plan.heightM);
    }
    for (const r of rooms.filter((x) => x.floorId === f.id && !unplacedBoxes.get(f.id)?.includes(x))) {
      if (r.shape.kind === 'outline') {
        for (const [x, z] of r.shape.points) {
          xs.push(x);
          zs.push(z);
        }
      } else {
        xs.push(r.shape.center[0] - r.shape.width / 2, r.shape.center[0] + r.shape.width / 2);
        zs.push(r.shape.center[1] - r.shape.depth / 2, r.shape.center[1] + r.shape.depth / 2);
      }
    }
    for (const n of nodes.filter((x) => Math.abs(x.position[1] - f.y) < f.height)) {
      xs.push(n.position[0]);
      zs.push(n.position[2]);
    }
    // Rooms without a position: in a row beside what is placed.
    let x = Math.max(...xs) + (xs.length > 1 ? 1 : 0);
    for (const r of unplacedBoxes.get(f.id) ?? []) {
      if (r.shape.kind !== 'box') continue;
      r.shape.center = [x + r.shape.width / 2, r.shape.depth / 2];
      x += r.shape.width + 0.5;
      xs.push(x);
      zs.push(r.shape.depth);
    }
    f.bounds = { minX: Math.min(...xs), minZ: Math.min(...zs), maxX: Math.max(...xs), maxZ: Math.max(...zs) };
  }

  // ------------------------------------------------------------ pipes
  const roomEnd = (roomId: string): Vec3 | null => {
    const room = rooms.find((r) => r.id === roomId);
    const placed = position({ kind: 'room', id: roomId }, PIPE_Y);
    if (placed || !room) return placed;
    // A placeholder box: the pipe ends at its centre.
    const f = floors.find((x) => x.id === room.floorId)!;
    return room.shape.kind === 'box' ? [room.shape.center[0], f.y + PIPE_Y, room.shape.center[1]] : null;
  };
  const end = (ref: NodeRef | null): Vec3 | null => {
    if (!ref) return null;
    if (ref.kind === 'room') return roomEnd(ref.id);
    const n = nodes.find((x) => x.id === ref.id);
    return n ? n.position : null;
  };
  const pipes: PipeModel[] = [];
  for (const run of house.pipeRuns) {
    const level = house.circuits.find((c) => c.id === run.circuitId)?.supplyLevel ?? 'medium';
    const a = end(runFrom(run));
    const b = end(runTo(run));
    const pathFloor = floors.find((f) => f.id === run.floorId);
    const path = run.path && pathFloor ? run.path.map((p) => toMetres(pathFloor, p)).filter((p): p is [number, number] => !!p) : [];
    const pts: Vec3[] = [];
    const push = (p: Vec3) => {
      const last = pts[pts.length - 1];
      if (!last) return void pts.push(p);
      if (Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 0.01) return;
      // Change of level first (riser), then along the floor.
      if (Math.abs(p[1] - last[1]) > 0.05 && (Math.abs(p[0] - last[0]) > 0.01 || Math.abs(p[2] - last[2]) > 0.01)) {
        pts.push([last[0], p[1], last[2]]);
      }
      pts.push(p);
    };
    if (a) push(a);
    for (const [x, z] of path) push([x, pathFloor!.y + PIPE_Y, z]);
    if (b) push(b);
    if (pts.length >= 2) pipes.push({ id: run.id, level, diameterMm: run.diameterMm, points: pts });
  }

  // Hidden floors are left out only now: the others keep their place.
  const visible = (floorId: string) => !opts.hiddenFloors.has(floorId);
  const floorAt = (y: number) => floors.find((f) => y >= f.y - 0.01 && y < f.y + f.height + SLAB);
  return {
    floors: floors.filter((f) => visible(f.id)),
    rooms: rooms.filter((r) => visible(r.floorId)),
    nodes: nodes.filter((n) => {
      const f = floorAt(n.position[1]);
      return !f || visible(f.id);
    }),
    pipes: pipes.filter((p) => p.points.some((q) => {
      const f = floorAt(q[1]);
      return !f || visible(f.id);
    })),
    unplaced,
    uncalibrated,
  };
}

/** Bounding box of a model, for the camera. */
export function modelBounds(m: HouseModel): { min: Vec3; max: Vec3 } {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (const f of m.floors) {
    xs.push(f.bounds.minX, f.bounds.maxX);
    zs.push(f.bounds.minZ, f.bounds.maxZ);
    ys.push(f.y, f.y + f.height);
  }
  for (const p of m.pipes.flatMap((x) => x.points)) {
    xs.push(p[0]);
    ys.push(p[1]);
    zs.push(p[2]);
  }
  if (xs.length === 0) return { min: [0, 0, 0], max: [1, 1, 1] };
  return { min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] };
}

/** Pipe radius in metres: exaggerated four times so a 16 mm pipe is visible from afar. */
export const pipeRadius = (diameterMm: number | null) => Math.max(0.02, ((diameterMm ?? 16) / 1000 / 2) * 4);
