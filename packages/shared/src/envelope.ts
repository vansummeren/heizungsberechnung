// D-42: simplified heat load estimate from the building envelope, and the check
// against the yearly energy consumption. Always an estimate, never EN 12831 / SIA 384/2:
// no solar or internal gains, flat thermal bridges, steady state.

import type { EnergyCarrier, SurfaceType } from './index.js';
import type { ConsumptionSettings, Floor, HouseDetail, Room, RoomSurface } from './api.js';
import { DEFAULT_STOREY_HEIGHT_M } from './floors.js';
import { polygonAreaPx } from './network.js';

/** Defaults of a new house (also the database defaults, migration 006). */
export const ENVELOPE_DEFAULTS = {
  airChangeRate: 0.5,
  thermalBridgeWM2K: 0.1,
  tempUnheatedC: 10,
  tempCellarC: 10,
  tempGroundC: 10,
  hotWaterShare: 0.15,
  fullLoadHours: 2000,
} as const;

/** Heat capacity of air per volume, Wh/(m³·K): 1.2 kg/m³ × 1005 J/(kg·K) / 3600. */
export const AIR_HEAT_CAPACITY = 0.34;
/** Deviation between envelope and consumption estimate above which a hint is shown. */
export const LOAD_DEVIATION = 0.3;

// ------------------------------------------------------------------ catalogue

/** Thermal conductivities λ in W/(m·K), design values. */
export const MATERIALS = {
  plaster: { lambda: 1.0, source: 'DIN 4108-4, Kalkzementmörtel' },
  solidBrick: { lambda: 0.81, source: 'DIN 4108-4, Vollziegel 1800 kg/m³' },
  concrete: { lambda: 2.3, source: 'EN ISO 10456, Stahlbeton (1 % Bewehrung)' },
  screed: { lambda: 1.4, source: 'DIN 4108-4, Zementestrich' },
  mineralWool: { lambda: 0.035, source: 'Wärmeleitstufe 035 (Produktangabe)' },
  eps: { lambda: 0.035, source: 'Wärmeleitstufe 035 (Produktangabe)' },
} as const;
export type Material = keyof typeof MATERIALS;

export type ConstructionGroup = 'wall' | 'ceiling' | 'floor' | 'window';

interface Layer {
  material: Material;
  thicknessM: number;
}

export interface Construction {
  key: string;
  group: ConstructionGroup;
  /** U in W/(m²·K), rounded to 0.01. */
  u: number;
  /** Where the value comes from (D-42: no entry without one). */
  source: string;
  /** Present when U is calculated from layers (EN ISO 6946). */
  layers?: Layer[];
}

/** Surface resistances in m²K/W, EN ISO 6946: horizontal, upward and downward heat flow. */
const RESISTANCE = { wall: [0.13, 0.04], ceiling: [0.1, 0.04], floor: [0.17, 0.17] } as const;
const LAYER_SOURCE = 'Berechnet nach EN ISO 6946';

function layered(key: string, group: 'wall' | 'ceiling' | 'floor', layers: [Material, number][]): Construction {
  const [rsi, rse] = RESISTANCE[group];
  const r = rsi + rse + layers.reduce((sum, [m, d]) => sum + d / MATERIALS[m].lambda, 0);
  return {
    key,
    group,
    u: Math.round((1 / r) * 100) / 100,
    source: `${LAYER_SOURCE}; λ: ${[...new Set(layers.map(([m]) => MATERIALS[m].source))].join('; ')}`,
    layers: layers.map(([material, thicknessM]) => ({ material, thicknessM })),
  };
}

const MUKEN = 'MuKEn 2014, Grenzwert Einzelbauteil';
const GLASS = 'Richtwert Ug nach EN 673, nur Glas (Rahmen nicht berücksichtigt); genauer ist das Uw des Fensters';

