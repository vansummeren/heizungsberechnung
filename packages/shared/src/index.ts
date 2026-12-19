// Domain vocabulary shared by server and web. Values match the database enums
// (apps/server/migrations); see spec/decisions.md for the reasoning.

export const HOUSE_ROLES = ['owner', 'editor', 'viewer'] as const;
export type HouseRole = (typeof HOUSE_ROLES)[number];

export const PROCESS_ROLES = ['editor', 'viewer'] as const;
export type ProcessRole = (typeof PROCESS_ROLES)[number];

export const GENERATOR_TYPES = ['oil', 'gas', 'heat_pump', 'other'] as const;
export type GeneratorType = (typeof GENERATOR_TYPES)[number];

/** D-08: four coarse insulation levels. */
export const INSULATION_GRADES = ['unrenovated', 'partly_renovated', 'renovated', 'new_build'] as const;
export type InsulationGrade = (typeof INSULATION_GRADES)[number];

export const SUPPLY_LEVELS = ['low', 'medium', 'high'] as const;
export type SupplyLevel = (typeof SUPPLY_LEVELS)[number];

export const CIRCUIT_STATUSES = ['locked', 'tuning', 'balanced'] as const;
export type CircuitStatus = (typeof CIRCUIT_STATUSES)[number];

/** D-01: one entry per radiator or underfloor loop. */
export const EMITTER_TYPES = ['radiator', 'underfloor_loop'] as const;
export type EmitterType = (typeof EMITTER_TYPES)[number];

export const VALVE_TYPES = ['standard', 'afc'] as const;
export type ValveType = (typeof VALVE_TYPES)[number];

/** D-02: derived from a room's emitters, never stored. */
export type RoomHeatingType = 'underfloor' | 'radiator' | 'mixed' | 'none';

export function roomHeatingType(emitters: ReadonlyArray<{ type: EmitterType }>): RoomHeatingType {
  const hasFloor = emitters.some((e) => e.type === 'underfloor_loop');
  const hasRadiator = emitters.some((e) => e.type === 'radiator');
  if (hasFloor && hasRadiator) return 'mixed';
  if (hasFloor) return 'underfloor';
  if (hasRadiator) return 'radiator';
  return 'none';
}

/** D-42: envelope surfaces of a room; windows and doors belong to a wall. */
export const SURFACE_TYPES = ['wall', 'window', 'door', 'floor', 'ceiling'] as const;
export type SurfaceType = (typeof SURFACE_TYPES)[number];
export const OPENING_TYPES = ['window', 'door'] as const;

/** D-42: what lies behind a surface. */
export const ADJACENCIES = ['outside', 'heated_room', 'unheated_room', 'cellar', 'cold_attic', 'ground'] as const;
export type Adjacency = (typeof ADJACENCIES)[number];

/** D-42: energy carriers for the consumption check. */
export const ENERGY_CARRIERS = ['oil', 'gas', 'pellets', 'electricity'] as const;
export type EnergyCarrier = (typeof ENERGY_CARRIERS)[number];

export const PROCESS_STATUSES = ['setup', 'active', 'completed', 'archived'] as const;
export type ProcessStatus = (typeof PROCESS_STATUSES)[number];

export const FEEDBACK_VALUES = ['too_cold', 'perfect', 'too_warm'] as const;
export type Feedback = (typeof FEEDBACK_VALUES)[number];

export const CHANGE_TARGET_TYPES = ['circuit', 'emitter'] as const;
export type ChangeTargetType = (typeof CHANGE_TARGET_TYPES)[number];

/** Parameters the change log records. Synonyms are shown in the UI (NFR terminology). */
export const CHANGE_PARAMETERS = ['slope', 'shift', 'valve_setting', 'flow_l_min'] as const;
export type ChangeParameter = (typeof CHANGE_PARAMETERS)[number];

/** Why a change was made (change_logs.reason). The engine reads some of them back. */
export const CHANGE_REASONS = [
  'manual',
  'lower_shift',
  'limit_found',
  'slope_down',
  'slope_up',
  'open_valve',
  'throttle',
  'undersized_raise',
  'rollback',
] as const;
export type ChangeReason = (typeof CHANGE_REASONS)[number];

/** Codes in /?loginError=… after a failed login; the login screen explains each. */
export const LOGIN_ERRORS = ['idp_unavailable', 'access_denied', 'login_expired', 'login_failed'] as const;
export type LoginError = (typeof LOGIN_ERRORS)[number];

export interface Me {
  id: string;
  email: string | null;
  displayName: string | null;
  pictureUrl: string | null;
}

export interface HealthStatus {
  status: 'ok' | 'error';
  checks?: Record<string, 'ok' | 'error'>;
}

export * from './engine/index.js';
export * from './api.js';
export * from './due.js';
export * from './state.js';
export * from './network.js';
export * from './floors.js';
export * from './envelope.js';
