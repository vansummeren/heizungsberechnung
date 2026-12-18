// Due list (D-12, D-34): what a balancing process needs next, one line per process.
import type { DueItem, DueKind, HouseRole, ProcessState } from './index.js';
import { circuitChanges, feedbackValidFrom } from './engine/feedback.js';

/** Most urgent first. */
const PRIORITY: DueKind[] = ['apply', 'complete', 'give_feedback', 'record_outdoor', 'open_thermostats', 'too_warm', 'wait'];

const APPLY = new Set(['lower_shift', 'limit_found', 'raise_shift', 'slope_down', 'slope_up', 'balance']);

/**
 * The next step of one process for someone with `role` on it, or null when nothing is
 * pending (process closed, or every circuit balanced or done with its shift search).
 * Viewers get nothing: they cannot act. Only owners are told to complete (they can).
 */
export function dueForProcess(state: ProcessState, role: HouseRole, now: Date): DueItem | null {
  if (role === 'viewer') return null;
  const { process, house, evaluation } = state;
  const item = (kind: DueKind, at: Date | string, rooms: number | null = null): DueItem => ({
    processId: process.id,
    processName: process.name,
    houseId: house.id,
    houseName: house.name,
    kind,
    rooms,
    at: typeof at === 'string' ? at : at.toISOString(),
  });

  if (process.status === 'setup') return item('open_thermostats', process.createdAt);
  if (process.status !== 'active' || !process.thermostatsOpenedAt) return null;

  const candidates: DueItem[] = [];
  if (evaluation.readyToComplete && role === 'owner') candidates.push(item('complete', now));

  const missing = evaluation.circuits.reduce((n, c) => n + (c.kind === 'need_feedback' ? c.missingRoomIds.length : 0), 0);
  if (missing > 0) candidates.push(item('give_feedback', now, missing));
  if (evaluation.circuits.some((c) => APPLY.has(c.kind))) candidates.push(item('apply', now));

  const waits = evaluation.circuits.flatMap((c) => (c.kind === 'wait' && c.waitUntil ? [new Date(c.waitUntil)] : []));
  if (waits.length > 0) candidates.push(item('wait', new Date(Math.min(...waits.map((d) => d.getTime())))));

  const blocked = evaluation.circuits.filter((c) => c.kind === 'weather_blocked');
  if (blocked.length > 0) {
    if (evaluation.gate.level === 'blocked') {
      candidates.push(item('too_warm', now));
    } else {
      // No current reading. The engine checks the weather first, so whether the
      // settling period is still running has to be worked out here: asking for a
      // reading only makes sense once feedback would count again.
      const opened = new Date(process.thermostatsOpenedAt);
      const changes = state.changes.map((c) => ({ ...c, createdAt: new Date(c.createdAt), stableAt: null }));
      const rooms = house.rooms.map((r) => ({ id: r.id, name: r.name, circuitId: r.circuitId }));
      const emitters = house.rooms.flatMap((r) => r.emitters);
      const validFrom = blocked.map((c) => {
        const last = circuitChanges(c.circuitId, changes, rooms, emitters).at(-1)?.createdAt ?? null;
        return feedbackValidFrom(opened, last, process.settlingDays)!;
      });
      const earliest = new Date(Math.min(...validFrom.map((d) => d.getTime())));
      candidates.push(earliest <= now ? item('record_outdoor', now) : item('wait', earliest));
    }
  }

  if (candidates.length === 0) return null;
  // Two waits (engine and weather) can coexist; the earlier one is what comes next.
  return candidates.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) || a.at.localeCompare(b.at))[0]!;
}

/** Due now first (most urgent first), then upcoming by date. */
export function sortDue(items: DueItem[], now: Date): DueItem[] {
  const isNow = (i: DueItem) => new Date(i.at) <= now;
  return [...items].sort((a, b) => {
    if (isNow(a) !== isNow(b)) return isNow(a) ? -1 : 1;
    if (isNow(a)) return PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) || a.houseName.localeCompare(b.houseName);
    return a.at.localeCompare(b.at);
  });
}
