import { describe, expect, it } from 'vitest';
import { applyPending, buildProcessState, type PendingEntry, type ProcessRecords } from '../src/index.js';

const NOW = new Date('2027-01-10T12:00:00Z');
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString();

function records(): ProcessRecords {
  return {
    process: {
      id: 'p1', name: 'Winter', status: 'active', settlingDays: 3, createdAt: at(200),
      startedAt: at(150), completedAt: null, thermostatsOpenedAt: at(150),
    },
    house: {
      id: 'h1', name: 'Haus', insulationGrade: null, role: 'owner', generators: [], processes: [],
      circuits: [{
        id: 'c1', generatorId: null, name: 'Heizkörper', supplyLevel: 'high', slope: 1.4, shift: 0, shiftStep: 3,
        slopeLabel: null, shiftLabel: null, minSupplyTempC: null, status: 'tuning', sortOrder: 0, version: 1,
      }],
      rooms: [{
        id: 'r1', circuitId: 'c1', floorLabel: 'EG', name: 'Wohnen', targetTempC: 21, volumeM3: null,
        undersizedSuspect: false, undersizedNote: null, sortOrder: 0,
        emitters: [{ id: 'e1', roomId: 'r1', name: null, type: 'radiator', valveType: 'standard', setting: 6, scaleMax: 6, flowLMin: null, version: 1 }],
      }],
    },
    readings: [{ id: 'o1', tempC: 2, recordedAt: at(3) }],
    changes: [],
    observations: [],
  };
}

const state = () => buildProcessState(records(), NOW);

describe('process state from records', () => {
  it('evaluates the engine and orders entries by time', () => {
    const r = records();
    r.readings.push({ id: 'o0', tempC: 3, recordedAt: at(5) });
    const s = buildProcessState(r, NOW);
    expect(s.readings.map((x) => x.id)).toEqual(['o0', 'o1']);
    expect(s.evaluation.gate.level).toBe('released');
    expect(s.evaluation.circuits).toHaveLength(1);
  });
});

describe('entries not sent yet (D-35)', () => {
  it('adds readings and feedback, with the outdoor temperature at that time', () => {
    const pending: PendingEntry[] = [
      { kind: 'reading', processId: 'p1', body: { id: 'o2', tempC: -1, recordedAt: at(2) } },
      { kind: 'observation', processId: 'p1', body: { id: 'b1', roomId: 'r1', feedback: 'too_warm', valvesOpen: true, createdAt: at(1) } },
    ];
    const s = applyPending(state(), pending, NOW);
    expect(s.readings.map((x) => x.tempC)).toEqual([2, -1]);
    expect(s.observations[0]).toMatchObject({ id: 'b1', feedback: 'too_warm', outdoorTempC: -1 });
  });

  it('applies a change to the current value and logs the value before it', () => {
    const me = { id: 'u1', name: 'Anna' };
    const s = applyPending(
      state(),
      [{ kind: 'change', processId: 'p1', body: { id: 'x1', targetType: 'circuit', targetId: 'c1', parameter: 'shift', newValue: -3, reason: 'lower_shift', expectedVersion: 1, createdAt: at(1) } }],
      NOW,
      me,
    );
    expect(s.house.circuits[0]).toMatchObject({ shift: -3, version: 2 });
    expect(s.changes[0]).toMatchObject({ oldValue: 0, newValue: -3, outdoorTempC: 2, createdByName: 'Anna', rolledBack: false });
  });

  it('rolls back a change, also one that was not sent either', () => {
    const pending: PendingEntry[] = [
      { kind: 'change', processId: 'p1', body: { id: 'x1', targetType: 'emitter', targetId: 'e1', parameter: 'valve_setting', newValue: 4, reason: 'throttle', createdAt: at(2) } },
      { kind: 'rollback', processId: 'p1', changeId: 'x1', body: { id: 'x2', createdAt: at(1) } },
      // a second rollback of the same change is refused by the server: left out
      { kind: 'rollback', processId: 'p1', changeId: 'x1', body: { id: 'x3', createdAt: at(0.5) } },
    ];
    const s = applyPending(state(), pending, NOW);
    expect(s.house.rooms[0]!.emitters[0]).toMatchObject({ setting: 6, version: 3 });
    expect(s.changes.map((c) => [c.id, c.oldValue, c.newValue, c.rolledBack])).toEqual([
      ['x1', 6, 4, true],
      ['x2', 4, 6, false],
    ]);
  });

  it('ignores entries of other processes, entries already sent and unknown targets', () => {
    const base = state();
    expect(applyPending(base, [{ kind: 'reading', processId: 'p2', body: { id: 'o9', tempC: 0, recordedAt: at(1) } }], NOW)).toBe(base);
    const s = applyPending(
      base,
      [
        { kind: 'reading', processId: 'p1', body: { id: 'o1', tempC: 9, recordedAt: at(1) } },
        { kind: 'change', processId: 'p1', body: { id: 'x1', targetType: 'circuit', targetId: 'nope', parameter: 'slope', newValue: 1, reason: 'manual', createdAt: at(1) } },
        { kind: 'rollback', processId: 'p1', changeId: 'nope', body: { id: 'x2', createdAt: at(1) } },
      ],
      NOW,
    );
    expect(s.readings).toHaveLength(1);
    expect(s.changes).toEqual([]);
  });

  it('does not touch the state it was given', () => {
    const base = state();
    applyPending(base, [{ kind: 'change', processId: 'p1', body: { id: 'x1', targetType: 'circuit', targetId: 'c1', parameter: 'slope', newValue: 1.2, reason: 'manual', createdAt: at(1) } }], NOW);
    expect(base.house.circuits[0]!.slope).toBe(1.4);
    expect(base.changes).toEqual([]);
  });
});
