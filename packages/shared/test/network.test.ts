import { describe, expect, it } from 'vitest';
import {
  circuitLengthRows,
  polygonAreaPx,
  polygonCentroid,
  polylineLengthPx,
  roomSupply,
  runLength,
  scaleFromReference,
  type NetworkHouse,
  type PipeRun,
} from '../src/index.js';

const run = (id: string, p: Partial<PipeRun>): PipeRun => ({
  id,
  circuitId: 'c1',
  fromGeneratorId: null,
  fromManifoldId: null,
  toManifoldId: null,
  toRoomId: null,
  diameterMm: null,
  estimatedLengthM: null,
  verticalM: null,
  floorId: null,
  path: null,
  ...p,
});

const room = (id: string, floorId: string | null, valveType: 'standard' | 'afc' = 'standard') => ({
  id,
  circuitId: 'c1',
  floorLabel: null,
  floorId,
  posX: null,
  posY: null,
  polygon: null,
  name: id,
  targetTempC: 20,
  volumeM3: null,
  undersizedSuspect: false,
  undersizedNote: null,
  sortOrder: 0,
  emitters: [
    { id: `e-${id}`, roomId: id, name: null, type: 'radiator' as const, valveType, setting: 6, scaleMax: 6, flowLMin: null, version: 1 },
  ],
});

function house(): NetworkHouse {
  return {
    floors: [
      { id: 'kg', label: 'KG', sortOrder: 0, elevationM: 0, heightM: 2.4, plan: null, scalePxPerM: 50 },
      { id: 'eg', label: 'EG', sortOrder: 1, elevationM: 2.6, heightM: 2.5, plan: null, scalePxPerM: 100 },
    ],
    generators: [{ id: 'g', type: 'gas', manufacturer: null, model: null, manualNotes: null, floorId: 'kg', posX: 0, posY: 0 }],
    manifolds: [{ id: 'm', name: 'Verteiler EG', circuitId: 'c1', floorId: 'eg', posX: 0, posY: 0 }],
    rooms: [room('near', 'eg'), room('far', 'eg'), room('afc', 'eg', 'afc'), room('none', 'eg')],
    pipeRuns: [
      // 10 m in the cellar (500 px at 50 px/m), up to the ground floor by elevation (2.6 m)
      run('r0', { fromGeneratorId: 'g', toManifoldId: 'm', floorId: 'kg', path: [[0, 0], [300, 0], [300, 200]] }),
      run('r1', { fromManifoldId: 'm', toRoomId: 'near', estimatedLengthM: 2 }),
      run('r2', { fromManifoldId: 'm', toRoomId: 'far', floorId: 'eg', path: [[0, 0], [1200, 0]] }),
      run('r3', { fromManifoldId: 'm', toRoomId: 'afc', estimatedLengthM: 3 }),
    ],
  };
}

describe('plan geometry', () => {
  it('measures lines and outlines', () => {
    expect(polylineLengthPx([[0, 0], [3, 4], [3, 10]])).toBe(11);
    expect(polygonAreaPx([[0, 0], [10, 0], [10, 5], [0, 5]])).toBe(50);
    expect(polygonCentroid([[0, 0], [10, 0], [10, 5], [0, 5]])).toEqual([5, 2.5]);
    expect(polygonCentroid([[0, 0], [4, 0]])).toEqual([2, 0]);
  });

  it('derives the scale from a reference line', () => {
    expect(scaleFromReference([0, 0], [300, 400], 5)).toBe(100);
    expect(scaleFromReference([0, 0], [300, 400], 0)).toBeNull();
    expect(scaleFromReference([1, 1], [1, 1], 2)).toBeNull();
  });
});

describe('pipe lengths (FR-01b)', () => {
  it('uses the traced path on a calibrated plan and the floor elevations', () => {
    const l = runLength(house(), house().pipeRuns[0]!);
    expect(l).toMatchObject({ horizontalM: 10, horizontalSource: 'path', verticalSource: 'floors' });
    expect(l.verticalM).toBeCloseTo(2.6);
    expect(l.totalM).toBeCloseTo(12.6);
  });

  it('falls back to the estimate, and an entered rise wins over the floors', () => {
    const h = house();
    h.floors[0]!.scalePxPerM = null;
    const r = { ...h.pipeRuns[0]!, estimatedLengthM: 7, verticalM: -3 };
    expect(runLength(h, r)).toMatchObject({ horizontalM: 7, horizontalSource: 'estimate', verticalM: 3, verticalSource: 'entered', totalM: 10 });
    expect(runLength(h, { ...r, estimatedLengthM: null }).totalM).toBeNull();
  });

  it('adds up the runs from the heat generator to a room', () => {
    const s = roomSupply(house(), 'far');
    expect(s.runIds).toEqual(['r2', 'r0']);
    expect(s.complete).toBe(true);
    expect(s.lengthM).toBeCloseTo(24.6);
    expect(roomSupply(house(), 'none')).toMatchObject({ lengthM: null, complete: false, runIds: [] });
  });

  it('marks a chain that does not reach the generator as incomplete, and survives loops', () => {
    const h = house();
    h.pipeRuns[0] = run('r0', { fromManifoldId: 'm', toManifoldId: 'm', estimatedLengthM: 1 });
    const s = roomSupply(h, 'near');
    expect(s.complete).toBe(false);
    expect(s.runIds).toEqual(['r1', 'r0']);
    expect(s.lengthM).toBe(3);
  });

  it('ranks rooms of a circuit; AFC rooms are left out of the ranking', () => {
    const rows = circuitLengthRows(house(), 'c1');
    expect(rows.map((r) => [r.roomId, r.hint])).toEqual([
      ['near', 'short'],
      ['afc', 'afc'],
      ['far', 'long'],
      ['none', null],
    ]);
  });
});
