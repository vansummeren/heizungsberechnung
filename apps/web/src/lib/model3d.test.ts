import { describe, expect, it } from 'vitest';
import type { HouseDetail, Room } from '@hb/shared';
import { buildModel, modelBounds, NO_FLOOR, pipeRadius } from './model3d';

const room = (id: string, p: Partial<Room>): Room => ({
  id,
  circuitId: 'c1',
  floorLabel: null,
  floorId: null,
  posX: null,
  posY: null,
  polygon: null,
  name: id,
  targetTempC: 20,
  volumeM3: null,
  airChangeRate: null,
  undersizedSuspect: false,
  undersizedNote: null,
  sortOrder: 0,
  emitters: [],
  ...p,
});

function house(): HouseDetail {
  return {
    id: 'h',
    name: 'Haus',
    insulationGrade: null,
    role: 'owner',
    processes: [],
    surfaces: [],
    envelope: { designOutdoorC: null, airChangeRate: 0.5, thermalBridgeWM2K: 0.1, tempUnheatedC: 10, tempCellarC: 10, tempGroundC: 10, tempAtticC: null },
    consumption: { energyCarrier: null, heatingValueKwh: null, efficiency: null, hotWaterShare: 0.15, fullLoadHours: 2000, years: [] },
    circuits: [
      { id: 'c1', generatorId: null, name: 'FBH', supplyLevel: 'low', slope: 0.5, shift: 0, shiftStep: 3, slopeLabel: null, shiftLabel: null, minSupplyTempC: null, status: 'tuning', sortOrder: 0, version: 1 },
    ],
    floors: [
      { id: 'eg', label: 'EG', level: 0, elevationM: null, heightM: 2.5, scalePxPerM: 100, plan: { mimeType: 'image/png', widthPx: 1000, heightPx: 800, pdfPage: null, uploadedAt: '2027-01-01T00:00:00Z' } },
      { id: 'kg', label: 'KG', level: -1, elevationM: null, heightM: 2.2, scalePxPerM: null, plan: { mimeType: 'image/png', widthPx: 600, heightPx: 400, pdfPage: null, uploadedAt: '2027-01-01T00:00:00Z' } },
    ],
    generators: [{ id: 'g', type: 'gas', manufacturer: null, model: null, manualNotes: null, floorId: 'kg', posX: 50, posY: 50 }],
    manifolds: [
      { id: 'm', name: 'Verteiler', circuitId: 'c1', floorId: 'eg', posX: 100, posY: 100 },
      { id: 'm2', name: 'Lose', circuitId: null, floorId: null, posX: null, posY: null },
    ],
    rooms: [
      room('wohnen', { floorId: 'eg', polygon: [[0, 0], [400, 0], [400, 300], [0, 300]] }),
      room('bad', { floorId: 'eg', volumeM3: 25 }),
      room('estrich', {}),
    ],
    pipeRuns: [
      { id: 'p1', circuitId: 'c1', fromGeneratorId: 'g', fromManifoldId: null, toManifoldId: 'm', toRoomId: null, diameterMm: 28, estimatedLengthM: null, verticalM: null, floorId: null, path: null },
      { id: 'p2', circuitId: 'c1', fromGeneratorId: null, fromManifoldId: 'm', toManifoldId: null, toRoomId: 'wohnen', diameterMm: 16, estimatedLengthM: 3, verticalM: null, floorId: 'eg', path: [[100, 100], [200, 100], [200, 150]] },
    ],
  };
}

const opts = { explode: false, hiddenFloors: new Set<string>(), generatorName: 'Wärmeerzeuger', noFloorLabel: 'Ohne Geschoss' };

describe('3D model (FR-01d)', () => {
  it('stacks floors by storey number around the ground floor when no elevation is given (D-37)', () => {
    const m = buildModel(house(), [], opts);
    expect(m.floors.map((f) => [f.id, f.y])).toEqual([
      ['kg', -2.5],
      ['eg', 0],
      [NO_FLOOR, 2.8],
    ]);
    expect(m.uncalibrated).toEqual(['KG']);
    // the uncalibrated cellar plan is assumed 12 m wide
    expect(m.floors[0]!.plan).toEqual({ widthM: 12, heightM: 8 });
    expect(buildModel(house(), [], { ...opts, explode: true }).floors.map((f) => f.y)).toEqual([-2.5, 3, 8.8]);
  });

  it('draws outlines in metres and placeholder boxes from the volume (D-10)', () => {
    const m = buildModel(house(), [{ roomId: 'wohnen', feedback: 'too_warm', at: null, undersizedSuspect: false }, { roomId: 'bad', feedback: 'too_cold', at: null, undersizedSuspect: true }], opts);
    const wohnen = m.rooms.find((r) => r.id === 'wohnen')!;
    expect(wohnen).toMatchObject({ tone: 'too_warm', shape: { kind: 'outline', points: [[0, 0], [4, 0], [4, 3], [0, 3]] } });
    const bad = m.rooms.find((r) => r.id === 'bad')!;
    expect(bad.tone).toBe('undersized');
    expect(bad.shape).toMatchObject({ kind: 'box', width: Math.sqrt(10), depth: Math.sqrt(10) });
    // placed beside the plan (10 m wide), not on top of the drawn rooms
    expect(bad.shape.kind === 'box' && bad.shape.center[0]).toBeGreaterThan(10);
    expect(m.rooms.find((r) => r.id === 'estrich')).toMatchObject({ floorId: NO_FLOOR, tone: 'none', shape: { width: 4 } });
  });

  it('routes pipes up the riser first, then along the floor; lists what is not placed', () => {
    const m = buildModel(house(), [], opts);
    const main = m.pipes.find((p) => p.id === 'p1')!;
    // generator at 50 px on the 12 m-wide cellar plan (0.02 m/px) → 1 m; manifold at 100 px / 100 px/m → 1 m
    expect(main.points).toEqual([
      [1, -1.7, 1],
      [1, 0.5, 1],
    ]);
    const branch = m.pipes.find((p) => p.id === 'p2')!;
    expect(branch.points[0]).toEqual([1, 0.5, 1]);
    expect(branch.points.slice(1, 4)).toEqual([
      [1, 0.15, 1],
      [2, 0.15, 1],
      [2, 0.15, 1.5],
    ]);
    expect(m.unplaced).toEqual(['Lose']);
    expect(pipeRadius(16)).toBeCloseTo(0.032);
  });

  it('leaves hidden floors out without moving the others', () => {
    const m = buildModel(house(), [], { ...opts, hiddenFloors: new Set(['kg']) });
    expect(m.floors.map((f) => f.id)).toEqual(['eg', NO_FLOOR]);
    expect(m.floors[0]!.y).toBe(0);
    expect(m.nodes.map((n) => n.id)).toEqual(['m']);
    const b = modelBounds(m);
    // the hidden cellar below the ground floor does not count
    expect(b.min[1]).toBeGreaterThan(-2.5);
  });
});
