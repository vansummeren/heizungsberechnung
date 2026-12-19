// Circuit recommendations: the decision matrix of business spec §5 (FR-03..FR-06),
// with the clarifications D-05..D-07 of spec/decisions.md.
import type { Feedback } from '../index.js';
import { circuitChanges, feedbackValidFrom, isStableAfter, validObservations } from './feedback.js';
import type { EngineChange, EngineCircuit, EngineEmitter, EngineInput, EngineObservation, EngineRoom } from './types.js';
import { evaluateWeatherGate, type GateLevel, type WeatherGate } from './weather.js';

export const SLOPE_STEP_DOWN = 0.2; // spec example: 1.4 → 1.2
export const SLOPE_STEP_UP = 0.1; // spec example: 1.2 → 1.3
export const SLOPE_MIN = 0.2;
/** Underfloor loops on a flow meter: throttle by this share of the current flow. */
export const FLOW_THROTTLE_FACTOR = 0.85;

export type RecommendationKind =
  /** Not enough rooms on this circuit to say anything. */
  | 'no_rooms'
  /** Weather gate blocks tuning (≥ 12 °C or no current reading). */
  | 'weather_blocked'
  /** Phase 2 checklist: open or remove all thermostat heads first. */
  | 'open_thermostats'
  /** Settling period after the last change is still running. */
  | 'wait'
  /** Some rooms have no valid feedback yet. */
  | 'need_feedback'
  /** Phase 3: all rooms warm enough → lower the shift by one step. */
  | 'lower_shift'
  /** Phase 3: rooms got too cold after lowering → raise back to last stable value or midpoint. */
  | 'limit_found'
  /** Rooms too cold without a previous lowering → raise the shift by one step. */
  | 'raise_shift'
  /** Phase 3 done at mild temperature; slope check waits for a very cold day (optional). */
  | 'shift_done'
  /** Phase 4: very cold and rooms much too warm / too cold. */
  | 'slope_down'
  | 'slope_up'
  /** Phase 5: mixed feedback → valve balancing. */
  | 'balance'
  /** All rooms of the circuit perfect, nothing to change. */
  | 'balanced';

export interface EmitterAction {
  emitterId: string;
  roomId: string;
  parameter: 'valve_setting' | 'flow_l_min';
  from: number;
  to: number;
  reason: 'throttle' | 'open_valve';
}

export type Hint =
  /** All valves on the same maximum: hydraulic balancing has never been done (AC 7). */
  | 'no_hydraulic_balance'
  /** After a slope change the shift may need a small correction. */
  | 'readjust_shift_after_slope'
  /** Change only one thing at a time; here: throttle one room and observe. */
  | 'one_room_at_a_time'
  /** AFC valves: pipe length matters less, a sufficient cross-section does. */
  | 'afc_cross_section'
  /** Valve setting of an emitter is unknown; read it under the thermostat head. */
  | 'valve_setting_unknown'
  /** Warning range 5–11 °C: only with an explicit override. */
  | 'weather_override_needed'
  /** Temperature not steady over a day yet; results may be distorted. */
  | 'weather_not_steady';

export interface CircuitRecommendation {
  circuitId: string;
  kind: RecommendationKind;
  /** Curve change for lower_shift, limit_found, raise_shift, slope_*, and the undersized workaround. */
  curve?: { parameter: 'shift' | 'slope'; from: number; to: number; reason: CurveReason; alternative?: number };
  /** Valve changes for balance. */
  emitterActions: EmitterAction[];
  /** Rooms that stay too cold with fully open valves after neighbours were throttled (FR-06). */
  undersizedRoomIds: string[];
  /** need_feedback: rooms still missing valid feedback. */
  missingRoomIds: string[];
  /** wait: when feedback starts to count again. */
  waitUntil?: Date;
  hints: Hint[];
}

export type CurveReason = 'lower_shift' | 'limit_found' | 'slope_down' | 'slope_up' | 'undersized_raise' | 'manual';

export interface ProcessEvaluation {
  gate: WeatherGate;
  circuits: CircuitRecommendation[];
  /**
   * Phase 6: every room of every circuit reports "perfect" with valves open, and each
   * circuit has finished its shift search or is balanced at very cold weather (D-24).
   */
  readyToComplete: boolean;
}

type Picture = 'warm_enough' | 'overall_cold' | 'overall_warm' | 'mixed' | 'all_perfect';

