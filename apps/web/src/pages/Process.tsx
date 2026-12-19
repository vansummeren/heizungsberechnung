import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  FEEDBACK_VALUES,
  estimateSupplyTempC,
  type ChangeLogEntry,
  type Circuit,
  type Feedback,
  type NewChange,
  type ProcessState,
  type Room,
} from '@hb/shared';
import { ApiError, api, syncOutbox } from '../lib/api';
import { errorText } from '../lib/errors';
import { offline, useOffline, type QueuedEntry } from '../lib/offline';
import { formatDayTime, formatNumber, formatSlope, formatTemp } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Explain, Field, Input, Notice, cx } from '../components/ui';
import { Icon, PageTitle } from '../components/graphics';
import { HelpLink, HelpTextLink } from '../components/HelpLink';

type Rec = ProcessState['evaluation']['circuits'][number];
type Gate = ProcessState['evaluation']['gate'];
type Run = (fn: () => Promise<ProcessState>) => Promise<boolean>;

const GATE_TONE = { unknown: 'neutral', blocked: 'warm', warning: 'gate', released: 'perfect', very_cold: 'cold' } as const;
/** Full class names so Tailwind finds them. */
const FEEDBACK_ACTIVE = {
  too_cold: 'border-cold bg-cold/15',
  perfect: 'border-perfect bg-perfect/15',
  too_warm: 'border-warm bg-warm/15',
} as const;

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));