/** Typical constructions with a rough U-value and its source (D-42). Values from an energy certificate are better. */
export const CONSTRUCTIONS: Construction[] = [
  layered('wall_brick_30', 'wall', [['plaster', 0.015], ['solidBrick', 0.3], ['plaster', 0.015]]),
  layered('wall_concrete_20', 'wall', [['plaster', 0.015], ['concrete', 0.2], ['plaster', 0.015]]),
  layered('wall_brick_30_ins12', 'wall', [['plaster', 0.015], ['solidBrick', 0.3], ['mineralWool', 0.12], ['plaster', 0.015]]),
  layered('wall_brick_30_ins20', 'wall', [['plaster', 0.015], ['solidBrick', 0.3], ['mineralWool', 0.2], ['plaster', 0.015]]),
  { key: 'wall_limit', group: 'wall', u: 0.17, source: `${MUKEN} gegen Aussenklima` },
  layered('ceiling_concrete_20', 'ceiling', [['plaster', 0.015], ['concrete', 0.2]]),
  layered('ceiling_concrete_20_ins10', 'ceiling', [['plaster', 0.015], ['concrete', 0.2], ['mineralWool', 0.1]]),
  layered('ceiling_concrete_20_ins20', 'ceiling', [['plaster', 0.015], ['concrete', 0.2], ['mineralWool', 0.2]]),
  { key: 'ceiling_limit', group: 'ceiling', u: 0.17, source: `${MUKEN} gegen Aussenklima` },
  layered('floor_concrete_20', 'floor', [['screed', 0.06], ['concrete', 0.2]]),
  layered('floor_concrete_20_ins8', 'floor', [['screed', 0.06], ['eps', 0.08], ['concrete', 0.2]]),
  { key: 'floor_limit', group: 'floor', u: 0.25, source: `${MUKEN} gegen unbeheizte Räume oder Erdreich` },
  { key: 'window_single', group: 'window', u: 5.8, source: GLASS },
  { key: 'window_double', group: 'window', u: 2.8, source: GLASS },
  { key: 'window_double_lowe', group: 'window', u: 1.1, source: GLASS },
  { key: 'window_triple', group: 'window', u: 0.6, source: GLASS },
  { key: 'window_limit', group: 'window', u: 1.0, source: `${MUKEN} (Fenster, Uw)` },
];

const BY_KEY = new Map(CONSTRUCTIONS.map((c) => [c.key, c]));
export const construction = (key: string | null | undefined): Construction | undefined => (key ? BY_KEY.get(key) : undefined);

/** Catalogue group offered for a surface kind; doors have no entries and need their own U. */
export function constructionGroup(kind: SurfaceType): ConstructionGroup | null {
  return kind === 'door' ? null : kind;
}

/** Heating value (kWh per unit) and default efficiency per carrier, with their source. */
export const CARRIERS: Record<EnergyCarrier, { unit: string; heatingValueKwh: number; efficiency: number; source: string }> = {
  oil: { unit: 'l', heatingValueKwh: 10, efficiency: 0.9, source: 'Heizöl EL: Heizwert ≥ 42,6 MJ/kg (DIN 51603-1) bei 0,84 kg/l ≈ 10 kWh/l' },
  gas: { unit: 'm³', heatingValueKwh: 10, efficiency: 0.9, source: 'Erdgas: Richtwert; massgebend ist der Heizwert auf der Gasrechnung' },
  pellets: { unit: 'kg', heatingValueKwh: 4.8, efficiency: 0.85, source: 'Holzpellets: Heizwert ≥ 4,6 kWh/kg (EN ISO 17225-2), typisch 4,8' },
  electricity: { unit: 'kWh', heatingValueKwh: 1, efficiency: 3, source: 'Strom: Wärme = Strom × Jahresarbeitszahl der Wärmepumpe' },
};

// ------------------------------------------------------------------ geometry

/** Outline of a room in metres: edge lengths and area; null without outline or calibrated plan. */
export function roomOutline(room: Pick<Room, 'polygon' | 'floorId'>, floors: readonly Floor[]): { edgesM: number[]; areaM2: number } | null {
  const floor = floors.find((f) => f.id === room.floorId);
  const scale = floor?.scalePxPerM;
  if (!room.polygon || room.polygon.length < 3 || !scale) return null;
  const p = room.polygon;
  const edgesM = p.map(([x1, y1], i) => {
    const [x2, y2] = p[(i + 1) % p.length]!;
    return Math.hypot(x2 - x1, y2 - y1) / scale;
  });
  return { edgesM, areaM2: polygonAreaPx(p) / (scale * scale) };
}

