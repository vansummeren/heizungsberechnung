// JSON shapes of the REST API (/api/v1). Dates travel as ISO strings.
import type {
  ChangeParameter,
  ChangeReason,
  ChangeTargetType,
  CircuitStatus,
  EmitterType,
  Feedback,
  GeneratorType,
  HouseRole,
  InsulationGrade,
  ProcessStatus,
  SupplyLevel,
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

export interface Generator {
  id: string;
  type: GeneratorType;
  manufacturer: string | null;
  model: string | null;
  manualNotes: string | null;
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

export interface Room {
  id: string;
  circuitId: string | null;
  floorLabel: string | null;
  name: string;
  targetTempC: number;
  volumeM3: number | null;
  undersizedSuspect: boolean;
  undersizedNote: string | null;
  sortOrder: number;
  emitters: Emitter[];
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