export function Process() {
  const { pid = '' } = useParams();
  const { t } = useTranslation();
  const state = useResource(() => api.process(pid), [pid]);
  const { queue } = useOffline();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run: Run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      state.set(await fn());
      return true;
    } catch (e) {
      setError(errorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (state.loading && !state.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  if (!state.data) return <p className="text-ink-muted">{t('error.notFound')}</p>;
  const s = state.data;
  const { process: p, house, evaluation } = s;
  const canEdit = house.role !== 'viewer';
  const active = p.status === 'active';
  // D-35: entries made offline and not sent yet are part of the state, marked as such.
  const pending = new Set(queue.filter((q) => !q.error && q.entry.processId === p.id).map((q) => q.entry.body.id));
  const refused = queue.filter((q) => q.error && q.entry.processId === p.id);
  const ctx: Ctx = { s, run, busy, canEdit, active, pending };

  return (
    <div className="space-y-5">
      <div>
        <Link to={`/haus/${house.id}`} className="text-sm text-ink-muted hover:text-ink">
          ← {house.name}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <PageTitle art="process" after={<HelpLink to="process" />}>{p.name}</PageTitle>
          <Badge tone={active ? 'perfect' : 'neutral'}>{t(`enums.processStatus.${p.status}`)}</Badge>
        </div>
      </div>

      {error && (
        <div role="alert">
          <Notice tone="warm">{error}</Notice>
        </div>
      )}

      {refused.length > 0 && <RefusedCard ctx={ctx} refused={refused} />}

      {p.status === 'completed' && (
        <Card title={t('process.completedTitle')}>
          <p>{t('process.completedText')}</p>
        </Card>
      )}

      {p.status !== 'completed' && <WeatherCard ctx={ctx} gate={evaluation.gate} />}

      {p.status === 'setup' && (
        <Card title={t('process.checklistTitle')}>
          <p className="mb-3">
            {t('process.checklistText')} <HelpTextLink to="thermostats" />
          </p>
          {canEdit && (
            <Button variant="primary" disabled={busy} onClick={() => void run(() => api.thermostatsOpened(p.id))}>
              {t('process.checklistConfirm')}
            </Button>
          )}
        </Card>
      )}

      {p.status !== 'completed' &&
        house.circuits.map((c) => {
          const rec = evaluation.circuits.find((r) => r.circuitId === c.id);
          return <CircuitCard key={c.id} ctx={ctx} circuit={c} rec={rec} gate={evaluation.gate} />;
        })}

      {active && <RoomsCard ctx={ctx} />}

      {active && house.role === 'owner' && (
        <Card title={t('process.completeTitle')}>
          {evaluation.readyToComplete ? (
            <>
              <p className="mb-3">{t('process.completeReady')}</p>
              <Button variant="primary" disabled={busy} onClick={() => void run(() => api.completeProcess(p.id))}>
                {t('process.complete')}
              </Button>
            </>
          ) : (
            <p className="text-sm text-ink-muted">{t('process.error.not_ready')}</p>
          )}
        </Card>
      )}

      <LogCard ctx={ctx} />
    </div>
  );
}

interface Ctx {
  s: ProcessState;
  run: Run;
  busy: boolean;
  canEdit: boolean;
  active: boolean;
  /** Ids of entries waiting in the outbox. */
  pending: ReadonlySet<string>;
}

// ---------------------------------------------------------------- weather

function WeatherCard({ ctx, gate }: { ctx: Ctx; gate: Gate }) {
  const { t } = useTranslation();
  const [temp, setTemp] = useState('');
  const record = async (e: FormEvent) => {
    e.preventDefault();
    const v = toNum(temp);
    if (v == null || Number.isNaN(v)) return;
    if (await ctx.run(() => api.addReading(ctx.s.process.id, { id: crypto.randomUUID(), tempC: v }))) setTemp('');
  };

  return (
    <Card
      title={t('process.weather')}
      aside={gate.latest && <span className="num text-2xl font-semibold">{formatTemp(gate.latest.tempC)}</span>}
    >
      {gate.latest && (
        <p className="-mt-2 mb-3 text-xs text-ink-muted">{t('process.recordedAt', { time: formatDayTime(gate.latest.recordedAt) })}</p>
      )}
      <Notice tone={GATE_TONE[gate.level]}>
        <strong>{t(`process.gate.${gate.level}.title`)}</strong> {t(`process.gate.${gate.level}.text`)}{' '}
        <HelpTextLink to="weather" />
      </Notice>
      {gate.latest && !gate.steady && <p className="mt-2 text-sm text-ink-muted">{t('process.notSteady')}</p>}
      {ctx.canEdit && (
        <form onSubmit={record} className="mt-3 flex items-end gap-2">
          <div className="w-40">
            <Field label={t('process.recordTemp')}>
              {(id) => <Input id={id} type="number" step="0.5" min="-40" max="45" required value={temp} onChange={(e) => setTemp(e.target.value)} />}
            </Field>
          </div>
          <Button type="submit" disabled={ctx.busy}>
            {t('process.record')}
          </Button>
        </form>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- circuits

function CircuitCard({ ctx, circuit: c, rec, gate }: { ctx: Ctx; circuit: Circuit; rec: Rec | undefined; gate: Gate }) {
  const { t } = useTranslation();
  const [override, setOverride] = useState(false);
  const { s } = ctx;
  const rooms = s.house.rooms.filter((r) => r.circuitId === c.id);
  const roomName = (id: string) => s.house.rooms.find((r) => r.id === id)?.name ?? '?';
  const shiftName = c.shiftLabel ?? t('terms.shift');
  const slopeName = c.slopeLabel ?? t('terms.slope');
  // In a sentence: "die Parallelverschiebung", or the controller's own word in quotes
  // («Niveau»), whose grammatical gender the app cannot know.
  const shiftObject = c.shiftLabel ? t('terms.quoted', { name: c.shiftLabel }) : t('terms.shiftObject');
  const slopeObject = c.slopeLabel ? t('terms.quoted', { name: c.slopeLabel }) : t('terms.slopeObject');
  const needsOverride = gate.level === 'warning';
  const canApply = ctx.canEdit && ctx.active && (!needsOverride || override);
  const outdoor = gate.latest?.tempC;

  const apply = (change: Omit<NewChange, 'id' | 'gateOverride'>) =>
    ctx.run(() => api.addChange(s.process.id, { id: crypto.randomUUID(), gateOverride: needsOverride && override, ...change }));

  const emitter = (id: string) => s.house.rooms.flatMap((r) => r.emitters).find((e) => e.id === id);

  return (
    <Card title={c.name} aside={<Badge tone={c.status === 'balanced' ? 'perfect' : 'neutral'}>{t(`enums.circuitStatus.${c.status}`)}</Badge>}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-xs text-ink-muted">{slopeName}</div>
          <div className="num text-xl font-semibold">{formatSlope(c.slope)}</div>
        </div>
        <div>
          <div className="text-xs text-ink-muted">{shiftName}</div>
          <div className="num text-xl font-semibold">{formatNumber(c.shift, true)}</div>
        </div>
      </div>
      {outdoor != null && c.slope != null && (
        <p className="num mt-2 text-sm text-ink-muted">
          {t('process.estimatedSupply', {
            temp: formatTemp(outdoor),
            supply: formatTemp(estimateSupplyTempC(c.slope, c.shift ?? 0, outdoor), 0),
            estimate: t('common.estimate'),
          })}
        </p>
      )}

      {rec && (
        <div className="mt-4 space-y-3 border-t border-hairline pt-4">
          <h3 className="flex items-baseline justify-between gap-2 text-xs font-medium uppercase tracking-wide text-ink-muted">
            {t('process.recommendation')}
            <span className="normal-case tracking-normal">
              <HelpTextLink to="recommendation" />
            </span>
          </h3>
          <p className="font-medium">
            {t(`process.rec.${rec.kind}`, {
              shift: shiftObject,
              slope: slopeObject,
              date: rec.waitUntil ? formatDayTime(rec.waitUntil) : '',
              rooms: rec.missingRoomIds.map(roomName).join(', '),
            })}
          </p>
          {rec.kind === 'lower_shift' && <p className="text-sm text-ink-muted">{t('process.rec.lower_shift_detail')}</p>}

          {rec.curve && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-3">
              <div className="num">
                {t(`enums.parameter.${rec.curve.parameter}`)}{' '}
                <strong>
                  {fmt(rec.curve.parameter, rec.curve.from)} → {fmt(rec.curve.parameter, rec.curve.to)}
                </strong>
                {rec.curve.alternative != null && (
                  <span className="ml-2 text-sm text-ink-muted">
                    {t('process.alternative', { value: fmt(rec.curve.parameter, rec.curve.alternative) })}
                  </span>
                )}
              </div>
              {ctx.canEdit && ctx.active && (
                <Button
                  variant="primary"
                  disabled={ctx.busy || !canApply}
                  onClick={() =>
                    void apply({
                      targetType: 'circuit',
                      targetId: c.id,
                      parameter: rec.curve!.parameter,
                      newValue: rec.curve!.to,
                      reason: rec.curve!.reason,
                      expectedVersion: c.version,
                    })
                  }
                >
                  {t('process.applyChange')}
                </Button>
              )}
            </div>
          )}

          {rec.emitterActions.map((a) => {
            const em = emitter(a.emitterId);
            return (
              <div key={a.emitterId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-3">
                <span className="num">
                  {t('process.throttle', {
                    room: roomName(a.roomId),
                    parameter: t(`enums.parameter.${a.parameter}`),
                    from: formatNumber(a.from),
                    to: formatNumber(a.to),
                  })}
                </span>
                {ctx.canEdit && ctx.active && (
                  <Button
                    variant="primary"
                    disabled={ctx.busy || !canApply}
                    onClick={() =>
                      void apply({
                        targetType: 'emitter',
                        targetId: a.emitterId,
                        parameter: a.parameter,
                        newValue: a.to,
                        reason: a.reason,
                        ...(em ? { expectedVersion: em.version } : {}),
                      })
                    }
                  >
                    {t('process.applyChange')}
                  </Button>
                )}
              </div>
            );
          })}

          {rec.undersizedRoomIds.length > 0 && (
            <Notice tone="cold">
              <p>{t('process.undersized', { rooms: rec.undersizedRoomIds.map(roomName).join(', ') })}</p>
              <p className="mt-1">
                {t('process.undersizedChoice')} <HelpTextLink to="undersized" />
              </p>
              {ctx.canEdit && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {rec.undersizedRoomIds.map((id) => {
                    const room = s.house.rooms.find((r) => r.id === id);
                    if (!room) return null;
                    return (
                      <Button
                        key={id}
                        disabled={ctx.busy}
                        onClick={() => void ctx.run(() => api.setUndersized(s.process.id, id, !room.undersizedSuspect))}
                      >
                        {room.name}: {room.undersizedSuspect ? t('process.unmarkUndersized') : t('process.markUndersized')}
                      </Button>
                    );
                  })}
                </div>
              )}
            </Notice>
          )}

          {(rec.curve || rec.emitterActions.length > 0) && needsOverride && ctx.canEdit && ctx.active && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="size-4" />
              {t('process.override')}
            </label>
          )}

          {rec.hints.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink-muted">
              {rec.hints.map((h) => (
                <li key={h}>{t(`process.hint.${h}`)}</li>
              ))}
            </ul>
          )}
          {(rec.curve || rec.emitterActions.length > 0) && <p className="text-xs text-ink-muted">{t('process.beforeChange')}</p>}
        </div>
      )}

      {ctx.canEdit && ctx.active && (
        <div className="mt-4">
          <Explain term={t('process.manualChange')}>
            <ManualChange ctx={ctx} circuit={c} rooms={rooms} needsOverride={needsOverride} override={override} />
          </Explain>
        </div>
      )}
    </Card>
  );
}

function fmt(parameter: 'shift' | 'slope', v: number): string {
  return parameter === 'slope' ? formatSlope(v) : formatNumber(v, true);
}

/** Free change of a curve value or a valve, for anything the recommendation does not cover. */
function ManualChange({ ctx, circuit: c, rooms, needsOverride, override }: { ctx: Ctx; circuit: Circuit; rooms: Room[]; needsOverride: boolean; override: boolean }) {
  const { t } = useTranslation();
  const targets = [
    { key: `c:slope`, label: c.slopeLabel ?? t('terms.slope'), current: c.slope, targetType: 'circuit' as const, targetId: c.id, parameter: 'slope' as const, version: c.version },
    { key: `c:shift`, label: c.shiftLabel ?? t('terms.shift'), current: c.shift, targetType: 'circuit' as const, targetId: c.id, parameter: 'shift' as const, version: c.version },
    ...rooms.flatMap((r) =>
      r.emitters.map((e) => {
        const parameter = e.type === 'underfloor_loop' && e.flowLMin != null ? ('flow_l_min' as const) : ('valve_setting' as const);
        return {
          key: e.id,
          label: `${r.name} – ${e.name ?? t(`enums.emitter.${e.type}`)}`,
          current: parameter === 'flow_l_min' ? e.flowLMin : e.setting,
          targetType: 'emitter' as const,
          targetId: e.id,
          parameter,
          version: e.version,
        };
      }),
    ),
  ];
  const [key, setKey] = useState(targets[0]!.key);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const target = targets.find((x) => x.key === key) ?? targets[0]!;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v = toNum(value);
    if (v == null || Number.isNaN(v)) return;
    const ok = await ctx.run(() =>
      api.addChange(ctx.s.process.id, {
        id: crypto.randomUUID(),
        targetType: target.targetType,
        targetId: target.targetId,
        parameter: target.parameter,
        newValue: v,
        reason: 'manual',
        note: note || null,
        gateOverride: needsOverride && override,
        expectedVersion: target.version,
      }),
    );
    if (ok) {
      setValue('');
      setNote('');
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[2fr_1fr]">
      <Field label={t('process.changeTarget')}>
        {(id) => (
          <select id={id} value={key} onChange={(e) => setKey(e.target.value)} className="min-h-11 w-full rounded-lg border border-hairline bg-surface-raised px-3">
            {targets.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label} ({x.current == null ? '–' : formatNumber(x.current)})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t('process.newValue')}>
        {(id) => <Input id={id} type="number" step="0.05" required value={value} onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <div className="sm:col-span-2">
        <Field label={t('process.note')} hint={t('common.optional')}>
          {(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
      <div>
        <Button type="submit" variant="primary" disabled={ctx.busy || (needsOverride && !override)}>
          {t('process.applyChange')}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- room feedback

function RoomsCard({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation();
  const { s } = ctx;
  const [valvesOpen, setValvesOpen] = useState(true);
  const latest = (roomId: string) =>
    s.observations.filter((o) => o.roomId === roomId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const send = (room: Room, feedback: Feedback) =>
    void ctx.run(() => api.addObservation(s.process.id, { id: crypto.randomUUID(), roomId: room.id, feedback, valvesOpen }));

  return (
    <Card title={t('process.rooms')}>
      <p className="mb-3 text-sm text-ink-muted">{t('process.roomsHint')}</p>
      {ctx.canEdit && (
        <label className="mb-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={valvesOpen} onChange={(e) => setValvesOpen(e.target.checked)} className="size-4" />
          {t('process.valvesOpen')}
        </label>
      )}
      <ul className="divide-y divide-hairline">
        {s.house.rooms
          .filter((r) => r.circuitId)
          .map((room) => {
            const last = latest(room.id);
            return (
              <li key={room.id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {room.name}
                    {room.undersizedSuspect && <span className="ml-2"><Badge tone="cold">{t('process.undersizedMarked')}</Badge></span>}
                  </span>
                  {last && (
                    <span className="text-xs text-ink-muted">
                      {t('process.lastFeedback', { feedback: t(`enums.feedback.${last.feedback}`), time: formatDayTime(last.createdAt) })}
                      {ctx.pending.has(last.id) && <span className="ml-2"><Badge tone="gate">{t('offline.notSent')}</Badge></span>}
                    </span>
                  )}
                </div>
                {ctx.canEdit && (
                  <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label={room.name}>
                    {FEEDBACK_VALUES.map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={ctx.busy}
                        onClick={() => send(room, f)}
                        aria-pressed={last?.feedback === f}
                        className={cx(
                          'min-h-11 rounded-lg border text-sm font-medium transition-colors disabled:opacity-50',
                          last?.feedback === f ? `${FEEDBACK_ACTIVE[f]} text-ink` : 'border-hairline hover:bg-surface',
                        )}
                      >
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Icon name={f} className="h-4 w-4" />
                          {t(`enums.feedback.${f}`)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- change log

function LogCard({ ctx }: { ctx: Ctx }) {
  const { t } = useTranslation();
  const { s } = ctx;
  const changes = [...s.changes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const targetName = (c: ChangeLogEntry) => {
    if (c.targetType === 'circuit') return s.house.circuits.find((x) => x.id === c.targetId)?.name ?? '?';
    const room = s.house.rooms.find((r) => r.emitters.some((e) => e.id === c.targetId));
    return room?.name ?? '?';
  };
  const value = (c: ChangeLogEntry, v: number | null) =>
    c.parameter === 'slope' ? formatSlope(v) : formatNumber(v, c.parameter === 'shift');

  return (
    <Card title={t('process.log')}>
      {changes.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('process.logEmpty')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {changes.map((c) => (
            <li key={c.id} className={cx('py-3', c.rolledBack && 'opacity-60')}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <span className="font-medium">{targetName(c)}</span> · {t(`enums.parameter.${c.parameter}`)}{' '}
                  <span className="num font-semibold">
                    {value(c, c.oldValue)} → {value(c, c.newValue)}
                  </span>
                </span>
                <span className="num text-xs text-ink-muted">
                  {formatDayTime(c.createdAt)} · {formatTemp(c.outdoorTempC)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <Badge>{t(`enums.reason.${c.reason}`)}</Badge>
                {c.stable && <Badge tone="perfect">{t('process.stable')}</Badge>}
                {c.rolledBack && <Badge>{t('process.rolledBack')}</Badge>}
                {ctx.pending.has(c.id) && <Badge tone="gate">{t('offline.notSent')}</Badge>}
                {c.gateOverride && <Badge tone="gate">{t('process.gateOverride')}</Badge>}
                {c.createdByName && <span className="text-ink-muted">{c.createdByName}</span>}
                {c.note && <span className="text-ink-muted">„{c.note}“</span>}
              </div>
              {ctx.canEdit && ctx.active && !c.rolledBack && c.reason !== 'rollback' && (
                <div className="mt-2 flex gap-2">
                  <Button variant="ghost" className="min-h-8 px-2" disabled={ctx.busy} onClick={() => void ctx.run(() => api.rollback(s.process.id, c.id))}>
                    {t('process.rollback')}
                  </Button>
                  {!c.stable && c.targetType === 'circuit' && !ctx.pending.has(c.id) && (
                    <Button variant="ghost" className="min-h-8 px-2" disabled={ctx.busy} onClick={() => void ctx.run(() => api.markStable(s.process.id, c.id))}>
                      {t('process.markStable')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- refused offline entries (D-35)

/**
 * Entries made offline that the server refused when they were sent (e.g. someone else
 * changed the value in the meantime, or the weather did not allow the change). They
 * stay until the person discards them; a version conflict can be sent again as is.
 */
function RefusedCard({ ctx, refused }: { ctx: Ctx; refused: QueuedEntry[] }) {
  const { t } = useTranslation();
  const { s } = ctx;
  const roomName = (id: string) => s.house.rooms.find((r) => r.id === id)?.name ?? '?';
  const targetName = (type: 'circuit' | 'emitter', id: string) =>
    type === 'circuit'
      ? (s.house.circuits.find((c) => c.id === id)?.name ?? '?')
      : (s.house.rooms.find((r) => r.emitters.some((e) => e.id === id))?.name ?? '?');

  const describe = ({ entry: e }: QueuedEntry): string => {
    switch (e.kind) {
      case 'reading':
        return t('offline.entry.reading', { temp: formatTemp(e.body.tempC) });
      case 'observation':
        return t('offline.entry.observation', { room: roomName(e.body.roomId), feedback: t(`enums.feedback.${e.body.feedback}`) });
      case 'change':
        return t('offline.entry.change', {
          target: targetName(e.body.targetType, e.body.targetId),
          parameter: t(`enums.parameter.${e.body.parameter}`),
          value: formatNumber(e.body.newValue),
        });
      case 'rollback':
        return t('offline.entry.rollback');
    }
  };
  const when = (q: QueuedEntry) => ('recordedAt' in q.entry.body ? q.entry.body.recordedAt : q.entry.body.createdAt);

  const sendAnyway = (q: QueuedEntry) => {
    offline.retry(q.entry.body.id, (e) => {
      if (e.kind !== 'change') return e;
      const { expectedVersion: _v, ...body } = e.body;
      return { ...e, body };
    });
    void syncOutbox();
  };

  return (
    <Card title={t('offline.refusedTitle')}>
      <p className="mb-3 text-sm text-ink-muted">
        {t('offline.refusedText')} <HelpTextLink to="offline" />
      </p>
      <ul className="divide-y divide-hairline">
        {refused.map((q) => (
          <li key={q.entry.body.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{describe(q)}</span>
              <span className="num text-xs text-ink-muted">{formatDayTime(when(q))}</span>
            </div>
            <Notice tone="warm">{errorText(t, new ApiError(q.error!.status, q.error!.code, q.error!.details))}</Notice>
            <div className="flex flex-wrap gap-2">
              {q.error!.code === 'conflict' && (
                <Button className="min-h-8 px-2" onClick={() => sendAnyway(q)}>
                  {t('offline.sendAnyway')}
                </Button>
              )}
              <Button variant="danger" className="min-h-8 px-2" onClick={() => window.confirm(t('offline.discardConfirm')) && offline.remove(q.entry.body.id)}>
                {t('offline.discard')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
