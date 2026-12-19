import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  EMITTER_TYPES,
  GENERATOR_TYPES,
  INSULATION_GRADES,
  SUPPLY_LEVELS,
  VALVE_TYPES,
  suggestedStartSlope,
  type Circuit,
  type Emitter,
  type EmitterType,
  type GeneratorType,
  type HouseDetail,
  type InsulationGrade,
  type Room,
  type SupplyLevel,
  type ValveType,
} from '@hb/shared';
import { api } from '../lib/api';
import { deleteCircuitText, deleteRoomText } from '../lib/deleteWarnings';
import { errorText } from '../lib/errors';
import { formatDateTime, formatNumber, formatSlope, formatTemp } from '../lib/format';
import { useResource } from '../lib/useResource';
import { useHouseMutation } from '../lib/useHouseMutation';
import { Badge, Button, Card, Explain, Field, Input, Notice, Select } from '../components/ui';
import { SharingCard } from '../components/SharingCard';
import { LevelInput, levelText, parseLevel, useLevelFromLabel } from '../components/FloorLevel';
import { Art, PageTitle, type ArtName } from '../components/graphics';
import { EditToggle } from '../components/EditToggle';
import { HelpLink } from '../components/HelpLink';

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const str = (n: number | null | undefined): string => (n == null ? '' : String(n));

/** The fields of `after` that differ from `before`: an edit sends only what changed (D-32). */
function changes<V extends object>(before: { [K in keyof V]?: unknown }, after: V): Partial<V> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => before[k as keyof V] !== v)) as Partial<V>;
}

/** Curve, valve and circuit assignment belong to the change log while a process runs (FR-02). */
const hasActiveProcess = (house: HouseDetail) => house.processes.some((p) => p.status === 'active');

