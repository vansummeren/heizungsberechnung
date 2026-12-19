import { describe, expect, it } from 'vitest';
import type { Feedback } from '../src/index.js';
import { classifyFeedback, evaluateProcess, recommendForCircuit } from '../src/engine/recommend.js';
import { isStableAfter } from '../src/engine/feedback.js';
import { evaluateWeatherGate } from '../src/engine/weather.js';
import type { EngineChange, EngineEmitter, EngineInput, EngineObservation } from '../src/engine/types.js';

const DAY = 86_400_000;
const T0 = new Date('2027-01-01T08:00:00Z'); // thermostats opened
const at = (days: number) => new Date(T0.getTime() + days * DAY);

/**
 * Radiator circuit with three rooms, all valves at 6 of 6 (no balancing done), settling
 * period 3 days. Feedback becomes valid from day 3.
 */
function house(overrides: Partial<EngineInput> = {}): EngineInput {
  const emitters: EngineEmitter[] = [
    { id: 'e-wohnen', roomId: 'wohnen', type: 'radiator', valveType: 'standard', setting: 6, scaleMax: 6, flowLMin: null },
    { id: 'e-kueche', roomId: 'kueche', type: 'radiator', valveType: 'standard', setting: 6, scaleMax: 6, flowLMin: null },
    { id: 'e-bad', roomId: 'bad', type: 'radiator', valveType: 'standard', setting: 6, scaleMax: 6, flowLMin: null },
  ];
  return {
    process: { settlingDays: 3, thermostatsOpenedAt: T0 },
    circuits: [{ id: 'hk', name: 'Heizkörper', slope: 1.4, shift: 0, shiftStep: 3 }],
    rooms: [
      { id: 'wohnen', name: 'Wohnen', circuitId: 'hk' },
      { id: 'kueche', name: 'Küche', circuitId: 'hk' },
      { id: 'bad', name: 'Bad OG', circuitId: 'hk' },
    ],
    emitters,
    observations: [],
    changes: [],
    // two steady readings around 3 °C: released
    readings: [
      { tempC: 3, recordedAt: at(2) },
      { tempC: 3, recordedAt: at(3.5) },
    ],
    now: at(3.6),
    ...overrides,
  };
}

function feedback(day: number, map: Record<string, Feedback>, valvesOpen = true): EngineObservation[] {
  return Object.entries(map).map(([roomId, fb]) => ({ roomId, feedback: fb, valvesOpen, createdAt: at(day) }));
}

function change(p: Partial<EngineChange> & Pick<EngineChange, 'id' | 'createdAt'>): EngineChange {
  return {
    targetType: 'circuit',
    targetId: 'hk',
    parameter: 'shift',
    oldValue: null,
    newValue: null,
    reason: 'manual',
    rollbackOf: null,
    stableAt: null,
    ...p,
  };
}

function rec(input: EngineInput) {
  return recommendForCircuit(input.circuits[0]!, input, evaluateWeatherGate(input.readings, input.now));
}

const allPerfect = { wohnen: 'perfect', kueche: 'perfect', bad: 'perfect' } as const;
const allCold = { wohnen: 'too_cold', kueche: 'too_cold', bad: 'too_cold' } as const;

describe('classifyFeedback', () => {
  it.each([
    [['perfect', 'perfect'], 'all_perfect'],
    [['perfect', 'too_warm', 'perfect'], 'warm_enough'],
    [['too_warm', 'too_warm', 'perfect'], 'overall_warm'],
    [['too_cold', 'too_cold', 'perfect'], 'overall_cold'],
    [['too_cold', 'perfect', 'perfect'], 'mixed'],
    [['too_cold', 'too_warm', 'perfect'], 'mixed'],
    [['too_cold', 'too_cold', 'too_warm'], 'mixed'],
  ] as const)('%j → %s', (fb, picture) => {
    expect(classifyFeedback(fb)).toBe(picture);
  });
});

