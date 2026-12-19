import type { ChangeParameter, ChangeReason, ChangeTargetType, EmitterType, Feedback, ValveType } from '../index.js';
import type { OutdoorReading } from './weather.js';

// Plain inputs for the engine: no database types, so the same code runs on the server
// and (offline) in the browser. Numbers are real numbers, dates are Date objects.

export interface EngineCircuit {
  id: string;
  name: string;
  slope: number | null;
  shift: number | null;
  shiftStep: number;
}

export interface EngineRoom {
  id: string;
  name: string;
  circuitId: string | null;
  /** Pipe length from the heat generator (FR-01b), when recorded. */
  supplyLengthM?: number | null;
}

export interface EngineEmitter {
  id: string;
  roomId: string;
  type: EmitterType;
  valveType: ValveType;
  setting: number | null;
  scaleMax: number | null;
  flowLMin: number | null;
}

export interface EngineObservation {
  roomId: string;
  feedback: Feedback;
  valvesOpen: boolean;
  createdAt: Date;
}

export interface EngineChange {
  id: string;
  targetType: ChangeTargetType;
  targetId: string;
  parameter: ChangeParameter;
  oldValue: number | null;
  newValue: number | null;
  reason: ChangeReason;
  rollbackOf: string | null;
  stableAt: Date | null;
  createdAt: Date;
}

export interface EngineProcess {
  settlingDays: number;
  thermostatsOpenedAt: Date | null;
}

export interface EngineInput {
  process: EngineProcess;
  circuits: EngineCircuit[];
  rooms: EngineRoom[];
  emitters: EngineEmitter[];
  observations: EngineObservation[];
  changes: EngineChange[];
  readings: OutdoorReading[];
  now: Date;
}
