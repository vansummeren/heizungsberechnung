// JSON shapes of the REST API (/api/v1). Dates travel as ISO strings.
import type {
  Adjacency,
  ChangeParameter,
  ChangeReason,
  ChangeTargetType,
  CircuitStatus,
  EmitterType,
  EnergyCarrier,
  Feedback,
  GeneratorType,
  HouseRole,
  InsulationGrade,
  ProcessStatus,
  SupplyLevel,
  SurfaceType,
  ValveType,
} from './index.js';
import type { ProcessEvaluation } from './engine/recommend.js';

/** Turns Date fields into ISO strings, as JSON.stringify does. */
export type Serialized<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Serialized<U>[]
    : T extends object
      ? { [K in keyof T]: Serialized<T[K]> }
      : T;

/** owner/editor/viewer on the house, or editor/viewer through a process share. */
export type AccessRole = HouseRole;

export interface HouseSummary {
  id: string;
  name: string;
  insulationGrade: InsulationGrade | null;
  role: AccessRole;
  activeProcessId: string | null;
}

/** A point on a floor plan, in pixels of the stored plan image (x to the right, y down). */
export type PlanPoint = [number, number];

/** Where something sits on a floor plan (FR-01b). */
export interface Placement {
  floorId: string | null;
  posX: number | null;
  posY: number | null;
}

export interface Generator extends Placement {
  id: string;
  type: GeneratorType;
  manufacturer: string | null;
  model: string | null;
  manualNotes: string | null;
}

/** Storey of a house; optionally with a plan image and its scale (FR-01b, D-37). */
export interface Floor {
  id: string;
  label: string;
  /** Storey number (D-37): ground floor 0, above positive, below negative; null for floors from before it existed. */
  level: number | null;
  /** Height of the floor level above the ground floor in metres, as entered; else derived from `level` (floorElevations). */
  elevationM: number | null;
  /** Storey height in metres (3D view). */
  heightM: number | null;
  plan: FloorPlan | null;
  /** Plan pixels per metre, from the reference line; null until calibrated. */
  scalePxPerM: number | null;
}

export interface FloorPlan {
  mimeType: string;
  widthPx: number;
  heightPx: number;
  /** PDF page the image was rendered from (D-11), null for an image upload. */
  pdfPage: number | null;
  uploadedAt: string;
}

/** Heizkreisverteiler / Unterverteilung. */
export interface Manifold extends Placement {
  id: string;
  name: string;
  circuitId: string | null;
}

/**
 * A pipe section of a circuit: from the heat generator or a manifold to a manifold or a
 * room (FR-01b). Its horizontal length comes from the traced path on a calibrated plan,
 * otherwise from the estimate typed in.
 */
export interface PipeRun {
  id: string;
  circuitId: string;
  fromGeneratorId: string | null;
  fromManifoldId: string | null;
  toManifoldId: string | null;
  toRoomId: string | null;
  diameterMm: number | null;
  /** Horizontal length estimated by hand; used when there is no path on a calibrated plan. */
  estimatedLengthM: number | null;
  /** Rise or drop between floors; null derives it from the floor elevations. */
  verticalM: number | null;
  /** Plan the path is drawn on. */
  floorId: string | null;
  path: PlanPoint[] | null;
}

export interface Circuit {
  id: string;
  generatorId: string | null;
  name: string;
  supplyLevel: SupplyLevel;
  slope: number | null;
  shift: number | null;
  shiftStep: number;
  slopeLabel: string | null;
  shiftLabel: string | null;
  minSupplyTempC: number | null;
  status: CircuitStatus;
  sortOrder: number;
  version: number;
}

export interface Emitter {
  id: string;
  roomId: string;
  name: string | null;
  type: EmitterType;
  valveType: ValveType;
  setting: number | null;
  scaleMax: number | null;
  flowLMin: number | null;
  version: number;
}