describe('guards before any recommendation', () => {
  it('blocks at about 15 °C (AC 6)', () => {
    const input = house({ readings: [{ tempC: 15, recordedAt: at(3.5) }], observations: feedback(3.5, allPerfect) });
    expect(rec(input).kind).toBe('weather_blocked');
  });

  it('blocks without a current outdoor reading', () => {
    expect(rec(house({ readings: [] })).kind).toBe('weather_blocked');
  });

  it('asks for the thermostats to be opened first', () => {
    const input = house({ process: { settlingDays: 3, thermostatsOpenedAt: null } });
    expect(rec(input).kind).toBe('open_thermostats');
  });

  it('waits for the settling period after opening the thermostats', () => {
    const r = rec(house({ now: at(1), readings: [{ tempC: 3, recordedAt: at(0.9) }] }));
    expect(r.kind).toBe('wait');
    expect(r.waitUntil).toEqual(at(3));
  });

  it('waits for the settling period after the last change, also a valve change', () => {
    const input = house({
      changes: [change({ id: 'c1', targetType: 'emitter', targetId: 'e-bad', parameter: 'valve_setting', createdAt: at(3.1) })],
      observations: feedback(3.5, allPerfect),
    });
    const r = rec(input);
    expect(r.kind).toBe('wait');
    expect(r.waitUntil).toEqual(at(6.1));
  });

  it('lists rooms without valid feedback; closed valves and early feedback do not count (D-06)', () => {
    const input = house({
      observations: [
        ...feedback(3.2, { wohnen: 'perfect' }),
        ...feedback(3.2, { kueche: 'perfect' }, false), // thermostats closed
        ...feedback(2.5, { bad: 'perfect' }), // before the settling period ended
      ],
    });
    const r = rec(input);
    expect(r.kind).toBe('need_feedback');
    expect(r.missingRoomIds).toEqual(['kueche', 'bad']);
  });

  it('uses the latest valid feedback per room', () => {
    const input = house({ observations: [...feedback(3.1, allCold), ...feedback(3.5, allPerfect)] });
    expect(rec(input).kind).toBe('lower_shift');
  });
});

describe('phase 3: shift search at about 4 °C', () => {
  it('lowers the shift by one step while all rooms are warm enough (matrix row 2)', () => {
    const r = rec(house({ observations: feedback(3.5, { wohnen: 'perfect', kueche: 'too_warm', bad: 'perfect' }) }));
    expect(r.kind).toBe('lower_shift');
    expect(r.curve).toEqual({ parameter: 'shift', from: 0, to: -3, reason: 'lower_shift' });
    expect(r.hints).not.toContain('weather_not_steady');
  });

  it('warns when the weather is not steady and when only an override allows tuning', () => {
    const input = house({ readings: [{ tempC: 8, recordedAt: at(3.5) }], observations: feedback(3.5, allPerfect) });
    const r = rec(input);
    expect(r.kind).toBe('lower_shift');
    expect(r.hints).toEqual(expect.arrayContaining(['weather_override_needed', 'weather_not_steady']));
  });

  it('goes back to the last stable value when rooms get too cold after lowering (matrix row 3)', () => {
    const input = house({
      circuits: [{ id: 'hk', name: 'Heizkörper', slope: 1.4, shift: -3, shiftStep: 3 }],
      changes: [change({ id: 'c1', oldValue: 0, newValue: -3, reason: 'lower_shift', createdAt: at(3.6) })],
      observations: [...feedback(3.5, allPerfect), ...feedback(6.8, allCold)],
      readings: [
        { tempC: 3, recordedAt: at(5.5) },
        { tempC: 3, recordedAt: at(6.8) },
      ],
      now: at(6.9),
    });
    const r = rec(input);
    expect(r.kind).toBe('limit_found');
    // the state before the lowering was the start state: nothing changed yet, so it counts as stable
    expect(r.curve).toEqual({ parameter: 'shift', from: -3, to: 0, alternative: -1.5, reason: 'limit_found' });
  });

  it('prefers the midpoint when the state before the lowering was not stable', () => {
    const input = house({
      circuits: [{ id: 'hk', name: 'Heizkörper', slope: 1.4, shift: -6, shiftStep: 3 }],
      changes: [
        // raised by hand on day 3.6; nobody gave feedback afterwards, so not stable
        change({ id: 'c0', oldValue: -4, newValue: -3, reason: 'manual', createdAt: at(3.6) }),
        change({ id: 'c1', oldValue: -3, newValue: -6, reason: 'lower_shift', createdAt: at(7) }),
      ],
      observations: feedback(10.5, allCold),
      readings: [
        { tempC: 3, recordedAt: at(9) },
        { tempC: 3, recordedAt: at(10.5) },
      ],
      now: at(10.6),
    });
    const r = rec(input);
    expect(r.curve).toMatchObject({ to: -4.5, alternative: -3 });
  });

  it('stops lowering once the limit was set, and after a rollback of a lowering', () => {
    const limit = house({
      changes: [change({ id: 'c1', oldValue: -3, newValue: 0, reason: 'limit_found', createdAt: at(3.6) })],
      observations: feedback(6.8, allPerfect),
      readings: [{ tempC: 3, recordedAt: at(5.5) }, { tempC: 3, recordedAt: at(6.8) }],
      now: at(6.9),
    });
    expect(rec(limit).kind).toBe('shift_done');

    const rollback = house({
      changes: [
        change({ id: 'c1', oldValue: 0, newValue: -3, reason: 'lower_shift', createdAt: at(3.6) }),
        change({ id: 'c2', oldValue: -3, newValue: 0, reason: 'rollback', rollbackOf: 'c1', createdAt: at(5) }),
      ],
      observations: feedback(8.5, allPerfect),
      readings: [{ tempC: 3, recordedAt: at(7) }, { tempC: 3, recordedAt: at(8.5) }],
      now: at(8.6),
    });
    expect(rec(rollback).kind).toBe('shift_done');
  });

  it('raises by one step when rooms are too cold before any lowering', () => {
    const r = rec(house({ observations: feedback(3.5, allCold) }));
    expect(r.kind).toBe('raise_shift');
    expect(r.curve).toMatchObject({ parameter: 'shift', from: 0, to: 3 });
  });
});