/** Classifies the feedback of one circuit (matrix column "beobachtetes Raumfeedback"). */
export function classifyFeedback(feedback: readonly Feedback[]): Picture {
  const n = feedback.length;
  const cold = feedback.filter((f) => f === 'too_cold').length;
  const warm = feedback.filter((f) => f === 'too_warm').length;
  if (cold === 0 && warm === 0) return 'all_perfect';
  if (cold === 0) return warm * 2 > n ? 'overall_warm' : 'warm_enough';
  if (warm === 0 && cold * 2 > n) return 'overall_cold';
  return 'mixed';
}

const round = (v: number, step: number) => Math.round(v / step) * step;
const round2 = (v: number) => Math.round(v * 100) / 100;

function fullyOpen(e: EngineEmitter): boolean {
  return e.setting != null && e.scaleMax != null && e.setting >= e.scaleMax;
}

function throttleAction(e: EngineEmitter): EmitterAction | null {
  if (e.type === 'underfloor_loop' && e.flowLMin != null && e.flowLMin > 0) {
    const to = round(e.flowLMin * FLOW_THROTTLE_FACTOR, 0.1);
    return { emitterId: e.id, roomId: e.roomId, parameter: 'flow_l_min', from: e.flowLMin, to: round2(to), reason: 'throttle' };
  }
  if (e.setting != null && e.setting > 1) {
    return { emitterId: e.id, roomId: e.roomId, parameter: 'valve_setting', from: e.setting, to: e.setting - 1, reason: 'throttle' };
  }
  return null;
}

function openAction(e: EngineEmitter): EmitterAction | null {
  if (e.setting != null && e.scaleMax != null && e.setting < e.scaleMax) {
    return { emitterId: e.id, roomId: e.roomId, parameter: 'valve_setting', from: e.setting, to: e.scaleMax, reason: 'open_valve' };
  }
  return null;
}

/** Whether the shift search (phase 3) of this circuit is finished. */
function shiftSearchDone(history: readonly EngineChange[]): boolean {
  const shiftChanges = history.filter((c) => c.targetType === 'circuit' && c.parameter === 'shift');
  const last = shiftChanges.at(-1);
  if (!last) return false;
  if (last.reason === 'limit_found') return true;
  // Rolling back a lowering is the user's way of saying "that was too far".
  if (last.reason === 'rollback' && last.rollbackOf) {
    return history.find((c) => c.id === last.rollbackOf)?.reason === 'lower_shift';
  }
  return false;
}

function base(circuitId: string, kind: RecommendationKind): CircuitRecommendation {
  return { circuitId, kind, emitterActions: [], undersizedRoomIds: [], missingRoomIds: [], hints: [] };
}

function gateBlocks(level: GateLevel): boolean {
  return level === 'blocked' || level === 'unknown';
}

