import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  EMITTER_TYPES,
  GENERATOR_TYPES,
  SUPPLY_LEVELS,
  VALVE_TYPES,
  suggestedStartSlope,
  type EmitterType,
  type GeneratorType,
  type HouseDetail,
  type Room,
  type SupplyLevel,
  type ValveType,
} from '@hb/shared';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { formatDateTime, formatNumber, formatSlope, formatTemp } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Explain, Field, Input, Notice, Select } from '../components/ui';

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));

// Every card's mutation returns the whole house. Responses can arrive out of
// order (two cards saved in quick succession), so only the response to the
// most recently started mutation that has come back so far is applied; an
// older one arriving later would drop the newer change from the screen.
let started = 0;
let applied = 0;

/** Runs a mutation that returns the new house, shows errors inline. */
function useMutation(setHouse: (h: HouseDetail) => void) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<HouseDetail>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const seq = ++started;
    try {
      const house = await fn();
      if (seq > applied) {
        applied = seq;
        setHouse(house);
      }
      return true;
    } catch (e) {
      setError(errorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
}

export function House() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const house = useResource(() => api.house(id), [id]);
  // D-30: the house opens read-only; edit mode belongs to this house and this visit
  // only. Leaving it remounts the cards (new key), which drops unsaved input.
  const [editing, setEditing] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  if (house.loading && !house.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  if (!house.data) return <p className="text-ink-muted">{t('error.notFound')}</p>;
  const h = house.data;
  const isOwner = h.role === 'owner';
  const canEdit = isOwner && editing === h.id;
  const toggleEdit = () => {
    if (canEdit) {
      setEditing(null);
      setRound((r) => r + 1);
    } else {
      setEditing(h.id);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <Link to="/" className="text-sm text-ink-muted hover:text-ink">
          ← {t('common.back')}
        </Link>
        <div className="mt-1 flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{h.name}</h1>
          {isOwner && (
            <Button variant={canEdit ? 'primary' : 'secondary'} className="shrink-0" onClick={toggleEdit}>
              {canEdit ? t('house.editDone') : t('house.edit')}
            </Button>
          )}
        </div>
        <p className="text-ink-muted">{t('house.quickStart')}</p>
        {isOwner && !canEdit && h.circuits.length === 0 && (
          <div className="mt-3">
            <Notice>{t('house.editHint')}</Notice>
          </div>
        )}
      </div>
      <Processes house={h} />
      <GeneratorCard key={`g${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
      <CircuitsCard key={`c${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
      <RoomsCard key={`r${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
    </div>
  );
}

// ---------------------------------------------------------------- processes

function Processes({ house }: { house: HouseDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const ready = house.circuits.length > 0 && house.rooms.some((r) => r.circuitId);
  const active = house.processes.find((p) => p.status === 'active' || p.status === 'setup');

  const start = async () => {
    try {
      const p = await api.createProcess(house.id, { name: t('house.processNameDefault', { year: new Date().getFullYear() }) });
      navigate(`/abgleich/${p.id}`);
    } catch (e) {
      setError(errorText(t, e));
    }
  };

  return (
    <Card title={t('house.processes')}>
      {house.processes.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('house.noProcesses')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {house.processes.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <Link to={`/abgleich/${p.id}`} className="font-medium hover:underline">
                  {p.name}
                </Link>
                <div className="num text-xs text-ink-muted">{formatDateTime(p.startedAt ?? p.createdAt)}</div>
              </div>
              <Badge tone={p.status === 'active' ? 'perfect' : 'neutral'}>{t(`enums.processStatus.${p.status}`)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {house.role === 'owner' && !active && (
        <div className="mt-3 space-y-2">
          <Button variant="primary" onClick={start} disabled={!ready}>
            {t('house.newProcess')}
          </Button>
          {!ready && <p className="text-sm text-ink-muted">{t('house.readyHint')}</p>}
        </div>
      )}
      {error && <div className="mt-2"><Notice tone="warm">{error}</Notice></div>}
    </Card>
  );
}

// ---------------------------------------------------------------- generator

function GeneratorCard({ house, setHouse, canEdit }: { house: HouseDetail; setHouse: (h: HouseDetail) => void; canEdit: boolean }) {
  const { t } = useTranslation();
  const m = useMutation(setHouse);
  const g = house.generators[0];
  const [type, setType] = useState<GeneratorType>(g?.type ?? 'gas');
  const [manufacturer, setManufacturer] = useState(g?.manufacturer ?? '');
  const [model, setModel] = useState(g?.model ?? '');
  const [notes, setNotes] = useState(g?.manualNotes ?? '');

  const save = (e: FormEvent) => {
    e.preventDefault();
    const body = { type, manufacturer: manufacturer || null, model: model || null, manualNotes: notes || null };
    void m.run(() => (g ? api.updateGenerator(g.id, body) : api.addGenerator(house.id, body)));
  };

  return (
    <Card title={t('house.generator')}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-3">
        <Field label={t('house.generatorType')}>
          {(id) => (
            <Select id={id} value={type} disabled={!canEdit} onChange={(e) => setType(e.target.value as GeneratorType)}>
              {GENERATOR_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`enums.generator.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('house.manufacturer')}>
          {(id) => <Input id={id} value={manufacturer} disabled={!canEdit} onChange={(e) => setManufacturer(e.target.value)} />}
        </Field>
        <Field label={t('house.model')}>
          {(id) => <Input id={id} value={model} disabled={!canEdit} onChange={(e) => setModel(e.target.value)} />}
        </Field>
        <div className="sm:col-span-3">
          <Field label={t('house.manualNotes')} hint={t('house.manualNotesHint')}>
            {(id) => <Input id={id} value={notes} disabled={!canEdit} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </div>
        {canEdit && (
          <div className="sm:col-span-3">
            <Button type="submit" variant="primary" disabled={m.busy}>
              {t('common.save')}
            </Button>
          </div>
        )}
      </form>
      <div className="mt-3">
        <Notice>{t('terms.terminologyNotice')}</Notice>
      </div>
      {m.error && <div className="mt-2"><Notice tone="warm">{m.error}</Notice></div>}
    </Card>
  );
}

// ---------------------------------------------------------------- circuits

function CircuitsCard({ house, setHouse, canEdit }: { house: HouseDetail; setHouse: (h: HouseDetail) => void; canEdit: boolean }) {
  const { t } = useTranslation();
  const m = useMutation(setHouse);
  const [name, setName] = useState('');
  const [supplyLevel, setSupplyLevel] = useState<SupplyLevel>('high');
  const suggestion = suggestedStartSlope(supplyLevel === 'low' ? 'underfloor' : 'radiator', house.insulationGrade);
  const [slope, setSlope] = useState('');
  const [shift, setShift] = useState('0');
  const [shiftStep, setShiftStep] = useState('3');
  const [slopeLabel, setSlopeLabel] = useState('');
  const [shiftLabel, setShiftLabel] = useState('');

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await m.run(() =>
      api.addCircuit(house.id, {
        name,
        supplyLevel,
        slope: toNum(slope) ?? suggestion,
        shift: toNum(shift),
        shiftStep: toNum(shiftStep) ?? 3,
        slopeLabel: slopeLabel || null,
        shiftLabel: shiftLabel || null,
        sortOrder: house.circuits.length,
      }),
    );
    if (ok) {
      setName('');
      setSlope('');
    }
  };

  return (
    <Card title={t('house.circuits')}>
      <p className="mb-3 text-sm text-ink-muted">{t('house.circuitsHint')}</p>
      {house.circuits.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('house.noCircuits')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {house.circuits.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div>
                <div className="font-medium">{c.name}</div>
                <div className="text-xs text-ink-muted">{t(`enums.supply.${c.supplyLevel}`)}</div>
              </div>
              <div className="num flex gap-4 text-sm">
                <span>
                  {c.slopeLabel ?? t('terms.slope')} <strong>{formatSlope(c.slope)}</strong>
                </span>
                <span>
                  {c.shiftLabel ?? t('terms.shift')} <strong>{formatNumber(c.shift, true)}</strong>
                </span>
                {canEdit && (
                  <Button variant="danger" className="min-h-8 px-2" onClick={() => void m.run(() => api.deleteCircuit(c.id))}>
                    {t('common.delete')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <form onSubmit={add} className="mt-4 grid gap-3 border-t border-hairline pt-4 sm:grid-cols-3">
          <Field label={t('house.circuitName')}>
            {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required placeholder="Heizkörper" />}
          </Field>
          <Field label={t('house.supplyLevel')}>
            {(id) => (
              <Select id={id} value={supplyLevel} onChange={(e) => setSupplyLevel(e.target.value as SupplyLevel)}>
                {SUPPLY_LEVELS.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.supply.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={`${t('terms.slope')} (${t('terms.slopeSynonyms')})`} hint={t('house.suggestedSlope', { value: formatSlope(suggestion) })}>
            {(id) => <Input id={id} type="number" step="0.05" min="0" max="5" value={slope} placeholder={formatSlope(suggestion)} onChange={(e) => setSlope(e.target.value)} />}
          </Field>
          <Field label={`${t('terms.shift')} (${t('terms.shiftSynonyms')})`}>
            {(id) => <Input id={id} type="number" step="0.5" value={shift} onChange={(e) => setShift(e.target.value)} />}
          </Field>
          <Field label={t('house.shiftStep')}>
            {(id) => <Input id={id} type="number" step="0.5" min="0.5" value={shiftStep} onChange={(e) => setShiftStep(e.target.value)} />}
          </Field>
          <div />
          <Field label={t('house.slopeLabel')} hint={t('common.optional')}>
            {(id) => <Input id={id} value={slopeLabel} onChange={(e) => setSlopeLabel(e.target.value)} placeholder="Neigung" />}
          </Field>
          <Field label={t('house.shiftLabel')} hint={t('common.optional')}>
            {(id) => <Input id={id} value={shiftLabel} onChange={(e) => setShiftLabel(e.target.value)} placeholder="Niveau" />}
          </Field>
          <div className="flex items-end">
            <Button type="submit" variant="primary" disabled={m.busy || !name.trim()}>
              {t('house.addCircuit')}
            </Button>
          </div>
          <div className="sm:col-span-3 grid gap-1">
            <Explain term={t('terms.slope')}>{t('terms.slopeHelp')}</Explain>
            <Explain term={t('terms.shift')}>{t('terms.shiftHelp')}</Explain>
          </div>
        </form>
      )}
      {m.error && <div className="mt-2"><Notice tone="warm">{m.error}</Notice></div>}
    </Card>
  );
}

// ---------------------------------------------------------------- rooms

function RoomsCard({ house, setHouse, canEdit }: { house: HouseDetail; setHouse: (h: HouseDetail) => void; canEdit: boolean }) {
  const { t } = useTranslation();
  const m = useMutation(setHouse);
  const [name, setName] = useState('');
  const [floorLabel, setFloorLabel] = useState('');
  const [circuitChoice, setCircuitId] = useState<string | null>(null);
  const circuitId = circuitChoice ?? house.circuits[0]?.id ?? '';
  const [target, setTarget] = useState('21');

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await m.run(() =>
      api.addRoom(house.id, {
        name,
        floorLabel: floorLabel || null,
        circuitId: circuitId || null,
        targetTempC: toNum(target) ?? 20,
        sortOrder: house.rooms.length,
      }),
    );
    if (ok) setName('');
  };

  const groups: { key: string; title: string; rooms: Room[] }[] = [
    ...house.circuits.map((c) => ({ key: c.id, title: c.name, rooms: house.rooms.filter((r) => r.circuitId === c.id) })),
    { key: 'none', title: t('house.unassigned'), rooms: house.rooms.filter((r) => !r.circuitId) },
  ].filter((g) => g.rooms.length > 0);

  return (
    <Card title={t('house.rooms')}>
      {house.rooms.length === 0 && <p className="text-sm text-ink-muted">{t('house.noRooms')}</p>}
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.key}>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">{g.title}</h3>
            <ul className="divide-y divide-hairline rounded-lg border border-hairline">
              {g.rooms.map((r) => (
                <RoomRow key={r.id} room={r} canEdit={canEdit} m={m} />
              ))}
            </ul>
          </div>
        ))}
      </div>

      {canEdit && (
        <form onSubmit={add} className="mt-4 grid gap-3 border-t border-hairline pt-4 sm:grid-cols-4">
          <Field label={t('house.roomName')}>
            {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required placeholder="Wohnzimmer" />}
          </Field>
          <Field label={t('house.floor')}>
            {(id) => <Input id={id} value={floorLabel} onChange={(e) => setFloorLabel(e.target.value)} placeholder="EG" />}
          </Field>
          <Field label={t('house.circuit')}>
            {(id) => (
              <Select id={id} value={circuitId} onChange={(e) => setCircuitId(e.target.value)}>
                {house.circuits.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="">{t('house.unassigned')}</option>
              </Select>
            )}
          </Field>
          <Field label={t('house.targetTemp')}>
            {(id) => <Input id={id} type="number" step="0.5" min="10" max="30" value={target} onChange={(e) => setTarget(e.target.value)} />}
          </Field>
          <div className="sm:col-span-4">
            <Button type="submit" variant="primary" disabled={m.busy || !name.trim()}>
              {t('house.addRoom')}
            </Button>
          </div>
        </form>
      )}
      {m.error && <div className="mt-2"><Notice tone="warm">{m.error}</Notice></div>}
    </Card>
  );
}

function RoomRow({ room, canEdit, m }: { room: Room; canEdit: boolean; m: ReturnType<typeof useMutation> }) {
  const { t } = useTranslation();
  // A room without emitters opens its emitter form as soon as edit mode is on.
  const [openChoice, setOpen] = useState<boolean | null>(null);
  const open = openChoice ?? room.emitters.length === 0;
  const [type, setType] = useState<EmitterType>('radiator');
  const [valveType, setValveType] = useState<ValveType>('standard');
  const [setting, setSetting] = useState('');
  const [scaleMax, setScaleMax] = useState('6');
  const [flow, setFlow] = useState('');

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const loop = type === 'underfloor_loop';
    const ok = await m.run(() =>
      api.addEmitter(room.id, {
        type,
        valveType,
        setting: toNum(setting),
        scaleMax: loop && !setting ? null : toNum(scaleMax),
        flowLMin: loop ? toNum(flow) : null,
      }),
    );
    if (ok) {
      setSetting('');
      setFlow('');
      setOpen(false);
    }
  };

  return (
    <li className="p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium">{room.name}</span>
          {room.floorLabel && <span className="ml-2 text-sm text-ink-muted">{room.floorLabel}</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="num text-sm">{formatTemp(room.targetTempC)}</span>
          {canEdit && (
            <Button variant="danger" className="min-h-8 px-2" onClick={() => void m.run(() => api.deleteRoom(room.id))}>
              {t('common.delete')}
            </Button>
          )}
        </div>
      </div>
      <ul className="mt-1 space-y-1">
        {room.emitters.length === 0 && <li className="text-sm text-ink-muted">{t('house.noEmitters')}</li>}
        {room.emitters.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {e.name ?? t(`enums.emitter.${e.type}`)}
              {e.valveType === 'afc' && <span className="ml-2"><Badge>AFC</Badge></span>}
            </span>
            <span className="num flex items-center gap-3 text-ink-muted">
              {e.setting != null && (
                <span>
                  {t('house.setting')} <strong className="text-ink">{formatNumber(e.setting)}</strong>
                  {e.scaleMax != null && <> / {formatNumber(e.scaleMax)}</>}
                </span>
              )}
              {e.flowLMin != null && (
                <span>
                  <strong className="text-ink">{formatNumber(e.flowLMin)}</strong> l/min
                </span>
              )}
              {canEdit && (
                <Button variant="ghost" className="min-h-8 px-2" onClick={() => void m.run(() => api.deleteEmitter(e.id))}>
                  {t('common.delete')}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {canEdit && !open && (
        <Button variant="ghost" className="mt-1 min-h-8 px-2" onClick={() => setOpen(true)}>
          + {t('house.addEmitter')}
        </Button>
      )}
      {canEdit && open && (
        <form onSubmit={add} className="mt-2 grid gap-2 rounded-lg bg-surface p-3 sm:grid-cols-5 sm:items-end">
          <Field label={t('house.emitterType')}>
            {(id) => (
              <Select id={id} value={type} onChange={(e) => setType(e.target.value as EmitterType)}>
                {EMITTER_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.emitter.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('house.valveType')}>
            {(id) => (
              <Select id={id} value={valveType} onChange={(e) => setValveType(e.target.value as ValveType)}>
                {VALVE_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`enums.valve.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {type === 'underfloor_loop' ? (
            <Field label={t('house.flow')}>
              {(id) => <Input id={id} type="number" step="0.1" min="0" value={flow} onChange={(e) => setFlow(e.target.value)} />}
            </Field>
          ) : (
            <>
              <Field label={t('house.setting')}>
                {(id) => <Input id={id} type="number" step="0.5" min="0" value={setting} onChange={(e) => setSetting(e.target.value)} />}
              </Field>
              <Field label={t('house.scaleMax')}>
                {(id) => <Input id={id} type="number" step="1" min="1" value={scaleMax} onChange={(e) => setScaleMax(e.target.value)} />}
              </Field>
            </>
          )}
          <Button type="submit" variant="primary" disabled={m.busy}>
            {t('common.add')}
          </Button>
          {valveType === 'afc' && (
            <div className="sm:col-span-5">
              <Explain term="AFC">{t('terms.afcHelp')}</Explain>
            </div>
          )}
        </form>
      )}
    </li>
  );
}

