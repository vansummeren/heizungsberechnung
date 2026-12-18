import { describe, expect, it } from 'vitest';
import { dueForProcess, sortDue, type CircuitRecommendation, type DueItem, type ProcessState } from '../src/index.js';

const NOW = new Date('2027-01-10T12:00:00Z');
const DAY = 86_400_000;

function rec(kind: CircuitRecommendation['kind'], extra: Partial<CircuitRecommendation> = {}) {
  return { circuitId: 'c1', kind, emitterActions: [], undersizedRoomIds: [], missingRoomIds: [], hints: [], ...extra };
}

function state(over: {
  status?: ProcessState['process']['status'];
  openedDaysAgo?: number | null;
  circuits?: ReturnType<typeof rec>[];
  gate?: 'unknown' | 'blocked' | 'released';
  ready?: boolean;
  changeDaysAgo?: number;
}): ProcessState {
  const opened = over.openedDaysAgo === null ? null : new Date(NOW.getTime() - (over.openedDaysAgo ?? 5) * DAY).toISOString();
  return {
    process: {
      id: 'p1', name: 'Winter', status: over.status ?? 'active', settlingDays: 3, createdAt: '2027-01-01T00:00:00.000Z',
      startedAt: opened, completedAt: null, thermostatsOpenedAt: opened,
    },
    house: {
      id: 'h1', name: 'Haus', insulationGrade: null, role: 'owner', generators: [], processes: [],
      circuits: [],
      rooms: [{ id: 'r1', circuitId: 'c1', floorLabel: null, name: 'Wohnen', targetTempC: 21, volumeM3: null,
        undersizedSuspect: false, undersizedNote: null, sortOrder: 0, emitters: [] }],
    },
    readings: [],
    changes: over.changeDaysAgo === undefined ? [] : [{
      id: 'x1', targetType: 'circuit', targetId: 'c1', parameter: 'shift', oldValue: 0, newValue: -3, outdoorTempC: 3,
      note: null, reason: 'lower_shift', rollbackOf: null, rolledBack: false, gateOverride: false, stable: false,
      stableAt: null, createdBy: null, createdByName: null, createdAt: new Date(NOW.getTime() - over.changeDaysAgo * DAY).toISOString(),
    }],
    observations: [],
    evaluation: {
      gate: { level: over.gate ?? 'released', latest: null, steady: true },
      circuits: over.circuits ?? [],
      readyToComplete: over.ready ?? false,
    },
  } as ProcessState;
}

describe('due list (D-34)', () => {
  it('gives viewers nothing and closed processes nothing', () => {
    expect(dueForProcess(state({ circuits: [rec('lower_shift')] }), 'viewer', NOW)).toBeNull();
    expect(dueForProcess(state({ status: 'completed' }), 'owner', NOW)).toBeNull();
    expect(dueForProcess(state({ circuits: [rec('balanced')] }), 'owner', NOW)).toBeNull();
  });

  it('asks to open the thermostats while the process is in setup', () => {
    expect(dueForProcess(state({ status: 'setup', openedDaysAgo: null }), 'editor', NOW)).toMatchObject({
      kind: 'open_thermostats', at: '2027-01-01T00:00:00.000Z',
    });
  });

  it('puts a ready recommendation before missing feedback, and counts missing rooms', () => {
    const s = state({ circuits: [rec('need_feedback', { missingRoomIds: ['a', 'b'] }), rec('balance', { circuitId: 'c2' })] });
    expect(dueForProcess(s, 'editor', NOW)?.kind).toBe('apply');
    const f = dueForProcess(state({ circuits: [rec('need_feedback', { missingRoomIds: ['a', 'b'] })] }), 'editor', NOW);
    expect(f).toMatchObject({ kind: 'give_feedback', rooms: 2 });
  });

  it('offers completion to owners only', () => {
    expect(dueForProcess(state({ ready: true, circuits: [rec('balanced')] }), 'owner', NOW)?.kind).toBe('complete');
    expect(dueForProcess(state({ ready: true, circuits: [rec('balanced')] }), 'editor', NOW)).toBeNull();
  });

  it('reports the earliest end of a settling period', () => {
    const until = (d: number) => new Date(NOW.getTime() + d * DAY);
    const s = state({ circuits: [rec('wait', { waitUntil: until(2) }), rec('wait', { circuitId: 'c2', waitUntil: until(1) })] });
    expect(dueForProcess(s, 'owner', NOW)).toMatchObject({ kind: 'wait', at: until(1).toISOString() });
  });

  it('asks for an outdoor reading only once feedback would count again', () => {
    const blocked = [rec('weather_blocked')];
    expect(dueForProcess(state({ gate: 'unknown', circuits: blocked }), 'owner', NOW)?.kind).toBe('record_outdoor');
    // changed a day ago: settling runs two more days
    expect(dueForProcess(state({ gate: 'unknown', circuits: blocked, changeDaysAgo: 1 }), 'owner', NOW)).toMatchObject({
      kind: 'wait', at: new Date(NOW.getTime() + 2 * DAY).toISOString(),
    });
    expect(dueForProcess(state({ gate: 'blocked', circuits: blocked }), 'owner', NOW)?.kind).toBe('too_warm');
  });

  it('sorts due-now by urgency before upcoming by date', () => {
    const item = (kind: DueItem['kind'], at: string, houseName = 'A'): DueItem => ({
      processId: kind, processName: 'P', houseId: 'h', houseName, kind, rooms: null, at,
    });
    const sorted = sortDue(
      [
        item('wait', '2027-01-12T00:00:00Z'),
        item('give_feedback', '2027-01-10T12:00:00Z', 'B'),
        item('wait', '2027-01-11T00:00:00Z'),
        item('apply', '2027-01-10T12:00:00Z', 'C'),
        item('give_feedback', '2027-01-10T12:00:00Z', 'A'),
      ],
      NOW,
    );
    expect(sorted.map((i) => `${i.kind}:${i.houseName}:${i.at.slice(8, 10)}`)).toEqual([
      'apply:C:10', 'give_feedback:A:10', 'give_feedback:B:10', 'wait:A:11', 'wait:A:12',
    ]);
  });
});
