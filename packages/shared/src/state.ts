import type {
  ChangeLogEntry,
  HouseDetail,
  NewChange,
  NewObservation,
  NewReading,
  ObservationDto,
  OutdoorReadingDto,
  ProcessState,
  ProcessSummary,
  Serialized,
} from './api.js';
import { circuitChanges, isStableAfter } from './engine/feedback.js';
import { evaluateProcess } from './engine/recommend.js';
import { evaluateWeatherGate } from './engine/weather.js';
import type { ChangeParameter } from './index.js';
import type { EngineChange, EngineInput } from './engine/types.js';
import { supplyLengths } from './network.js';

/** A change log row as stored; `stable` and `rolledBack` are derived. */
export type ChangeRecord = Omit<ChangeLogEntry, 'stable' | 'rolledBack'>;

/** The stored facts of a process; everything else in ProcessState is derived from them. */
export interface ProcessRecords {
  process: ProcessSummary;
  house: HouseDetail;
  readings: OutdoorReadingDto[];
  changes: ChangeRecord[];
  observations: ObservationDto[];
}

const date = (iso: string) => new Date(iso);
const byTime = <T>(key: (x: T) => string) => (a: T, b: T) => key(a).localeCompare(key(b));

function engineInput(r: ProcessRecords, now: Date): EngineInput {
  const { house, process } = r;
  const lengths = supplyLengths(house);
  return {
    process: {
      settlingDays: process.settlingDays,
      thermostatsOpenedAt: process.thermostatsOpenedAt ? date(process.thermostatsOpenedAt) : null,
    },
    circuits: house.circuits.map((c) => ({ id: c.id, name: c.name, slope: c.slope, shift: c.shift, shiftStep: c.shiftStep })),
    rooms: house.rooms.map((x) => ({
      id: x.id,
      name: x.name,
      circuitId: x.circuitId,
      supplyLengthM: lengths.get(x.id)?.lengthM ?? null,
    })),
    emitters: house.rooms.flatMap((x) =>
      x.emitters.map((e) => ({
        id: e.id,
        roomId: e.roomId,
        type: e.type,
        valveType: e.valveType,
        setting: e.setting,
        scaleMax: e.scaleMax,
        flowLMin: e.flowLMin,
      })),
    ),
    observations: r.observations.map((o) => ({ roomId: o.roomId, feedback: o.feedback, valvesOpen: o.valvesOpen, createdAt: date(o.createdAt) })),
    changes: r.changes.map((c) => ({
      id: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
      parameter: c.parameter,
      oldValue: c.oldValue,
      newValue: c.newValue,
      reason: c.reason,
      rollbackOf: c.rollbackOf,
      stableAt: c.stableAt ? date(c.stableAt) : null,
      createdAt: date(c.createdAt),
    })),
    readings: r.readings.map((x) => ({ tempC: x.tempC, recordedAt: date(x.recordedAt) })),
    now,
  };
}

/**
 * The process screen's state from the stored records: engine evaluation plus the
 * derived flags of each change. Runs on the server for every response and in the
 * browser on cached records plus entries not sent yet (D-35), so both show the same.
 */
export function buildProcessState(records: ProcessRecords, now: Date): ProcessState {
  const r: ProcessRecords = {
    ...records,
    readings: [...records.readings].sort(byTime((x) => x.recordedAt)),
    changes: [...records.changes].sort(byTime((x) => x.createdAt)),
    observations: [...records.observations].sort(byTime((x) => x.createdAt)),
  };
  const input = engineInput(r, now);
  const evaluation = evaluateProcess(input);

  // Stable flag per change (D-07, D-18), judged within its circuit's history.
  const roomCircuit = new Map(r.house.rooms.map((x) => [x.id, x.circuitId]));
  const emitterCircuit = new Map(r.house.rooms.flatMap((x) => x.emitters.map((e) => [e.id, x.circuitId] as const)));
  const rolledBack = new Set(r.changes.map((c) => c.rollbackOf).filter(Boolean));
  const changes: ChangeLogEntry[] = r.changes.map((c) => {
    const circuitId = c.targetType === 'circuit' ? c.targetId : (emitterCircuit.get(c.targetId) ?? null);
    const engineChange = input.changes.find((e) => e.id === c.id) as EngineChange;
    const stable =
      circuitId != null &&
      isStableAfter(
        engineChange,
        [...roomCircuit].filter(([, cid]) => cid === circuitId).map(([rid]) => rid),
        circuitChanges(circuitId, input.changes, input.rooms, input.emitters),
        input.observations,
        r.process.settlingDays,
        now,
      );
    return { ...c, rolledBack: rolledBack.has(c.id), stable };
  });

  return {
    process: r.process,
    house: r.house,
    readings: r.readings,
    changes,
    observations: r.observations,
    evaluation: JSON.parse(JSON.stringify(evaluation)) as Serialized<typeof evaluation>,
  };
}

// ---------------------------------------------------------------- offline entries (D-35)