describe('phase 4: slope on very cold days', () => {
  const veryCold = [
    { tempC: -10, recordedAt: at(2) },
    { tempC: -10, recordedAt: at(3.5) },
  ];

  it('reduces a too steep curve: 1.4 → 1.2 (matrix row 4)', () => {
    const r = rec(house({ readings: veryCold, observations: feedback(3.5, { wohnen: 'too_warm', kueche: 'too_warm', bad: 'perfect' }) }));
    expect(r.kind).toBe('slope_down');
    expect(r.curve).toEqual({ parameter: 'slope', from: 1.4, to: 1.2, reason: 'slope_down' });
    expect(r.hints).toContain('readjust_shift_after_slope');
  });

  it('raises a too flat curve: 1.2 → 1.3 (matrix row 5)', () => {
    const input = house({
      readings: veryCold,
      circuits: [{ id: 'hk', name: 'Heizkörper', slope: 1.2, shift: 0, shiftStep: 3 }],
      observations: feedback(3.5, allCold),
    });
    expect(rec(input).curve).toEqual({ parameter: 'slope', from: 1.2, to: 1.3, reason: 'slope_up' });
  });

  it('reports a balanced circuit when every room is perfect', () => {
    expect(rec(house({ readings: veryCold, observations: feedback(3.5, allPerfect) })).kind).toBe('balanced');
  });
});

describe('phase 5 and FR-06: valve balancing (AC 7)', () => {
  const mixed = { wohnen: 'perfect', kueche: 'too_warm', bad: 'too_cold' } as const;

  it('detects missing balancing from identical maximum settings and throttles the too-warm room', () => {
    const r = rec(house({ observations: feedback(3.5, mixed) }));
    expect(r.kind).toBe('balance');
    expect(r.hints).toContain('no_hydraulic_balance');
    expect(r.emitterActions).toEqual([
      { emitterId: 'e-kueche', roomId: 'kueche', parameter: 'valve_setting', from: 6, to: 5, reason: 'throttle' },
    ]);
    expect(r.undersizedRoomIds).toEqual([]);
  });

  it('opens a cold room whose valve is not fully open before anything else', () => {
    const input = house({ observations: feedback(3.5, mixed) });
    input.emitters = input.emitters.map((e) => (e.id === 'e-bad' ? { ...e, setting: 4 } : e));
    const r = rec(input);
    expect(r.hints).not.toContain('no_hydraulic_balance');
    expect(r.emitterActions[0]).toEqual({ emitterId: 'e-bad', roomId: 'bad', parameter: 'valve_setting', from: 4, to: 6, reason: 'open_valve' });
  });

  it('throttles one perfect room at a time when no room is too warm', () => {
    const input = house({ observations: feedback(3.5, { wohnen: 'perfect', kueche: 'perfect', bad: 'too_cold' }) });
    input.emitters = input.emitters.map((e) => (e.id === 'e-wohnen' ? { ...e, setting: 5 } : e));
    const r = rec(input);
    expect(r.emitterActions).toEqual([
      { emitterId: 'e-kueche', roomId: 'kueche', parameter: 'valve_setting', from: 6, to: 5, reason: 'throttle' },
    ]);
    expect(r.hints).toContain('one_room_at_a_time');
  });

  it('with equally open valves, throttles the room on the shorter pipe first (FR-01b)', () => {
    const input = house({ observations: feedback(3.5, { wohnen: 'perfect', kueche: 'perfect', bad: 'too_cold' }) });
    input.rooms = input.rooms.map((r) => ({ ...r, supplyLengthM: r.id === 'wohnen' ? 4 : r.id === 'kueche' ? 12 : 20 }));
    expect(rec(input).emitterActions).toEqual([
      { emitterId: 'e-wohnen', roomId: 'wohnen', parameter: 'valve_setting', from: 6, to: 5, reason: 'throttle' },
    ]);
  });

  it('suspects an undersized emitter when the coldest room stays cold after neighbours were throttled', () => {
    const input = house({
      changes: [
        change({ id: 'c1', targetType: 'emitter', targetId: 'e-kueche', parameter: 'valve_setting', oldValue: 6, newValue: 4, reason: 'throttle', createdAt: at(3.6) }),
      ],
      observations: feedback(6.8, mixed),
      readings: [{ tempC: 3, recordedAt: at(5.5) }, { tempC: 3, recordedAt: at(6.8) }],
      now: at(6.9),
    });
    input.emitters = input.emitters.map((e) => (e.id === 'e-kueche' ? { ...e, setting: 4 } : e));
    const r = rec(input);
    expect(r.kind).toBe('balance');
    expect(r.undersizedRoomIds).toEqual(['bad']);
    // workaround: raise the circuit slightly and keep throttling the warm room
    expect(r.curve).toEqual({ parameter: 'shift', from: 0, to: 1, reason: 'undersized_raise' });
    expect(r.emitterActions.map((a) => a.emitterId)).toEqual(['e-kueche']);
  });

  it('points at the pipe cross-section for undersized rooms with AFC valves', () => {
    const input = house({
      changes: [change({ id: 'c1', targetType: 'emitter', targetId: 'e-kueche', reason: 'throttle', parameter: 'valve_setting', createdAt: at(3.6) })],
      observations: feedback(6.8, mixed),
      readings: [{ tempC: 3, recordedAt: at(5.5) }, { tempC: 3, recordedAt: at(6.8) }],
      now: at(6.9),
    });
    input.emitters = input.emitters.map((e) => (e.id === 'e-bad' ? { ...e, valveType: 'afc' } : e));
    expect(rec(input).hints).toContain('afc_cross_section');
  });

  it('throttles underfloor loops on their flow meter', () => {
    const input = house({ observations: feedback(3.5, mixed) });
    input.emitters = input.emitters.map((e) =>
      e.id === 'e-kueche' ? { ...e, type: 'underfloor_loop', setting: null, scaleMax: null, flowLMin: 2 } : e,
    );
    expect(rec(input).emitterActions).toEqual([
      { emitterId: 'e-kueche', roomId: 'kueche', parameter: 'flow_l_min', from: 2, to: 1.7, reason: 'throttle' },
    ]);
  });
});