/** Clear room height for walls from the outline: the storey's, else 2.5 m. */
export function wallHeightM(room: Pick<Room, 'floorId'>, floors: readonly Floor[]): number {
  return floors.find((f) => f.id === room.floorId)?.heightM ?? DEFAULT_STOREY_HEIGHT_M;
}

// ------------------------------------------------------------------ estimate

export type SurfaceIssue = 'area' | 'u' | 'review';

export interface SurfaceResult {
  id: string;
  /** Gross area; for a wall including its windows and doors. */
  areaM2: number | null;
  /** Area that counts: gross minus openings. */
  netAreaM2: number | null;
  u: number | null;
  /** Temperature behind it; null means the design outdoor temperature. */
  behindC: number | null;
  /** Share in H (W/K) for surfaces against outdoor temperature. */
  hWK: number;
  /** Loss in W to zones with a fixed temperature (independent of the outdoor temperature). */
  zoneW: number;
  issues: SurfaceIssue[];
}

export interface RoomEstimate {
  roomId: string;
  floorAreaM2: number | null;
  volumeM3: number | null;
  airChangeRate: number;
  /** Transmission (with thermal bridges) and ventilation against outdoor temperature, W/K. */
  hTransWK: number;
  hVentWK: number;
  zoneW: number;
  /** Null until the design outdoor temperature is entered. */
  loadW: number | null;
  wPerM2: number | null;
  surfaces: SurfaceResult[];
  /** Some surface that counts lacks an area or U-value and is left out, or the volume is unknown (no ventilation loss). */
  incomplete: boolean;
}

export interface HouseEstimate {
  rooms: RoomEstimate[];
  hWK: number;
  zoneW: number;
  loadW: number | null;
  floorAreaM2: number;
}

type EstimateHouse = Pick<HouseDetail, 'rooms' | 'floors' | 'surfaces' | 'envelope'>;

export function roomEstimate(house: EstimateHouse, room: Room): RoomEstimate {
  const env = house.envelope;
  const outline = roomOutline(room, house.floors);
  const height = wallHeightM(room, house.floors);
  const own = house.surfaces.filter((s) => s.roomId === room.id);

  const grossArea = (s: RoomSurface): number | null => {
    if (s.areaM2 != null) return s.areaM2;
    if (!outline) return null;
    if (s.kind === 'wall' && s.edgeIndex != null) {
      const e = outline.edgesM[s.edgeIndex];
      return e == null ? null : e * height;
    }
    if (s.kind === 'floor' || s.kind === 'ceiling') return outline.areaM2;
    return null;
  };
  const behind = (s: RoomSurface): number | null => {
    const adj = s.parentId ? own.find((p) => p.id === s.parentId)?.adjacency : s.adjacency;
    switch (adj) {
      case 'heated_room':
        return house.rooms.find((r) => r.id === s.adjacentRoomId)?.targetTempC ?? room.targetTempC;
      case 'unheated_room':
        return env.tempUnheatedC;
      case 'cellar':
        return env.tempCellarC;
      case 'ground':
        return env.tempGroundC;
      case 'cold_attic':
        return env.tempAtticC;
      default:
        return null; // outside air
    }
  };
  const bridged = (s: RoomSurface) => {
    const adj = s.parentId ? own.find((p) => p.id === s.parentId)?.adjacency : s.adjacency;
    return adj === 'outside' || adj === 'ground';
  };

  const surfaces = own.map((s): SurfaceResult => {
    const areaM2 = grossArea(s);
    const openings = own.filter((o) => o.parentId === s.id).reduce((sum, o) => sum + (o.areaM2 ?? 0), 0);
    const netAreaM2 = areaM2 == null ? null : Math.max(0, areaM2 - openings);
    const u = s.uValue ?? construction(s.construction)?.u ?? null;
    const behindC = behind(s);
    // Against a zone at the room's own temperature nothing flows: area and U do not matter.
    const counts = behindC == null || behindC !== room.targetTempC;
    const issues: SurfaceIssue[] = [];
    if (counts && netAreaM2 == null) issues.push('area');
    if (counts && u == null) issues.push('u');
    if (s.needsReview) issues.push('review');
    let hWK = 0;
    let zoneW = 0;
    if (netAreaM2 != null && u != null) {
      const ua = (u + (bridged(s) ? env.thermalBridgeWM2K : 0)) * netAreaM2;
      if (behindC == null) hWK = ua;
      else zoneW = ua * (room.targetTempC - behindC);
    }
    return { id: s.id, areaM2, netAreaM2, u, behindC, hWK, zoneW, issues };
  });

  const floorSurfaces = surfaces.filter((r) => own.find((s) => s.id === r.id)?.kind === 'floor' && r.netAreaM2 != null);
  const floorAreaM2 = outline?.areaM2 ?? (floorSurfaces.length ? floorSurfaces.reduce((a, r) => a + r.netAreaM2!, 0) : null);
  const volumeM3 = room.volumeM3 ?? (outline ? outline.areaM2 * height : null);
  const airChangeRate = room.airChangeRate ?? env.airChangeRate;
  const hTransWK = surfaces.reduce((a, r) => a + r.hWK, 0);
  const hVentWK = volumeM3 == null ? 0 : AIR_HEAT_CAPACITY * airChangeRate * volumeM3;
  const zoneW = surfaces.reduce((a, r) => a + r.zoneW, 0);
  const loadW = env.designOutdoorC == null ? null : (hTransWK + hVentWK) * (room.targetTempC - env.designOutdoorC) + zoneW;
  return {
    roomId: room.id,
    floorAreaM2,
    volumeM3,
    airChangeRate,
    hTransWK,
    hVentWK,
    zoneW,
    loadW,
    wPerM2: loadW != null && floorAreaM2 ? loadW / floorAreaM2 : null,
    surfaces,
    incomplete: volumeM3 == null || surfaces.some((r) => r.issues.includes('area') || r.issues.includes('u')),
  };
}