export function recommendForCircuit(
  circuit: EngineCircuit,
  input: EngineInput,
  gate: WeatherGate,
): CircuitRecommendation {
  const { process, observations, now } = input;
  const rooms = input.rooms.filter((r) => r.circuitId === circuit.id);
  if (rooms.length === 0) return base(circuit.id, 'no_rooms');

  if (gateBlocks(gate.level)) return base(circuit.id, 'weather_blocked');
  if (!process.thermostatsOpenedAt) return base(circuit.id, 'open_thermostats');

  const roomIds = rooms.map((r) => r.id);
  const emitters = input.emitters.filter((e) => roomIds.includes(e.roomId));
  const history = circuitChanges(circuit.id, input.changes, input.rooms, input.emitters);
  const lastChangeAt = history.at(-1)?.createdAt ?? null;
  const validFrom = feedbackValidFrom(process.thermostatsOpenedAt, lastChangeAt, process.settlingDays)!;
  if (now < validFrom) return { ...base(circuit.id, 'wait'), waitUntil: validFrom };

  const valid = validObservations(roomIds, observations, validFrom);
  const missing = roomIds.filter((id) => !valid.has(id));
  if (missing.length > 0) return { ...base(circuit.id, 'need_feedback'), missingRoomIds: missing };

  const hints: Hint[] = [];
  if (gate.level === 'warning') hints.push('weather_override_needed');
  if (!gate.steady) hints.push('weather_not_steady');

  const byRoom = new Map<string, EngineObservation>(valid);
  const picture = classifyFeedback(roomIds.map((id) => byRoom.get(id)!.feedback));
  const veryCold = gate.level === 'very_cold';

  if (picture === 'mixed') return balance(circuit, rooms, emitters, byRoom, history, hints);

  if (veryCold) {
    // Phase 4: slope at very cold days.
    if (picture === 'overall_warm' && circuit.slope != null) {
      const to = round2(Math.max(SLOPE_MIN, circuit.slope - SLOPE_STEP_DOWN));
      return {
        ...base(circuit.id, 'slope_down'),
        curve: { parameter: 'slope', from: circuit.slope, to, reason: 'slope_down' },
        hints: [...hints, 'readjust_shift_after_slope'],
      };
    }
    if (picture === 'overall_cold' && circuit.slope != null) {
      const to = round2(circuit.slope + SLOPE_STEP_UP);
      return {
        ...base(circuit.id, 'slope_up'),
        curve: { parameter: 'slope', from: circuit.slope, to, reason: 'slope_up' },
        hints: [...hints, 'readjust_shift_after_slope'],
      };
    }
    if (picture === 'warm_enough') {
      // Some rooms too warm, none too cold, no majority: throttle those rooms.
      return balance(circuit, rooms, emitters, byRoom, history, hints);
    }
    return { ...base(circuit.id, 'balanced'), hints };
  }

  // Phase 3: shift search at mild winter temperatures.
  const done = shiftSearchDone(history);
  if (picture === 'overall_cold') {
    if (circuit.shift == null) return { ...base(circuit.id, 'raise_shift'), hints };
    const lastLower = [...history].reverse().find((c) => c.parameter === 'shift' && c.reason === 'lower_shift');
    if (!done && lastLower && lastLower.oldValue != null) {
      const lastStable = lastLower.oldValue;
      const midpoint = round((lastStable + circuit.shift) / 2, 0.5);
      const roomsOfCircuit = rooms.map((r) => r.id);
      const before = history.filter((c) => c.createdAt < lastLower.createdAt).at(-1);
      // Prefer the last stable value; offer the midpoint as the alternative (spec §4 phase 3).
      const stableBefore =
        !before || isStableAfter(before, roomsOfCircuit, history, observations, process.settlingDays, now);
      return {
        ...base(circuit.id, 'limit_found'),
        curve: {
          parameter: 'shift',
          from: circuit.shift,
          to: stableBefore ? lastStable : midpoint,
          alternative: stableBefore ? midpoint : lastStable,
          reason: 'limit_found',
        },
        hints,
      };
    }
    return {
      ...base(circuit.id, 'raise_shift'),
      curve: { parameter: 'shift', from: circuit.shift, to: circuit.shift + circuit.shiftStep, reason: 'limit_found' },
      hints,
    };
  }

  if (done) {
    // Limit known. Too warm rooms are now a balancing question, not a curve question.
    if (picture === 'all_perfect') return { ...base(circuit.id, 'shift_done'), hints };
    return balance(circuit, rooms, emitters, byRoom, history, hints);
  }

  // all_perfect, warm_enough or overall_warm: there is room to lower (matrix row 2).
  if (circuit.shift == null) return { ...base(circuit.id, 'lower_shift'), hints };
  return {
    ...base(circuit.id, 'lower_shift'),
    curve: { parameter: 'shift', from: circuit.shift, to: circuit.shift - circuit.shiftStep, reason: 'lower_shift' },
    hints,
  };
}