describe('process level', () => {
  const limitFound = (observations: EngineObservation[], tempC = 3) =>
    house({
      changes: [change({ id: 'c1', oldValue: -3, newValue: 0, reason: 'limit_found', createdAt: at(3.6) })],
      observations,
      readings: [{ tempC, recordedAt: at(5.5) }, { tempC, recordedAt: at(6.8) }],
      now: at(6.9),
    });

  it('is ready to complete when every room is perfect after the shift search (phase 6, D-24)', () => {
    expect(evaluateProcess(limitFound(feedback(6.8, allPerfect))).readyToComplete).toBe(true);
    expect(evaluateProcess(limitFound(feedback(6.8, { ...allPerfect, bad: 'too_warm' }))).readyToComplete).toBe(false);
  });

  it('is not ready while the shift search is still open, even with every room perfect', () => {
    const evaluation = evaluateProcess(house({ observations: feedback(3.5, allPerfect) }));
    expect(evaluation.circuits[0]!.kind).toBe('lower_shift');
    expect(evaluation.readyToComplete).toBe(false);
  });

  it('stays ready when the weather turns mild after the shift search', () => {
    const evaluation = evaluateProcess(limitFound(feedback(6.8, allPerfect), 14));
    expect(evaluation.gate.level).toBe('blocked');
    expect(evaluation.readyToComplete).toBe(true);
  });

  it('handles several circuits and ignores circuits without rooms', () => {
    const input = limitFound(feedback(6.8, allPerfect));
    input.circuits.push({ id: 'fbh', name: 'Bodenheizung', slope: 0.5, shift: 0, shiftStep: 2 });
    const evaluation = evaluateProcess(input);
    expect(evaluation.circuits.map((c) => c.kind)).toEqual(['shift_done', 'no_rooms']);
    expect(evaluation.readyToComplete).toBe(true);
  });
});

describe('stable state (D-07)', () => {
  const c1 = change({ id: 'c1', oldValue: 0, newValue: -3, reason: 'lower_shift', createdAt: at(4) });
  const rooms = ['wohnen', 'kueche', 'bad'];

  it('is stable when marked by the user', () => {
    expect(isStableAfter({ ...c1, stableAt: at(4.5) }, rooms, [c1], [], 3, at(5))).toBe(true);
  });

  it('becomes stable after the settling period with feedback and none too cold', () => {
    expect(isStableAfter(c1, rooms, [c1], feedback(7.5, allPerfect), 3, at(8))).toBe(true);
    expect(isStableAfter(c1, rooms, [c1], feedback(7.5, { wohnen: 'too_cold' }), 3, at(8))).toBe(false);
  });

  it('is not stable without any feedback or before the settling period ends', () => {
    expect(isStableAfter(c1, rooms, [c1], [], 3, at(8))).toBe(false);
    expect(isStableAfter(c1, rooms, [c1], feedback(5, allPerfect), 3, at(6))).toBe(false);
  });
});
