// Which feedback counts (D-06) and when a state is stable (D-07).
import type { EngineChange, EngineEmitter, EngineObservation, EngineRoom } from './types.js';

const DAY = 86_400_000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY);
}

/** Changes that affect a circuit: its own curve values and the valves of its rooms. */
export function circuitChanges(
  circuitId: string,
  changes: readonly EngineChange[],
  rooms: readonly EngineRoom[],
  emitters: readonly EngineEmitter[],
): EngineChange[] {
  const roomIds = new Set(rooms.filter((r) => r.circuitId === circuitId).map((r) => r.id));
  const emitterIds = new Set(emitters.filter((e) => roomIds.has(e.roomId)).map((e) => e.id));
  return changes
    .filter((c) => (c.targetType === 'circuit' ? c.targetId === circuitId : emitterIds.has(c.targetId)))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * The moment from which feedback counts for a circuit: the settling period after the
 * later of "thermostats opened" and the last change to the circuit. Null while the
 * thermostats are not yet reported as open.
 */
export function feedbackValidFrom(
  thermostatsOpenedAt: Date | null,
  lastChangeAt: Date | null,
  settlingDays: number,
): Date | null {
  if (!thermostatsOpenedAt) return null;
  const base = lastChangeAt && lastChangeAt > thermostatsOpenedAt ? lastChangeAt : thermostatsOpenedAt;
  return addDays(base, settlingDays);
}

/** Latest valid observation per room: valves open and recorded at or after `from`. */
export function validObservations(
  roomIds: readonly string[],
  observations: readonly EngineObservation[],
  from: Date,
): Map<string, EngineObservation> {
  const wanted = new Set(roomIds);
  const latest = new Map<string, EngineObservation>();
  for (const o of observations) {
    if (!wanted.has(o.roomId) || !o.valvesOpen || o.createdAt < from) continue;
    const prev = latest.get(o.roomId);
    if (!prev || o.createdAt > prev.createdAt) latest.set(o.roomId, o);
  }
  return latest;
}

/**
 * D-07: the state after `change` is stable when the user marked it, or when the settling
 * period has passed (before the next change to the circuit) with at least one valid
 * feedback and none of them "too cold". Requiring one feedback keeps a state nobody
 * looked at from counting as stable.
 */
export function isStableAfter(
  change: EngineChange,
  circuitRoomIds: readonly string[],
  circuitHistory: readonly EngineChange[],
  observations: readonly EngineObservation[],
  settlingDays: number,
  now: Date,
): boolean {
  if (change.stableAt) return true;
  const from = addDays(change.createdAt, settlingDays);
  if (now < from) return false;
  const next = circuitHistory.find((c) => c.createdAt > change.createdAt);
  const until = next?.createdAt ?? now;
  const rooms = new Set(circuitRoomIds);
  const relevant = observations.filter(
    (o) => rooms.has(o.roomId) && o.valvesOpen && o.createdAt >= from && o.createdAt <= until,
  );
  return relevant.length > 0 && relevant.every((o) => o.feedback !== 'too_cold');
}
