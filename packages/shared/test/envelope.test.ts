import { describe, expect, it } from 'vitest';
import {
  AIR_HEAT_CAPACITY,
  CONSTRUCTIONS,
  ENVELOPE_DEFAULTS,
  compareLoads,
  construction,
  constructionGroup,
  consumptionEstimate,
  houseEstimate,
  roomEstimate,
  roomOutline,
  type EnvelopeSettings,
  type Floor,
  type Room,
  type RoomSurface,
} from '../src/index.js';

const floor: Floor = { id: 'eg', label: 'EG', level: 0, elevationM: 0, heightM: 2.5, plan: null, scalePxPerM: 100 };
const room = (id: string, p: Partial<Room> = {}): Room => ({
  id,
  circuitId: null,
  floorLabel: 'EG',
  floorId: 'eg',
  posX: null,
  posY: null,
  // 4 m × 5 m at 100 px/m
  polygon: [[0, 0], [400, 0], [400, 500], [0, 500]],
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
let n = 0;
const surface = (p: Partial<RoomSurface>): RoomSurface => ({
  id: `s${++n}`,
  roomId: 'r1',
  kind: 'wall',
  parentId: null,
  edgeIndex: null,
  areaM2: null,
  construction: null,
  uValue: null,
  adjacency: 'outside',
  adjacentRoomId: null,
  needsReview: false,
  sortOrder: 0,
  ...p,
});
const settings = (p: Partial<EnvelopeSettings> = {}): EnvelopeSettings => ({
  designOutdoorC: null,
  airChangeRate: ENVELOPE_DEFAULTS.airChangeRate,
  thermalBridgeWM2K: 0,
  tempUnheatedC: 10,
  tempCellarC: 10,
  tempGroundC: 10,
  tempAtticC: null,
  ...p,
});

describe('catalogue', () => {
  it('calculates layered U-values after EN ISO 6946 and names a source for every entry', () => {
    // 1 / (0.13 + 0.015/1.0 + 0.30/0.81 + 0.015/1.0 + 0.04)
    expect(construction('wall_brick_30')!.u).toBe(1.75);
    expect(construction('wall_brick_30_ins12')!.u).toBe(0.25);
    expect(construction('wall_brick_30')!.source).toContain('EN ISO 6946');
    for (const c of CONSTRUCTIONS) expect(c.source.length).toBeGreaterThan(10);
    expect(construction('nope')).toBeUndefined();
    expect(construction(null)).toBeUndefined();
  });

  it('offers no catalogue for doors', () => {
    expect(constructionGroup('door')).toBeNull();
    expect(constructionGroup('window')).toBe('window');
  });
});

describe('geometry', () => {
  it('measures the outline on a calibrated plan only', () => {
    expect(roomOutline(room('r1'), [floor])).toEqual({ edgesM: [4, 5, 4, 5], areaM2: 20 });
    expect(roomOutline(room('r1'), [{ ...floor, scalePxPerM: null }])).toBeNull();
    expect(roomOutline(room('r1', { polygon: null }), [floor])).toBeNull();
  });
});

describe('room estimate', () => {
  it('sums walls from the outline, subtracts windows and adds ventilation', () => {
    const wall = surface({ edgeIndex: 0, uValue: 0.5 }); // 4 m × 2.5 m = 10 m²
    const house = {
      rooms: [room('r1')],
      floors: [floor],
      envelope: settings({ designOutdoorC: -8 }),
      surfaces: [
        wall,
        surface({ kind: 'window', parentId: wall.id, adjacency: null, areaM2: 2, construction: 'window_limit' }),
        surface({ kind: 'floor', adjacency: 'cellar', uValue: 1 }), // 20 m² from the outline
      ],
    };
    const r = roomEstimate(house, house.rooms[0]!);
    // wall 8 m² × 0.5 + window 2 m² × 1.0
    expect(r.hTransWK).toBeCloseTo(6);
    // 20 m² × 2.5 m × 0.5 /h × 0.34
    expect(r.volumeM3).toBe(50);
    expect(r.hVentWK).toBeCloseTo(AIR_HEAT_CAPACITY * 0.5 * 50);
    // floor to the 10 °C cellar: 20 m² × 1 × (20 − 10)
    expect(r.zoneW).toBeCloseTo(200);
    expect(r.loadW).toBeCloseTo((6 + 8.5) * 28 + 200);
    expect(r.wPerM2).toBeCloseTo(r.loadW! / 20);
    expect(r.surfaces.find((s) => s.id === wall.id)).toMatchObject({ areaM2: 10, netAreaM2: 8 });
    expect(r.incomplete).toBe(false);
  });

  it('shows H without the design temperature, and adds thermal bridges only to outside and ground', () => {
    const house = {
      rooms: [room('r1')],
      floors: [floor],
      envelope: settings({ thermalBridgeWM2K: 0.1 }),
      surfaces: [
        surface({ areaM2: 10, uValue: 0.2 }),
        surface({ kind: 'floor', adjacency: 'ground', areaM2: 20, uValue: 0.4 }),
        surface({ adjacency: 'unheated_room', areaM2: 5, uValue: 1 }),
      ],
    };
    const r = roomEstimate(house, house.rooms[0]!);
    expect(r.loadW).toBeNull();
    expect(r.wPerM2).toBeNull();
    expect(r.hTransWK).toBeCloseTo(10 * 0.3);
    // ground: 20 × 0.5 × 10 K; unheated room: 5 × 1 × 10 K (no bridge)
    expect(r.zoneW).toBeCloseTo(100 + 50);
  });

  it('takes heated neighbours, the attic and the room overrides into account', () => {
    const cold = room('r2', { targetTempC: 16 });
    const house = {
      rooms: [room('r1', { volumeM3: 40, airChangeRate: 1 }), cold],
      floors: [floor],
      envelope: settings({ designOutdoorC: -10, tempAtticC: 0 }),
      surfaces: [
        surface({ adjacency: 'heated_room', adjacentRoomId: 'r2', areaM2: 10, uValue: 1 }),
        surface({ adjacency: 'heated_room', areaM2: 10, uValue: 1 }),
        surface({ kind: 'ceiling', adjacency: 'cold_attic', uValue: 0.2 }),
      ],
    };
    const r = roomEstimate(house, house.rooms[0]!);
    expect(r.airChangeRate).toBe(1);
    expect(r.hVentWK).toBeCloseTo(AIR_HEAT_CAPACITY * 40);
    // neighbour at 16 °C: 10 × 4 K; unnamed heated neighbour: 0; attic at 0 °C: 20 m² × 0.2 × 20 K
    expect(r.zoneW).toBeCloseTo(40 + 80);
  });

  it('leaves out surfaces without area or U-value and flags them', () => {
    const house = {
      rooms: [room('r1', { polygon: null })],
      floors: [floor],
      envelope: settings({ designOutdoorC: -8 }),
      surfaces: [
        surface({ edgeIndex: 0, uValue: 1 }),
        surface({ areaM2: 4, construction: null }),
        surface({ kind: 'floor', areaM2: 12, uValue: 1, adjacency: 'cellar', needsReview: true }),
      ],
    };
    const r = roomEstimate(house, house.rooms[0]!);
    expect(r.surfaces.map((s) => s.issues)).toEqual([['area'], ['u'], ['review']]);
    expect(r.incomplete).toBe(true);
    expect(r.hTransWK).toBe(0);
    expect(r.volumeM3).toBeNull();
    expect(r.floorAreaM2).toBe(12);
  });

  it('does not ask for area or U-value where nothing flows, but for the volume', () => {
    const house = {
      rooms: [room('r1', { polygon: null }), room('r2', { targetTempC: 16 })],
      floors: [floor],
      envelope: settings(),
      surfaces: [
        surface({ adjacency: 'heated_room' }),
        surface({ adjacency: 'heated_room', adjacentRoomId: 'r2' }),
      ],
    };
    const r = roomEstimate(house, house.rooms[0]!);
    expect(r.surfaces.map((s) => s.issues)).toEqual([[], ['area', 'u']]);
    const same = roomEstimate({ ...house, surfaces: [surface({ adjacency: 'heated_room' })] }, house.rooms[0]!);
    // No outline and no volume: the ventilation loss is missing
    expect(same.volumeM3).toBeNull();
    expect(same.incomplete).toBe(true);
    expect(roomEstimate({ ...house, surfaces: [surface({ adjacency: 'heated_room' })] }, { ...house.rooms[0]!, volumeM3: 30 }).incomplete).toBe(false);
  });

  it('marks a wall whose edge is gone as without area', () => {
    const house = { rooms: [room('r1')], floors: [floor], envelope: settings(), surfaces: [surface({ edgeIndex: 9, uValue: 1 })] };
    expect(roomEstimate(house, house.rooms[0]!).surfaces[0]!.areaM2).toBeNull();
  });
});

describe('house estimate', () => {
  it('sums the rooms that have surfaces', () => {
    const house = {
      rooms: [room('r1'), room('r2')],
      floors: [floor],
      envelope: settings({ designOutdoorC: -8 }),
      surfaces: [surface({ roomId: 'r1', areaM2: 10, uValue: 1 })],
    };
    const h = houseEstimate(house);
    expect(h.rooms.map((r) => r.roomId)).toEqual(['r1']);
    expect(h.floorAreaM2).toBe(20);
    expect(h.loadW).toBeCloseTo(h.rooms[0]!.loadW!);
    expect(houseEstimate({ ...house, envelope: settings() }).loadW).toBeNull();
  });
});

describe('consumption check', () => {
  const base = { energyCarrier: 'oil' as const, heatingValueKwh: null, efficiency: null, hotWaterShare: 0.15, fullLoadHours: 2000 };

  it('turns the mean yearly consumption into a load', () => {
    const c = consumptionEstimate({ ...base, years: [{ year: 2023, amount: 2000 }, { year: 2024, amount: 2400 }] })!;
    expect(c.meanAmount).toBe(2200);
    // 2200 l × 10 kWh/l × 0.9 × 0.85
    expect(c.spaceHeatKwh).toBeCloseTo(16830);
    expect(c.loadW).toBeCloseTo(8415);
  });

  it('uses entered values over the carrier defaults, and the COP for electricity', () => {
    const c = consumptionEstimate({ ...base, energyCarrier: 'electricity', efficiency: 4, hotWaterShare: 0, years: [{ year: 2024, amount: 5000 }] })!;
    expect(c.spaceHeatKwh).toBe(20000);
    expect(consumptionEstimate({ ...base, heatingValueKwh: 9, efficiency: 1, hotWaterShare: 0, years: [{ year: 2024, amount: 100 }] })!.spaceHeatKwh).toBe(900);
  });

  it('needs a carrier and at least one year', () => {
    expect(consumptionEstimate({ ...base, years: [] })).toBeNull();
    expect(consumptionEstimate({ ...base, energyCarrier: null, years: [{ year: 2024, amount: 1 }] })).toBeNull();
  });

  it('flags a deviation of more than 30 %', () => {
    expect(compareLoads(10000, 8000)).toEqual({ ratio: 1.25, deviates: false });
    expect(compareLoads(14000, 10000)!.deviates).toBe(true);
    expect(compareLoads(null, 1000)).toBeNull();
    expect(compareLoads(1000, 0)).toBeNull();
  });
});