export interface Room extends Placement {
  id: string;
  circuitId: string | null;
  floorLabel: string | null;
  /** Outline traced on the floor plan, in plan pixels. */
  polygon: PlanPoint[] | null;
  name: string;
  targetTempC: number;
  volumeM3: number | null;
  /** Air changes per hour for the heat load estimate (D-42); null uses the house's. */
  airChangeRate: number | null;
  undersizedSuspect: boolean;
  undersizedNote: string | null;
  sortOrder: number;
  emitters: Emitter[];
}

/**
 * An envelope surface of a room (D-42). A wall may come from an edge of the room's
 * outline (`edgeIndex`), then its area follows the outline; floor and ceiling without
 * an area take the outline's. Windows and doors have a parent wall and its adjacency.
 */
export interface RoomSurface {
  id: string;
  roomId: string;
  kind: SurfaceType;
  parentId: string | null;
  edgeIndex: number | null;
  /** Entered area in m²; null takes it from the outline. */
  areaM2: number | null;
  /** Key in the U-value catalogue (CONSTRUCTIONS). */
  construction: string | null;
  /** Own U-value in W/m²K; wins over the construction's. */
  uValue: number | null;
  /** Null for windows and doors, which take their wall's. */
  adjacency: Adjacency | null;
  adjacentRoomId: string | null;
  /** The outline edge it came from is gone; the owner should check it. */
  needsReview: boolean;
  sortOrder: number;
}

/** House-wide assumptions of the heat load estimate (D-42). */
export interface EnvelopeSettings {
  /** Design outdoor temperature of the site; no default, the load is shown only once it is entered. */
  designOutdoorC: number | null;
  airChangeRate: number;
  /** Flat thermal bridge surcharge on surfaces to outside air or ground. */
  thermalBridgeWM2K: number;
  tempUnheatedC: number;
  tempCellarC: number;
  tempGroundC: number;
  /** Null: the cold attic counts at the design outdoor temperature. */
  tempAtticC: number | null;
}

export interface ConsumptionYear {
  year: number;
  /** In the carrier's unit: l, m³, kg or kWh. */
  amount: number;
}

/** Inputs of the consumption check (D-42); null values use the carrier's defaults. */
export interface ConsumptionSettings {
  energyCarrier: EnergyCarrier | null;
  /** kWh per unit of the carrier. */
  heatingValueKwh: number | null;
  /** Heating efficiency, or the annual COP for electricity (heat pump). */
  efficiency: number | null;
  hotWaterShare: number;
  fullLoadHours: number;
  years: ConsumptionYear[];
}

export interface ProcessSummary {
  id: string;
  name: string;
  status: ProcessStatus;
  settlingDays: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  thermostatsOpenedAt: string | null;
}

export interface HouseDetail {
  id: string;
  name: string;
  insulationGrade: InsulationGrade | null;
  role: AccessRole;
  generators: Generator[];
  circuits: Circuit[];
  rooms: Room[];
  processes: ProcessSummary[];
  floors: Floor[];
  manifolds: Manifold[];
  pipeRuns: PipeRun[];
  surfaces: RoomSurface[];
  envelope: EnvelopeSettings;
  consumption: ConsumptionSettings;
}

/** Latest room feedback the person may see, for the 3D view (FR-01d). */
export interface RoomStatus {
  roomId: string;
  feedback: Feedback | null;
  at: string | null;
  undersizedSuspect: boolean;
}

export interface OutdoorReadingDto {
  id: string;
  tempC: number;
  recordedAt: string;
}