/** Phase 5 and FR-06: valve balancing, detection of missing balancing and undersized emitters. */
function balance(
  circuit: EngineCircuit,
  rooms: readonly EngineRoom[],
  emitters: readonly EngineEmitter[],
  byRoom: ReadonlyMap<string, EngineObservation>,
  history: readonly EngineChange[],
  hints: Hint[],
): CircuitRecommendation {
  const rec: CircuitRecommendation = { ...base(circuit.id, 'balance'), hints: [...hints] };
  const feedbackOf = (roomId: string) => byRoom.get(roomId)?.feedback;
  const emittersOf = (roomId: string) => emitters.filter((e) => e.roomId === roomId);

  const scaled = emitters.filter((e) => e.setting != null && e.scaleMax != null);
  if (scaled.length >= 2 && scaled.every(fullyOpen)) rec.hints.push('no_hydraulic_balance');
  if (emitters.some((e) => e.setting == null && e.flowLMin == null)) rec.hints.push('valve_setting_unknown');

  const coldRooms = rooms.filter((r) => feedbackOf(r.id) === 'too_cold');
  const warmRooms = rooms.filter((r) => feedbackOf(r.id) === 'too_warm');
  const perfectRooms = rooms.filter((r) => feedbackOf(r.id) === 'perfect');

  // 1. A cold room whose own valve is not fully open: open it first.
  for (const r of coldRooms) {
    for (const e of emittersOf(r.id)) {
      const a = openAction(e);
      if (a) rec.emitterActions.push(a);
    }
  }

  // 2. Throttle oversupplied rooms: every too-warm room; if there is none but a room is
  //    too cold, one perfect room at a time (the one with the widest-open valves).
  for (const r of warmRooms) {
    for (const e of emittersOf(r.id)) {
      const a = throttleAction(e);
      if (a) rec.emitterActions.push(a);
    }
  }
  if (warmRooms.length === 0 && coldRooms.length > 0 && rec.emitterActions.length === 0) {
    const openness = (r: EngineRoom) =>
      Math.max(0, ...emittersOf(r.id).map((e) => (e.setting != null && e.scaleMax ? e.setting / e.scaleMax : 0)));
    // Equally open valves: the room on the shorter pipe gets more water (spec §2,
    // "oft kurze Leitung / nahe Unterverteilung"), so it goes first.
    const length = (r: EngineRoom) => r.supplyLengthM ?? Infinity;
    const candidate = [...perfectRooms]
      .filter((r) => emittersOf(r.id).some((e) => throttleAction(e)))
      .sort((a, b) => openness(b) - openness(a) || length(a) - length(b))[0];
    if (candidate) {
      for (const e of emittersOf(candidate.id)) {
        const a = throttleAction(e);
        if (a) rec.emitterActions.push(a);
      }
      rec.hints.push('one_room_at_a_time');
    }
  }

  // 3. FR-06: a room stays too cold although its valves are fully open and neighbours
  //    were already throttled in this circuit → suspected undersized emitter or pipe.
  const throttledBefore = history.some((c) => c.reason === 'throttle');
  for (const r of coldRooms) {
    const own = emittersOf(r.id);
    if (throttledBefore && own.length > 0 && own.every(fullyOpen)) rec.undersizedRoomIds.push(r.id);
  }
  if (rec.undersizedRoomIds.length > 0 && circuit.shift != null) {
    // Workaround: raise the circuit slightly (a third of a step, at least 0.5) and keep
    // throttling the others; or note the emitter for replacement (UI offers both).
    const raise = Math.max(0.5, round(circuit.shiftStep / 3, 0.5));
    rec.curve = { parameter: 'shift', from: circuit.shift, to: circuit.shift + raise, reason: 'undersized_raise' };
  }

  // With AFC valves the flow is limited automatically, so a cold room points at the pipe
  // cross-section rather than at the pipe length (spec §2).
  if (rec.undersizedRoomIds.some((id) => emittersOf(id).some((e) => e.valveType === 'afc'))) {
    rec.hints.push('afc_cross_section');
  }
  return rec;
}

export function evaluateProcess(input: EngineInput): ProcessEvaluation {
  const gate = evaluateWeatherGate(input.readings, input.now);
  const circuits = input.circuits.map((c) => recommendForCircuit(c, input, gate));

  // Phase 6 needs every room's valid feedback "perfect" and the shift search behind it (D-24).
  // Independent of the weather gate: a finished circuit stays finished when it gets warm.
  let readyToComplete = false;
  const heated = input.circuits.filter((c) => input.rooms.some((r) => r.circuitId === c.id));
  if (input.process.thermostatsOpenedAt && heated.length > 0) {
    readyToComplete = heated.every((c) => {
      const roomIds = input.rooms.filter((r) => r.circuitId === c.id).map((r) => r.id);
      const history = circuitChanges(c.id, input.changes, input.rooms, input.emitters);
      const from = feedbackValidFrom(input.process.thermostatsOpenedAt, history.at(-1)?.createdAt ?? null, input.process.settlingDays)!;
      const valid = validObservations(roomIds, input.observations, from);
      const curveDone = shiftSearchDone(history) || circuits.find((r) => r.circuitId === c.id)?.kind === 'balanced';
      return curveDone && roomIds.every((id) => valid.get(id)?.feedback === 'perfect');
    });
  }
  return { gate, circuits, readyToComplete };
}