/** An entry recorded while offline, in the order it was made. Bodies are what the API takes. */
export type PendingEntry =
  | { kind: 'reading'; processId: string; body: NewReading & { recordedAt: string } }
  | { kind: 'observation'; processId: string; body: NewObservation & { createdAt: string } }
  | { kind: 'change'; processId: string; body: NewChange & { createdAt: string } }
  | { kind: 'rollback'; processId: string; changeId: string; body: { id: string; createdAt: string } };

export const pendingId = (e: PendingEntry) => e.body.id;

const FIELD: Record<ChangeParameter, 'slope' | 'shift' | 'setting' | 'flowLMin'> = {
  slope: 'slope',
  shift: 'shift',
  valve_setting: 'setting',
  flow_l_min: 'flowLMin',
};

type Target = { version: number } & Partial<Record<'slope' | 'shift' | 'setting' | 'flowLMin', number | null>>;

function targetOf(house: HouseDetail, type: ChangeRecord['targetType'], id: string): Target | undefined {
  if (type === 'circuit') return house.circuits.find((c) => c.id === id);
  return house.rooms.flatMap((r) => r.emitters).find((e) => e.id === id);
}

function outdoorAt(readings: OutdoorReadingDto[], at: string): number | null {
  const before = readings.filter((r) => r.recordedAt <= at).sort(byTime((r) => r.recordedAt));
  return before.at(-1)?.tempC ?? null;
}

/**
 * Applies entries not sent yet to a process state, the way the server will when they
 * arrive: readings and feedback are added, a change sets its value and is logged with
 * the value before it, a rollback restores that value. Entries the state already
 * contains (sent, but the state was loaded before) are skipped. Entries the server
 * would refuse anyway (unknown target, change rolled back already) are left out; the
 * server decides when they are sent.
 */
export function applyPending(
  state: ProcessState,
  pending: readonly PendingEntry[],
  now: Date,
  me: { id: string; name: string | null } | null = null,
): ProcessState {
  const mine = pending.filter((e) => e.processId === state.process.id);
  if (mine.length === 0) return state;

  const r: ProcessRecords = structuredClone({
    process: state.process,
    house: state.house,
    readings: state.readings,
    changes: state.changes.map(({ stable: _s, rolledBack: _r, ...c }) => c),
    observations: state.observations,
  });
  const known = new Set([...r.readings, ...r.changes, ...r.observations].map((x) => x.id));

  for (const e of mine) {
    if (known.has(e.body.id)) continue;
    known.add(e.body.id);
    if (e.kind === 'reading') {
      r.readings.push({ id: e.body.id, tempC: e.body.tempC, recordedAt: e.body.recordedAt });
    } else if (e.kind === 'observation') {
      const b = e.body;
      r.observations.push({
        id: b.id,
        roomId: b.roomId,
        outdoorTempC: outdoorAt(r.readings, b.createdAt),
        feedback: b.feedback,
        measuredTempC: b.measuredTempC ?? null,
        valvesOpen: b.valvesOpen,
        note: b.note ?? null,
        createdAt: b.createdAt,
      });
    } else if (e.kind === 'change') {
      const b = e.body;
      const target = targetOf(r.house, b.targetType, b.targetId);
      if (!target) continue;
      const field = FIELD[b.parameter];
      const oldValue = target[field] ?? null;
      target[field] = b.newValue;
      target.version += 1;
      const gate = evaluateWeatherGate(
        r.readings.map((x) => ({ tempC: x.tempC, recordedAt: date(x.recordedAt) })),
        date(b.createdAt),
      );
      r.changes.push({
        id: b.id,
        targetType: b.targetType,
        targetId: b.targetId,
        parameter: b.parameter,
        oldValue,
        newValue: b.newValue,
        outdoorTempC: outdoorAt(r.readings, b.createdAt),
        note: b.note ?? null,
        reason: b.reason,
        rollbackOf: null,
        gateOverride: gate.level === 'warning' && (b.gateOverride ?? false),
        stableAt: null,
        createdBy: me?.id ?? null,
        createdByName: me?.name ?? null,
        createdAt: b.createdAt,
      });
    } else {
      const orig = r.changes.find((c) => c.id === e.changeId);
      if (!orig || r.changes.some((c) => c.rollbackOf === e.changeId)) continue;
      const target = targetOf(r.house, orig.targetType, orig.targetId);
      if (!target) continue;
      const field = FIELD[orig.parameter];
      target[field] = orig.oldValue;
      target.version += 1;
      r.changes.push({
        id: e.body.id,
        targetType: orig.targetType,
        targetId: orig.targetId,
        parameter: orig.parameter,
        oldValue: orig.newValue,
        newValue: orig.oldValue,
        outdoorTempC: outdoorAt(r.readings, e.body.createdAt),
        note: null,
        reason: 'rollback',
        rollbackOf: orig.id,
        gateOverride: false,
        stableAt: null,
        createdBy: me?.id ?? null,
        createdByName: me?.name ?? null,
        createdAt: e.body.createdAt,
      });
    }
  }
  return buildProcessState(r, now);
}