export interface ChangeLogEntry {
  id: string;
  targetType: ChangeTargetType;
  targetId: string;
  parameter: ChangeParameter;
  oldValue: number | null;
  newValue: number | null;
  outdoorTempC: number | null;
  note: string | null;
  reason: ChangeReason;
  rollbackOf: string | null;
  rolledBack: boolean;
  gateOverride: boolean;
  stable: boolean;
  stableAt: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface ObservationDto {
  id: string;
  roomId: string;
  outdoorTempC: number | null;
  feedback: Feedback;
  measuredTempC: number | null;
  valvesOpen: boolean;
  note: string | null;
  createdAt: string;
}

/** Everything the process screen needs, in one response (also the offline cache unit). */
export interface ProcessState {
  process: ProcessSummary;
  house: HouseDetail;
  readings: OutdoorReadingDto[];
  changes: ChangeLogEntry[];
  observations: ObservationDto[];
  evaluation: Serialized<ProcessEvaluation>;
}

// ---------------------------------------------------------------- request bodies

export interface NewChange {
  id: string;
  targetType: ChangeTargetType;
  targetId: string;
  parameter: ChangeParameter;
  newValue: number;
  reason: Exclude<ChangeReason, 'rollback'>;
  note?: string | null;
  gateOverride?: boolean;
  /** Version the client saw; a mismatch answers 409 conflict (offline edits). */
  expectedVersion?: number;
  createdAt?: string;
}

export interface NewObservation {
  id: string;
  roomId: string;
  feedback: Feedback;
  valvesOpen: boolean;
  measuredTempC?: number | null;
  note?: string | null;
  createdAt?: string;
}

export interface NewReading {
  id: string;
  tempC: number;
  recordedAt?: string;
}


// ---------------------------------------------------------------- sharing (D-33)

/** A person with access to a house, directly or through a share of one of its processes. */
export interface Member {
  userId: string;
  displayName: string | null;
  email: string | null;
  role: HouseRole;
  /** Null for a house membership; the shared process otherwise. */
  processId: string | null;
  processName: string | null;
  isMe: boolean;
}

export interface InviteSummary {
  id: string;
  role: HouseRole;
  processId: string | null;
  processName: string | null;
  uses: number;
  maxUses: number;
  expiresAt: string;
  createdByName: string | null;
}

export interface Sharing {
  members: Member[];
  /** Open invites (not used up, not expired); owners only, empty for everyone else. */
  invites: InviteSummary[];
}

export interface NewInvite {
  role: Exclude<HouseRole, 'owner'>;
  /** Share one process instead of the whole house. */
  processId?: string | null;
  maxUses?: number;
  expiresInDays?: number;
}

/** Answer to creating an invite: the link is shown once; only its hash is stored. */
export interface CreatedInvite {
  invite: InviteSummary;
  url: string;
}

/** What the invited person sees before accepting. */
export interface InvitePreview {
  houseName: string;
  processName: string | null;
  role: HouseRole;
  invitedByName: string | null;
  expiresAt: string;
  /** usable, or why not */
  status: 'valid' | 'expired' | 'used_up';
  /** The person already has at least this access. */
  alreadyMember: boolean;
}

export interface AcceptedInvite {
  houseId: string;
  processId: string | null;
}

// ---------------------------------------------------------------- due list (D-12, D-34)

export type DueKind =
  /** Phase 2 checklist still open. */
  | 'open_thermostats'
  /** No current outdoor reading; recommendations need one. */
  | 'record_outdoor'
  /** Rooms without valid feedback. */
  | 'give_feedback'
  /** A recommendation is ready to be applied. */
  | 'apply'
  /** Every room perfect: the process can be completed. */
  | 'complete'
  /** Settling period running; something becomes due at `at`. */
  | 'wait'
  /** Too warm outside to tune (weather gate blocked). */
  | 'too_warm';

export interface DueItem {
  processId: string;
  processName: string;
  houseId: string;
  houseName: string;
  kind: DueKind;
  /** give_feedback: number of rooms without valid feedback. */
  rooms: number | null;
  /** When it is or becomes due (ISO). */
  at: string;
}

// ---------------------------------------------------------------- data export (D-36)

/** Outdoor temperatures at which the exported curve is evaluated. */
export const EXPORT_OUTDOOR_TEMPS = [-10, -5, 0, 5, 10] as const;

/**
 * Everything recorded about a house, for a heating engineer or a later replacement of
 * the heat generator. Self-describing (format and version), plain values, no ids of
 * other systems; ids are kept so rows can be related.
 */
export interface HouseExport {
  format: 'heizungsabgleich-export';
  version: 1;
  exportedAt: string;
  house: { name: string; insulationGrade: InsulationGrade | null };
  generators: Omit<Generator, 'id' | keyof Placement>[];
  /** FR-01b; empty when the optional plan module is not used. */
  floors: { label: string; level: number | null; elevationM: number | null; heightM: number | null; hasPlan: boolean; calibrated: boolean }[];
  manifolds: { name: string; circuitName: string | null; floor: string | null }[];
  pipeRuns: {
    circuitName: string;
    /** name is null for the heat generator */
    from: { kind: 'generator' | 'manifold'; name: string | null };
    to: { kind: 'manifold' | 'room'; name: string };
    diameterMm: number | null;
    horizontalM: number | null;
    verticalM: number;
    totalM: number | null;
  }[];
  circuits: {
    id: string;
    name: string;
    supplyLevel: SupplyLevel;
    slope: number | null;
    shift: number | null;
    slopeLabel: string | null;
    shiftLabel: string | null;
    /** As read on the controller, if entered. */
    minSupplyTempC: number | null;
    status: CircuitStatus;
    /** Estimated supply temperature of the current curve (D-03), per outdoor temperature. */
    supplyTempC: { outdoorC: number; supplyC: number }[];
  }[];
  rooms: {
    id: string;
    name: string;
    floor: string | null;
    circuitId: string | null;
    circuitName: string | null;
    targetTempC: number;
    volumeM3: number | null;
    undersizedSuspect: boolean;
    undersizedNote: string | null;
    lastFeedback: { feedback: Feedback; at: string } | null;
    /** Pipe length from the heat generator (one way), when pipe runs are recorded. */
    supplyLengthM: number | null;
    emitters: Omit<Emitter, 'id' | 'roomId' | 'version'>[];
    /** D-42; null when no envelope surface is recorded for the room. */
    envelope: {
      floorAreaM2: number | null;
      airChangeRate: number;
      /** W/K against the design outdoor temperature (transmission incl. thermal bridges, ventilation). */
      hWK: number;
      /** W to zones with a fixed temperature. */
      zoneW: number;
      loadW: number | null;
      incomplete: boolean;
      surfaces: {
        kind: SurfaceType;
        /** Index within the room's surfaces for walls holding windows and doors. */
        inWall: number | null;
        adjacency: Adjacency | null;
        adjacentRoom: string | null;
        areaM2: number | null;
        netAreaM2: number | null;
        construction: string | null;
        uValue: number | null;
      }[];
    } | null;
  }[];
  /** D-42: heat load estimate and consumption check; labelled estimates, not EN 12831. */
  heatLoad: {
    settings: EnvelopeSettings;
    hWK: number;
    zoneW: number;
    loadW: number | null;
    consumption: (Omit<ConsumptionSettings, 'years'> & { years: ConsumptionYear[]; loadW: number | null }) | null;
  };
  processes: {
    id: string;
    name: string;
    status: ProcessStatus;
    startedAt: string | null;
    completedAt: string | null;
    readings: { tempC: number; recordedAt: string }[];
    changes: {
      target: string;
      targetType: ChangeTargetType;
      parameter: ChangeParameter;
      oldValue: number | null;
      newValue: number | null;
      outdoorTempC: number | null;
      reason: ChangeReason;
      note: string | null;
      rolledBack: boolean;
      by: string | null;
      at: string;
    }[];
    observations: { room: string; feedback: Feedback; outdoorTempC: number | null; valvesOpen: boolean; at: string }[];
  }[];
}

// ---------------------------------------------------------------- moving houses (D-47)

export const TRANSFER_FORMAT = 'heizungsabgleich-transfer';
/** Raised when the content changes; a file of a higher version is refused. */
export const TRANSFER_VERSION = 1;
/** Below the 100 MB a Cloudflare Tunnel lets through in one request. */
export const TRANSFER_MAX_BYTES = 90 * 1024 * 1024;

/** The houses created by an import. */
export interface TransferResult {
  houses: { id: string; name: string }[];
}
