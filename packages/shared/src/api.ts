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
  generators: Omit<Generator, 'id'>[];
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
    emitters: Omit<Emitter, 'id' | 'roomId' | 'version'>[];
  }[];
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