/** Rooms with at least one surface or a volume; the house total over them. */
export function houseEstimate(house: EstimateHouse): HouseEstimate {
  const rooms = house.rooms
    .filter((r) => house.surfaces.some((s) => s.roomId === r.id))
    .map((r) => roomEstimate(house, r));
  const loadW = house.envelope.designOutdoorC == null ? null : rooms.reduce((a, r) => a + (r.loadW ?? 0), 0);
  return {
    rooms,
    hWK: rooms.reduce((a, r) => a + r.hTransWK + r.hVentWK, 0),
    zoneW: rooms.reduce((a, r) => a + r.zoneW, 0),
    loadW,
    floorAreaM2: rooms.reduce((a, r) => a + (r.floorAreaM2 ?? 0), 0),
  };
}

export interface ConsumptionEstimate {
  /** Mean yearly amount in the carrier's unit. */
  meanAmount: number;
  /** Useful heat for space heating per year, kWh. */
  spaceHeatKwh: number;
  loadW: number;
}

/** Heat load from the yearly consumption; null without carrier or years (D-42). */
export function consumptionEstimate(c: ConsumptionSettings): ConsumptionEstimate | null {
  if (!c.energyCarrier || c.years.length === 0 || c.fullLoadHours <= 0) return null;
  const d = CARRIERS[c.energyCarrier];
  const meanAmount = c.years.reduce((a, y) => a + y.amount, 0) / c.years.length;
  const spaceHeatKwh = meanAmount * (c.heatingValueKwh ?? d.heatingValueKwh) * (c.efficiency ?? d.efficiency) * (1 - c.hotWaterShare);
  return { meanAmount, spaceHeatKwh, loadW: (spaceHeatKwh * 1000) / c.fullLoadHours };
}

/** Ratio of the envelope sum to the consumption figure; `deviates` above ±30 %. */
export function compareLoads(envelopeW: number | null, consumptionW: number | null): { ratio: number; deviates: boolean } | null {
  if (envelopeW == null || consumptionW == null || consumptionW <= 0) return null;
  const ratio = envelopeW / consumptionW;
  return { ratio, deviates: Math.abs(ratio - 1) > LOAD_DEVIATION };
}