type Mutation = ReturnType<typeof useMutation>;
const useMutation = useHouseMutation;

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
          <PageTitle art="house" after={<HelpLink to="start" />}>{h.name}</PageTitle>
          {isOwner && (
            <EditToggle editing={canEdit} onToggle={toggleEdit} />
          )}
        </div>
        <p className="text-ink-muted">{t('house.quickStart')}</p>
        <nav className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={t('house.areas')}>
          <AreaLink to={`/haus/${h.id}/zusammenfassung`} art="summary" label={t('export.link')} />
          <AreaLink to={`/haus/${h.id}/plan`} art="plans" label={t('plan.link')} />
          <AreaLink to={`/haus/${h.id}/huelle`} art="envelope" label={t('envelope.link')} />
          {h.rooms.length > 0 && <AreaLink to={`/haus/${h.id}/3d`} art="view3d" label={t('plan.view3d')} />}
        </nav>
        {isOwner && !canEdit && h.circuits.length === 0 && (
          <div className="mt-3">
            <Notice>{t('house.editHint')}</Notice>
          </div>
        )}
      </div>
      {canEdit && <DetailsCard key={`d${round}`} house={h} setHouse={house.set} />}
      <Processes house={h} />
      <GeneratorCard key={`g${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
      <CircuitsCard key={`c${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
      <RoomsCard key={`r${round}`} house={h} setHouse={house.set} canEdit={canEdit} />
      <SharingCard key={`s${round}`} house={h} canEdit={canEdit} />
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

// ---------------------------------------------------------------- house details

function DetailsCard({ house, setHouse }: { house: HouseDetail; setHouse: (h: HouseDetail) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const m = useMutation(setHouse);
  const [name, setName] = useState(house.name);
  const [insulation, setInsulation] = useState<InsulationGrade | ''>(house.insulationGrade ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const body = changes({ name: house.name, insulationGrade: house.insulationGrade }, { name: name.trim(), insulationGrade: insulation || null });
    if (Object.keys(body).length > 0) void m.run(() => api.updateHouse(house.id, body));
  };

  const remove = async () => {
    if (!window.confirm(t('house.archiveConfirm', { name: house.name }))) return;
    try {
      await api.deleteHouse(house.id);
      navigate('/');
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  return (
    <Card title={t('house.details')}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
        <Field label={t('house.houseName')}>
          {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />}
        </Field>
        <Field label={t('home.insulation')}>
          {(id) => (
            <Select id={id} value={insulation} onChange={(e) => setInsulation(e.target.value as InsulationGrade | '')}>
              <option value="">–</option>
              {INSULATION_GRADES.map((g) => (
                <option key={g} value={g}>
                  {t(`enums.insulation.${g}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button type="submit" variant="primary" disabled={m.busy || !name.trim()}>
          {t('common.save')}
        </Button>
      </form>
      <div className="mt-4 border-t border-hairline pt-4">
        <Button variant="danger" onClick={() => void remove()}>
          {t('house.archive')}
        </Button>
      </div>
      {(m.error ?? error) && <div className="mt-2"><Notice tone="warm">{m.error ?? error}</Notice></div>}
    </Card>
  );
}

// ---------------------------------------------------------------- circuits

interface CircuitValues {
  name: string;
  supplyLevel: SupplyLevel;
  slope: number | null;
  shift: number | null;
  shiftStep: number;
  slopeLabel: string | null;
  shiftLabel: string | null;
  minSupplyTempC: number | null;
}

const NEW_CIRCUIT: CircuitValues = {
  name: '',
  supplyLevel: 'high',
  slope: null,
  shift: 0,
  shiftStep: 3,
  slopeLabel: null,
  shiftLabel: null,
  minSupplyTempC: null,
};

/** Add and edit form for a circuit. On add, an empty slope takes the suggested start value. */
function CircuitForm({
  initial,
  house,
  isNew,
  locked,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: CircuitValues;
  house: HouseDetail;
  isNew: boolean;
  locked: boolean;
  busy: boolean;
  onSubmit: (v: CircuitValues) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial.name);
  const [supplyLevel, setSupplyLevel] = useState<SupplyLevel>(initial.supplyLevel);
  const suggestion = suggestedStartSlope(supplyLevel === 'low' ? 'underfloor' : 'radiator', house.insulationGrade);
  const [slope, setSlope] = useState(str(initial.slope));
  const [shift, setShift] = useState(str(initial.shift));
  const [shiftStep, setShiftStep] = useState(str(initial.shiftStep));
  const [slopeLabel, setSlopeLabel] = useState(initial.slopeLabel ?? '');
  const [shiftLabel, setShiftLabel] = useState(initial.shiftLabel ?? '');
  const [minSupply, setMinSupply] = useState(str(initial.minSupplyTempC));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      supplyLevel,
      slope: isNew ? (toNum(slope) ?? suggestion) : toNum(slope),
      shift: toNum(shift),
      shiftStep: toNum(shiftStep) ?? 3,
      slopeLabel: slopeLabel.trim() || null,
      shiftLabel: shiftLabel.trim() || null,
      minSupplyTempC: toNum(minSupply),
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
      <Field label={t('house.circuitName')}>
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="Heizkörper" />}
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
      <Field label={t('house.minSupplyTemp')} hint={t('house.minSupplyTempHint')}>
        {(id) => <Input id={id} type="number" step="1" min="10" max="90" value={minSupply} onChange={(e) => setMinSupply(e.target.value)} />}
      </Field>
      <Field
        label={`${t('terms.slope')} (${t('terms.slopeSynonyms')})`}
        hint={isNew ? t('house.suggestedSlope', { value: formatSlope(suggestion) }) : undefined}
      >
        {(id) => (
          <Input
            id={id}
            type="number"
            step="0.05"
            min="0"
            max="5"
            value={slope}
            disabled={locked}
            placeholder={isNew ? formatSlope(suggestion) : undefined}
            onChange={(e) => setSlope(e.target.value)}
          />
        )}
      </Field>
      <Field label={`${t('terms.shift')} (${t('terms.shiftSynonyms')})`}>
        {(id) => <Input id={id} type="number" step="0.5" min="-30" max="30" value={shift} disabled={locked} onChange={(e) => setShift(e.target.value)} />}
      </Field>
      <Field label={t('house.shiftStep')}>
        {(id) => <Input id={id} type="number" step="0.5" min="0.5" max="10" value={shiftStep} onChange={(e) => setShiftStep(e.target.value)} />}
      </Field>
      {locked && (
        <div className="sm:col-span-3">
          <Notice>{t('house.curveLocked')}</Notice>
        </div>
      )}
      <Field label={t('house.slopeLabel')} hint={t('common.optional')}>
        {(id) => <Input id={id} value={slopeLabel} onChange={(e) => setSlopeLabel(e.target.value)} maxLength={60} placeholder="Neigung" />}
      </Field>
      <Field label={t('house.shiftLabel')} hint={t('common.optional')}>
        {(id) => <Input id={id} value={shiftLabel} onChange={(e) => setShiftLabel(e.target.value)} maxLength={60} placeholder="Niveau" />}
      </Field>
      <div className="flex items-end gap-2">
        <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
          {isNew ? t('house.addCircuit') : t('common.save')}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
      {isNew && (
        <div className="grid gap-1 sm:col-span-3">
          <Explain term={t('terms.slope')}>{t('terms.slopeHelp')}</Explain>
          <Explain term={t('terms.shift')}>{t('terms.shiftHelp')}</Explain>
        </div>
      )}
    </form>
  );
}

function CircuitsCard({ house, setHouse, canEdit }: { house: HouseDetail; setHouse: (h: HouseDetail) => void; canEdit: boolean }) {
  const { t } = useTranslation();
  const m = useMutation(setHouse);
  const [editingId, setEditingId] = useState<string | null>(null);
  // A new key empties the add form after a successful add.
  const [addRound, setAddRound] = useState(0);
  const locked = hasActiveProcess(house);

  const add = async (v: CircuitValues) => {
    if (await m.run(() => api.addCircuit(house.id, { ...v, sortOrder: house.circuits.length }))) setAddRound((n) => n + 1);
  };

  const update = async (c: Circuit, v: CircuitValues) => {
    const body = changes(c, v);
    if (Object.keys(body).length === 0 || (await m.run(() => api.updateCircuit(c.id, body)))) setEditingId(null);
  };

  return (
    <Card title={t('house.circuits')}>
      <p className="mb-3 text-sm text-ink-muted">{t('house.circuitsHint')}</p>
      {house.circuits.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('house.noCircuits')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {house.circuits.map((c) =>
            canEdit && editingId === c.id ? (
              <li key={c.id} className="py-3">
                <CircuitForm
                  initial={c}
                  house={house}
                  isNew={false}
                  locked={locked}
                  busy={m.busy}
                  onSubmit={(v) => void update(c, v)}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-ink-muted">{t(`enums.supply.${c.supplyLevel}`)}</div>
                </div>
                <div className="num flex flex-wrap items-center gap-4 text-sm">
                  <span>
                    {c.slopeLabel ?? t('terms.slope')} <strong>{formatSlope(c.slope)}</strong>
                  </span>
                  <span>
                    {c.shiftLabel ?? t('terms.shift')} <strong>{formatNumber(c.shift, true)}</strong>
                  </span>
                  {canEdit && (
                    <span className="flex gap-1">
                      <Button variant="secondary" className="min-h-8 px-2" onClick={() => setEditingId(c.id)}>
                        {t('house.change')}
                      </Button>
                      <Button variant="danger" className="min-h-8 px-2" onClick={() => window.confirm(deleteCircuitText(t, house, c)) && void m.run(() => api.deleteCircuit(c.id))}>
                        {t('common.delete')}
                      </Button>
                    </span>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      {canEdit && (
        <div className="mt-4 border-t border-hairline pt-4">
          <CircuitForm key={addRound} initial={NEW_CIRCUIT} house={house} isNew locked={false} busy={m.busy} onSubmit={(v) => void add(v)} />
        </div>
      )}
      {m.error && <div className="mt-2"><Notice tone="warm">{m.error}</Notice></div>}
    </Card>
  );
}

// ---------------------------------------------------------------- rooms

interface RoomValues {
  name: string;
  floorId: string | null;
  circuitId: string | null;
  targetTempC: number;
}

/** A floor typed into the room form, created before the room (D-37: with its storey number). */
interface NewFloorValues {
  label: string;
  level: number;
}

const NEW_FLOOR = 'new';

/** Creates the new floor first, then saves the room on it. */
async function saveRoom(houseId: string, v: RoomValues, floor: NewFloorValues | null, save: (v: RoomValues) => Promise<HouseDetail>) {
  if (!floor) return save(v);
  const house = await api.addFloor(houseId, floor);
  return save({ ...v, floorId: house.floors.find((f) => f.label === floor.label)?.id ?? null });
}

function RoomForm({
  initial,
  house,
  isNew,
  locked,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: RoomValues;
  house: HouseDetail;
  isNew: boolean;
  locked: boolean;
  busy: boolean;
  onSubmit: (v: RoomValues, newFloor: NewFloorValues | null) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial.name);
  const [floorChoice, setFloorChoice] = useState(initial.floorId ?? '');
  const [newLabel, setNewLabel] = useState('');
  const [newLevel, setNewLevel] = useLevelFromLabel(newLabel, house.floors);
  const creating = floorChoice === NEW_FLOOR;
  const newFloor = creating && newLabel.trim() && parseLevel(newLevel) != null ? { label: newLabel.trim(), level: parseLevel(newLevel)! } : null;
  // Follows the default (e.g. the first circuit, added after the form appeared) until picked.
  const [circuitChoice, setCircuitId] = useState<string | null>(null);
  const circuitId = circuitChoice ?? initial.circuitId ?? '';
  const [target, setTarget] = useState(str(initial.targetTempC));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (creating && !newFloor) return;
    onSubmit(
      { name: name.trim(), floorId: creating ? null : floorChoice || null, circuitId: circuitId || null, targetTempC: toNum(target) ?? 20 },
      newFloor,
    );
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-4">
      <Field label={t('house.roomName')}>
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="Wohnzimmer" />}
      </Field>
      <Field label={t('house.floor')}>
        {(id) => (
          <Select id={id} value={floorChoice} onChange={(e) => setFloorChoice(e.target.value)}>
            <option value="">{t('house.noFloor')}</option>
            {house.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.level == null ? f.label : `${f.label} (${levelText(t, f.level)})`}
              </option>
            ))}
            <option value={NEW_FLOOR}>{t('house.newFloor')}</option>
          </Select>
        )}
      </Field>
      {creating && (
        <div className="grid grid-cols-2 gap-3 sm:col-span-4 sm:grid-cols-4">
          <Field label={t('house.newFloorLabel')}>
            {(id) => <Input id={id} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} required maxLength={60} placeholder="OG" />}
          </Field>
          <Field label={t('plan.level')}>{(id) => <LevelInput id={id} value={newLevel} onChange={setNewLevel} />}</Field>
          <p className="col-span-2 self-end text-sm text-ink-muted">{t('plan.levelHint')}</p>
        </div>
      )}
      <Field label={t('house.circuit')}>
        {(id) => (
          <Select id={id} value={circuitId} disabled={locked} onChange={(e) => setCircuitId(e.target.value)}>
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
      {locked && (
        <div className="sm:col-span-4">
          <Notice>{t('house.circuitLocked')}</Notice>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-4">
        <Button type="submit" variant="primary" disabled={busy || !name.trim() || (creating && !newFloor)}>
          {isNew ? t('house.addRoom') : t('common.save')}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}

function RoomsCard({ house, setHouse, canEdit }: { house: HouseDetail; setHouse: (h: HouseDetail) => void; canEdit: boolean }) {
  const { t } = useTranslation();
  const m = useMutation(setHouse);
  const [addRound, setAddRound] = useState(0);
  const [lastCircuit, setLastCircuit] = useState<string | null>(null);
  // The add form keeps the circuit of the previous room: rooms are usually entered circuit by circuit.
  const defaultCircuit = house.circuits.some((c) => c.id === lastCircuit) ? lastCircuit : (house.circuits[0]?.id ?? null);

  const add = async (v: RoomValues, floor: NewFloorValues | null) => {
    if (await m.run(() => saveRoom(house.id, v, floor, (r) => api.addRoom(house.id, { ...r, sortOrder: house.rooms.length })))) {
      setLastCircuit(v.circuitId);
      setAddRound((n) => n + 1);
    }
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
                <RoomRow key={r.id} room={r} house={house} canEdit={canEdit} m={m} />
              ))}
            </ul>
          </div>
        ))}
      </div>

      {canEdit && (
        <div className="mt-4 border-t border-hairline pt-4">
          <RoomForm
            key={addRound}
            initial={{ name: '', floorId: null, circuitId: defaultCircuit, targetTempC: 21 }}
            house={house}
            isNew
            locked={false}
            busy={m.busy}
            onSubmit={(v, floor) => void add(v, floor)}
          />
        </div>
      )}
      {m.error && <div className="mt-2"><Notice tone="warm">{m.error}</Notice></div>}
    </Card>
  );
}

function RoomRow({ room, house, canEdit, m }: { room: Room; house: HouseDetail; canEdit: boolean; m: Mutation }) {
  const { t } = useTranslation();
  const locked = hasActiveProcess(house);
  const [editing, setEditing] = useState(false);
  const [editingEmitter, setEditingEmitter] = useState<string | null>(null);
  // A room without emitters opens its emitter form as soon as edit mode is on.
  const [openChoice, setOpen] = useState<boolean | null>(null);
  const open = openChoice ?? room.emitters.length === 0;
  const [addRound, setAddRound] = useState(0);

  const update = async (v: RoomValues, floor: NewFloorValues | null) => {
    const save = (r: RoomValues) => api.updateRoom(room.id, changes(room, r));
    if ((!floor && Object.keys(changes(room, v)).length === 0) || (await m.run(() => saveRoom(house.id, v, floor, save)))) setEditing(false);
  };

  const addEmitter = async (v: EmitterValues) => {
    if (await m.run(() => api.addEmitter(room.id, v))) {
      setAddRound((n) => n + 1);
      setOpen(false);
    }
  };

  const updateEmitter = async (e: Emitter, v: EmitterValues) => {
    const body = changes(e, v);
    if (Object.keys(body).length === 0 || (await m.run(() => api.updateEmitter(e.id, body)))) setEditingEmitter(null);
  };

  return (
    <li className="p-3">
      {canEdit && editing ? (
        <RoomForm
          initial={room}
          house={house}
          isNew={false}
          locked={locked}
          busy={m.busy}
          onSubmit={(v, floor) => void update(v, floor)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-medium">{room.name}</span>
            {room.floorLabel && <span className="ml-2 text-sm text-ink-muted">{room.floorLabel}</span>}
          </div>
          <div className="flex items-center gap-2">
            <span className="num text-sm">{formatTemp(room.targetTempC)}</span>
            {canEdit && (
              <>
                <Button variant="secondary" className="min-h-8 px-2" aria-label={`${t('house.change')}: ${room.name}`} onClick={() => setEditing(true)}>
                  {t('house.change')}
                </Button>
                <Button variant="danger" className="min-h-8 px-2" onClick={() => window.confirm(deleteRoomText(t, house, room)) && void m.run(() => api.deleteRoom(room.id))}>
                  {t('common.delete')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      <ul className="mt-1 space-y-1">
        {room.emitters.length === 0 && <li className="text-sm text-ink-muted">{t('house.noEmitters')}</li>}
        {room.emitters.map((e) =>
          canEdit && editingEmitter === e.id ? (
            <li key={e.id}>
              <EmitterForm
                initial={e}
                isNew={false}
                locked={locked}
                busy={m.busy}
                onSubmit={(v) => void updateEmitter(e, v)}
                onCancel={() => setEditingEmitter(null)}
              />
            </li>
          ) : (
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
                  <>
                    <Button variant="ghost" className="min-h-8 px-2" onClick={() => setEditingEmitter(e.id)}>
                      {t('house.change')}
                    </Button>
                    <Button variant="ghost" className="min-h-8 px-2" onClick={() => window.confirm(t('house.deleteEmitterConfirm', { name: e.name ?? t(`enums.emitter.${e.type}`), room: room.name })) && void m.run(() => api.deleteEmitter(e.id))}>
                      {t('common.delete')}
                    </Button>
                  </>
                )}
              </span>
            </li>
          ),
        )}
      </ul>
      {canEdit && !open && (
        <Button variant="ghost" className="mt-1 min-h-8 px-2" onClick={() => setOpen(true)}>
          + {t('house.addEmitter')}
        </Button>
      )}
      {canEdit && open && (
        <EmitterForm key={addRound} initial={NEW_EMITTER} isNew locked={false} busy={m.busy} onSubmit={(v) => void addEmitter(v)} />
      )}
    </li>
  );
}

// ---------------------------------------------------------------- emitters

interface EmitterValues {
  name: string | null;
  type: EmitterType;
  valveType: ValveType;
  setting: number | null;
  scaleMax: number | null;
  flowLMin: number | null;
}

const NEW_EMITTER: EmitterValues = { name: null, type: 'radiator', valveType: 'standard', setting: null, scaleMax: 6, flowLMin: null };

/**
 * Add and edit form for a heat emitter. A radiator carries a valve setting on a scale,
 * an underfloor loop a flow in l/min. While a process runs those values (and the type,
 * which decides which value counts) change only through the process.
 */
function EmitterForm({
  initial,
  isNew,
  locked,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: EmitterValues;
  isNew: boolean;
  locked: boolean;
  busy: boolean;
  onSubmit: (v: EmitterValues) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial.name ?? '');
  const [type, setType] = useState<EmitterType>(initial.type);
  const [valveType, setValveType] = useState<ValveType>(initial.valveType);
  const [setting, setSetting] = useState(str(initial.setting));
  const [scaleMax, setScaleMax] = useState(str(initial.scaleMax));
  const [flow, setFlow] = useState(str(initial.flowLMin));
  const loop = type === 'underfloor_loop';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim() || null,
      type,
      valveType,
      // An underfloor loop has no radiator scale; a radiator no flow meter.
      setting: loop ? (locked ? initial.setting : null) : toNum(setting),
      scaleMax: loop ? (locked ? initial.scaleMax : null) : toNum(scaleMax),
      flowLMin: loop ? toNum(flow) : locked ? initial.flowLMin : null,
    });
  };

  return (
    <form onSubmit={submit} className="mt-2 grid gap-2 rounded-lg bg-surface p-3 sm:grid-cols-3 sm:items-end">
      <Field label={t('house.emitterName')} hint={t('common.optional')}>
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}
      </Field>
      <Field label={t('house.emitterType')}>
        {(id) => (
          <Select id={id} value={type} disabled={locked} onChange={(e) => setType(e.target.value as EmitterType)}>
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
      {loop ? (
        <Field label={t('house.flow')}>
          {(id) => <Input id={id} type="number" step="0.1" min="0" max="50" value={flow} disabled={locked} onChange={(e) => setFlow(e.target.value)} />}
        </Field>
      ) : (
        <>
          <Field label={t('house.setting')}>
            {(id) => <Input id={id} type="number" step="0.5" min="0" max="99" value={setting} disabled={locked} onChange={(e) => setSetting(e.target.value)} />}
          </Field>
          <Field label={t('house.scaleMax')}>
            {(id) => <Input id={id} type="number" step="1" min="1" max="99" value={scaleMax} onChange={(e) => setScaleMax(e.target.value)} />}
          </Field>
        </>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {isNew ? t('common.add') : t('common.save')}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
      {locked && (
        <div className="sm:col-span-3">
          <Notice>{t('house.valveLocked')}</Notice>
        </div>
      )}
      {valveType === 'afc' && (
        <div className="sm:col-span-3">
          <Explain term="AFC">{t('terms.afcHelp')}</Explain>
        </div>
      )}
    </form>
  );
}

/** An optional area of the house, as a tile with its motif (D-43). */
function AreaLink({ to, art, label }: { to: string; art: ArtName; label: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-11 items-center gap-3 rounded-xl border border-hairline bg-surface-raised px-3 py-2 text-sm font-medium transition hover:border-ink/30"
    >
      <Art name={art} className="h-9 w-9" />
      <span className="min-w-0 hyphens-auto">{label}</span>
    </Link>
  );
}
