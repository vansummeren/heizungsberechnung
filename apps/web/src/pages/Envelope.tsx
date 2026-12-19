import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  ADJACENCIES,
  CARRIERS,
  CONSTRUCTIONS,
  ENERGY_CARRIERS,
  ENVELOPE_DEFAULTS,
  MATERIALS,
  compareLoads,
  construction,
  constructionGroup,
  consumptionEstimate,
  houseEstimate,
  roomEstimate,
  roomOutline,
  wallHeightM,
  type Adjacency,
  type Construction,
  type EnergyCarrier,
  type Floor,
  type HouseDetail,
  type HouseEstimate,
  type Room,
  type RoomEstimate,
  type RoomSurface,
  type SurfaceResult,
  type SurfaceType,
} from '@hb/shared';
import type deCH from '../i18n/locales/de-CH.json';
import { api } from '../lib/api';
import { formatFixed, formatNumber, formatTemp, formatWatts } from '../lib/format';
import { useHouseMutation, type Mutation } from '../lib/useHouseMutation';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Explain, Field, Figure, Input, Notice, Select } from '../components/ui';
import { Icon, PageTitle } from '../components/graphics';
import { EditToggle } from '../components/EditToggle';
import { HelpLink, HelpTextLink } from '../components/HelpLink';

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const str = (n: number | null | undefined): string => (n == null ? '' : String(n));

/** FR-01c (D-42): building envelope per room and the heat load estimate. */
export function Envelope() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const house = useResource(() => api.house(id), [id]);
  // D-30: read-only until the owner switches to edit mode for this visit.
  const [editing, setEditing] = useState(false);

  if (house.loading && !house.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  if (!house.data) return <p className="text-ink-muted">{t('error.notFound')}</p>;
  const h = house.data;
  const isOwner = h.role === 'owner';
  const canEdit = isOwner && editing;
  const est = houseEstimate(h);
  const unscaled = floorsWithoutScale(h);

  return (
    <div className="space-y-5">
      <div>
        <Link to={`/haus/${h.id}`} className="text-sm text-ink-muted hover:text-ink">
          ← {h.name}
        </Link>
        <div className="mt-1 flex items-start justify-between gap-3">
          <PageTitle art="envelope" after={<HelpLink to="envelope" />}>{t('envelope.title')}</PageTitle>
          {isOwner && (
            <EditToggle editing={canEdit} onToggle={() => setEditing((e) => !e)} />
          )}
        </div>
        <p className="text-ink-muted">{t('envelope.intro')}</p>
        <Link to={`/haus/${h.id}/plan`} className="mt-1 inline-block text-sm font-medium underline">
          {t('plan.link')}
        </Link>
        {isOwner && !canEdit && h.surfaces.length === 0 && (
          <div className="mt-3">
            <Notice>{t('envelope.editHint')}</Notice>
          </div>
        )}
        {unscaled.length > 0 && (
          <div className="mt-3">
            <Notice tone="warm">
              <p>{t('envelope.scaleMissing', { count: unscaled.length, floors: unscaled.map((f) => f.label).join(', ') })}</p>
              <p className="mt-1 flex flex-wrap gap-x-4">
                {unscaled.map((f) => (
                  <Link key={f.id} to={planLink(h, f)} className="font-medium underline">
                    {t('envelope.setScale', { floor: f.label })}
                  </Link>
                ))}
              </p>
            </Notice>
          </div>
        )}
      </div>
      <ResultCard house={h} est={est} />
      <SettingsCard house={h} setHouse={house.set} canEdit={canEdit} />
      <RoomsCard house={h} setHouse={house.set} canEdit={canEdit} />
      <ConsumptionCard house={h} setHouse={house.set} canEdit={canEdit} />
    </div>
  );
}

const hasPolygon = (r: Room) => r.polygon != null && r.polygon.length >= 3;

/** Floors whose rooms have an outline that cannot count yet: the plan has no scale. */
function floorsWithoutScale(house: HouseDetail): Floor[] {
  return house.floors.filter((f) => f.scalePxPerM == null && house.rooms.some((r) => r.floorId === f.id && hasPolygon(r)));
}

const planLink = (house: HouseDetail, floor?: Floor) => `/haus/${house.id}/plan${floor ? `?geschoss=${floor.id}` : ''}`;

/** Why a room has no usable outline, with the way to fix it on the plan page. */
function OutlineHint({ house, room, floor }: { house: HouseDetail; room: Room; floor: Floor | undefined }) {
  const { t } = useTranslation();
  const noScale = floor != null && floor.scalePxPerM == null && hasPolygon(room);
  return (
    <p className="text-sm text-ink-muted">
      {noScale ? t('envelope.outlineNoScale', { floor: floor.label }) : t('envelope.noOutline')}{' '}
      <Link to={planLink(house, floor)} className="font-medium text-ink underline">
        {noScale ? t('envelope.setScale', { floor: floor.label }) : t('plan.link')}
      </Link>
    </p>
  );
}

interface CardProps {
  house: HouseDetail;
  setHouse: (h: HouseDetail) => void;
  canEdit: boolean;
}

function Errors({ m }: { m: Mutation }) {
  return m.error ? (
    <div className="mt-2">
      <Notice tone="warm">{m.error}</Notice>
    </div>
  ) : null;
}

function Pair({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="num whitespace-nowrap text-right">{value}</dd>
    </div>
  );
}

const formatArea = (v: number | null | undefined) => (v == null ? '–' : `${formatFixed(v, 1)} m²`);

// ---------------------------------------------------------------- result

function ResultCard({ house, est }: { house: HouseDetail; est: HouseEstimate }) {
  const { t } = useTranslation();
  const cons = consumptionEstimate(house.consumption);
  const cmp = compareLoads(est.loadW, cons?.loadW ?? null);
  return (
    <Card title={t('envelope.result')} aside={<Badge>{t('envelope.estimateLabel')}</Badge>}>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure
          label={t('envelope.load')}
          value={formatWatts(est.loadW)}
          sub={est.loadW != null && est.floorAreaM2 > 0 ? t('envelope.loadPerArea', { value: formatNumber(Math.round(est.loadW / est.floorAreaM2)) }) : undefined}
        />
        <Figure label={t('envelope.hTotal')} value={t('envelope.hUnit', { value: formatFixed(est.hWK, 1) })} sub={t('envelope.roomsCounted', { count: est.rooms.length })} />
        <Figure label={t('envelope.zoneLoss')} value={formatWatts(est.zoneW)} />
        {cons && <Figure label={t('envelope.consumptionLoad')} value={formatWatts(cons.loadW)} />}
      </div>
      {house.envelope.designOutdoorC == null && (
        <div className="mt-3">
          <Notice>{t('envelope.noDesignOutdoor')}</Notice>
        </div>
      )}
      {cmp && (
        <div className="mt-3">
          <Notice tone={cmp.deviates ? 'warm' : 'perfect'}>
            {t('envelope.ratio', { value: formatNumber(Math.round(cmp.ratio * 100)) })}. {cmp.deviates ? t('envelope.deviates') : t('envelope.matches')}
          </Notice>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- settings

function SettingsCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const e = house.envelope;
  return (
    <Card title={t('envelope.settings')}>
      {canEdit ? (
        <SettingsForm key={JSON.stringify(e)} house={house} setHouse={setHouse} />
      ) : (
        <dl className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2">
          <Pair label={t('envelope.designOutdoor')} value={e.designOutdoorC == null ? '–' : formatTemp(e.designOutdoorC)} />
          <Pair label={t('envelope.airChange')} value={formatFixed(e.airChangeRate, 2)} />
          <Pair label={t('envelope.thermalBridge')} value={formatFixed(e.thermalBridgeWM2K, 2)} />
          <Pair label={t('envelope.tempUnheated')} value={formatTemp(e.tempUnheatedC)} />
          <Pair label={t('envelope.tempCellar')} value={formatTemp(e.tempCellarC)} />
          <Pair label={t('envelope.tempGround')} value={formatTemp(e.tempGroundC)} />
          <Pair label={t('envelope.tempAttic')} value={e.tempAtticC == null ? t('envelope.tempAtticPlaceholder') : formatTemp(e.tempAtticC)} />
        </dl>
      )}
    </Card>
  );
}

function SettingsForm({ house, setHouse }: Omit<CardProps, 'canEdit'>) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const e = house.envelope;
  const [outdoor, setOutdoor] = useState(str(e.designOutdoorC));
  const [n, setN] = useState(str(e.airChangeRate));
  const [bridge, setBridge] = useState(str(e.thermalBridgeWM2K));
  const [unheated, setUnheated] = useState(str(e.tempUnheatedC));
  const [cellar, setCellar] = useState(str(e.tempCellarC));
  const [ground, setGround] = useState(str(e.tempGroundC));
  const [attic, setAttic] = useState(str(e.tempAtticC));
  const save = (ev: FormEvent) => {
    ev.preventDefault();
    void m.run(() =>
      api.updateEnvelope(house.id, {
        designOutdoorC: toNum(outdoor),
        airChangeRate: toNum(n) ?? ENVELOPE_DEFAULTS.airChangeRate,
        thermalBridgeWM2K: toNum(bridge) ?? ENVELOPE_DEFAULTS.thermalBridgeWM2K,
        tempUnheatedC: toNum(unheated) ?? ENVELOPE_DEFAULTS.tempUnheatedC,
        tempCellarC: toNum(cellar) ?? ENVELOPE_DEFAULTS.tempCellarC,
        tempGroundC: toNum(ground) ?? ENVELOPE_DEFAULTS.tempGroundC,
        tempAtticC: toNum(attic),
      }),
    );
  };
  const num = (label: string, value: string, set: (v: string) => void, hint?: string, placeholder?: string) => (
    <Field label={label} hint={hint}>
      {(id) => <Input id={id} inputMode="decimal" value={value} placeholder={placeholder} onChange={(ev) => set(ev.target.value)} />}
    </Field>
  );
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {num(t('envelope.designOutdoor'), outdoor, setOutdoor, t('envelope.designOutdoorHint'))}
        {num(t('envelope.airChange'), n, setN, t('envelope.airChangeHint'), String(ENVELOPE_DEFAULTS.airChangeRate))}
        {num(t('envelope.thermalBridge'), bridge, setBridge, t('envelope.thermalBridgeHint'), String(ENVELOPE_DEFAULTS.thermalBridgeWM2K))}
      </div>
      <p className="text-sm text-ink-muted">{t('envelope.zoneHint')}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {num(t('envelope.tempUnheated'), unheated, setUnheated)}
        {num(t('envelope.tempCellar'), cellar, setCellar)}
        {num(t('envelope.tempGround'), ground, setGround)}
        {num(t('envelope.tempAttic'), attic, setAttic, undefined, t('envelope.tempAtticPlaceholder'))}
      </div>
      <Button type="submit" variant="primary" disabled={m.busy}>
        {t('common.save')}
      </Button>
      <Errors m={m} />
    </form>
  );
}

// ---------------------------------------------------------------- rooms

function RoomsCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  return (
    <Card title={t('envelope.rooms')}>
      {house.rooms.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('envelope.noRooms')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {house.rooms.map((r) => (
            <RoomSection key={r.id} house={house} room={r} setHouse={setHouse} canEdit={canEdit} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function RoomSection({ house, room, setHouse, canEdit }: CardProps & { room: Room }) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const [edge, setEdge] = useState<number | null>(null);
  // Edit mode: one surface form at a time (a surface id, 'new', or none), so the page stays short on a phone.
  const [open, setOpen] = useState<string | null>(null);
  const est = roomEstimate(house, room);
  const outline = roomOutline(room, house.floors);
  const own = house.surfaces.filter((s) => s.roomId === room.id);
  const tops = own.filter((s) => s.parentId == null);
  const review = est.surfaces.some((s) => s.issues.includes('review'));
  const floor = house.floors.find((f) => f.id === room.floorId);
  // Tapping an edge opens its wall, or the form for a new wall on it.
  const selectEdge = (i: number | null) => {
    setEdge(i);
    if (!canEdit) return;
    const wall = i == null ? undefined : tops.find((s) => s.kind === 'wall' && s.edgeIndex === i);
    setOpen(i == null ? null : (wall?.id ?? 'new'));
  };
  const toggle = (s: RoomSurface) => {
    const opening = open !== s.id;
    setOpen(opening ? s.id : null);
    setEdge(opening ? s.edgeIndex : null);
  };

  return (
    <li className="py-2">
      <details open={canEdit || undefined}>
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 py-1">
          <span>
            <span className="font-medium">{room.name}</span>
            {floor && <span className="ml-2 text-sm text-ink-muted">{floor.label}</span>}
          </span>
          <span className="flex flex-wrap items-baseline gap-2 text-sm">
            {est.incomplete && <Badge tone="warm">{t('envelope.roomIncomplete')}</Badge>}
            {review && <Badge tone="gate">{t('envelope.roomReview')}</Badge>}
            {own.length > 0 && (
              <span className="num">
                {est.loadW != null ? formatWatts(est.loadW) : t('envelope.hUnit', { value: formatFixed(est.hTransWK + est.hVentWK, 1) })}
                {est.wPerM2 != null && <span className="ml-2 text-ink-muted">{t('envelope.loadPerArea', { value: formatNumber(Math.round(est.wPerM2)) })}</span>}
              </span>
            )}
          </span>
        </summary>
        <div className="mt-2 space-y-3">
          <dl className="grid grid-cols-2 gap-x-6 text-sm sm:grid-cols-3">
            <Pair label={t('envelope.floorArea')} value={formatArea(est.floorAreaM2)} />
            <Pair label={t('envelope.volume')} value={est.volumeM3 == null ? '–' : `${formatFixed(est.volumeM3, 1)} m³`} />
            <Pair label={t('envelope.airChange')} value={formatFixed(est.airChangeRate, 2)} />
            <Pair label={t('envelope.hTrans')} value={t('envelope.hUnit', { value: formatFixed(est.hTransWK, 1) })} />
            <Pair label={t('envelope.hVent')} value={t('envelope.hUnit', { value: formatFixed(est.hVentWK, 1) })} />
            <Pair label={t('envelope.zoneLoss')} value={formatWatts(est.zoneW)} />
          </dl>
          {est.volumeM3 == null && (
            <p className="text-sm text-ink-muted">
              {t('envelope.noVolume')} <HelpTextLink to="incomplete" />
            </p>
          )}
          {canEdit && <RoomData key={`${room.volumeM3}:${room.airChangeRate}`} house={house} room={room} m={m} />}
          {outline ? (
            <OutlinePicker room={room} house={house} surfaces={own} selected={edge} onSelect={selectEdge} />
          ) : (
            <OutlineHint house={house} room={room} floor={floor} />
          )}
          {canEdit && hasPolygon(room) && (
            <div className="space-y-1">
              <Button disabled={m.busy} onClick={() => void m.run(() => api.surfacesFromOutline(room.id))}>
                {t('envelope.fromOutline')}
              </Button>
              <p className="text-xs text-ink-muted">{t('envelope.fromOutlineHint')}</p>
            </div>
          )}
          {tops.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('envelope.noSurfaces')}</p>
          ) : (
            <ul className="space-y-2">
              {tops.map((s) => (
                <SurfaceItem
                  key={s.id}
                  house={house}
                  room={room}
                  surface={s}
                  est={est}
                  selected={open === s.id || (s.edgeIndex != null && s.edgeIndex === edge)}
                  open={canEdit && open === s.id}
                  onToggle={() => toggle(s)}
                  canEdit={canEdit}
                  m={m}
                />
              ))}
            </ul>
          )}
          {canEdit &&
            (open === 'new' ? (
              <NewSurface key={`${tops.length}:${edge}`} house={house} room={room} edge={edge} m={m} onClose={(added) => (added ? toggle(added) : selectEdge(null))} />
            ) : (
              <Button aria-expanded={false} onClick={() => setOpen('new')}>
                {t('envelope.addSurface')}
              </Button>
            ))}
          <Errors m={m} />
        </div>
      </details>
    </li>
  );
}

/** Volume (D-10) and the room's own air change rate (D-42). */
function RoomData({ house, room, m }: { house: HouseDetail; room: Room; m: Mutation }) {
  const { t } = useTranslation();
  const [volume, setVolume] = useState(str(room.volumeM3));
  const [rate, setRate] = useState(str(room.airChangeRate));
  const outline = roomOutline(room, house.floors);
  const derived = outline ? outline.areaM2 * wallHeightM(room, house.floors) : null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void m.run(() => api.updateRoom(room.id, { volumeM3: toNum(volume), airChangeRate: toNum(rate) }));
  };
  return (
    <form onSubmit={save} aria-label={t('envelope.roomData', { name: room.name })} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label={t('envelope.volumeField')}>
        {(id) => (
          <Input
            id={id}
            inputMode="decimal"
            value={volume}
            placeholder={derived != null ? t('envelope.areaFromOutline', { value: formatFixed(derived, 1) }) : undefined}
            onChange={(e) => setVolume(e.target.value)}
          />
        )}
      </Field>
      <Field label={t('envelope.airChangeRoom')}>
        {(id) => (
          <Input
            id={id}
            inputMode="decimal"
            value={rate}
            placeholder={t('envelope.airChangeRoomPlaceholder', { value: formatFixed(house.envelope.airChangeRate, 2) })}
            onChange={(e) => setRate(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" disabled={m.busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}

const EDGE_TONE: Record<Adjacency, string> = {
  outside: 'text-cold',
  ground: 'text-gate',
  cellar: 'text-gate',
  unheated_room: 'text-gate',
  cold_attic: 'text-gate',
  heated_room: 'text-ink-muted',
};

/** The room's outline with numbered edges; tapping one selects its wall (D-42: surfaces from the plan). */
function OutlinePicker({
  room,
  house,
  surfaces,
  selected,
  onSelect,
}: {
  room: Room;
  house: HouseDetail;
  surfaces: RoomSurface[];
  selected: number | null;
  onSelect: (edge: number | null) => void;
}) {
  const { t } = useTranslation();
  const p = room.polygon!;
  const outline = roomOutline(room, house.floors)!;
  const xs = p.map(([x]) => x);
  const ys = p.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX || 1;
  const hgt = Math.max(...ys) - minY || 1;
  const pad = Math.max(w, hgt) * 0.12;
  const font = Math.max(w, hgt) / 14;
  const cx = xs.reduce((a, b) => a + b, 0) / p.length;
  const cy = ys.reduce((a, b) => a + b, 0) / p.length;
  return (
    <svg
      viewBox={`${minX - pad} ${minY - pad} ${w + 2 * pad} ${hgt + 2 * pad}`}
      className="h-48 w-full max-w-sm rounded-lg border border-hairline bg-surface"
      role="group"
      aria-label={t('envelope.outlineAlt', { name: room.name })}
    >
      <polygon points={p.map(([x, y]) => `${x},${y}`).join(' ')} className="fill-ink/5" />
      {p.map(([x1, y1], i) => {
        const [x2, y2] = p[(i + 1) % p.length]!;
        const wall = surfaces.find((s) => s.kind === 'wall' && s.edgeIndex === i);
        const tone = wall?.adjacency ? EDGE_TONE[wall.adjacency] : 'text-ink-muted';
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        // Label just outside the edge, away from the centre.
        const d = Math.hypot(mx - cx, my - cy) || 1;
        const lx = mx + ((mx - cx) / d) * font * 0.9;
        const ly = my + ((my - cy) / d) * font * 0.9;
        const label = t('envelope.edgeLength', { n: i + 1, length: `${formatFixed(outline.edgesM[i]!, 2)} m` });
        const select = () => onSelect(selected === i ? null : i);
        return (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={selected === i}
            className={`cursor-pointer ${tone}`}
            onClick={select}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                select();
              }
            }}
          >
            <title>{label}</title>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="currentColor"
              strokeWidth={selected === i ? 6 : 3}
              strokeDasharray={wall ? undefined : '6 4'}
              vectorEffect="non-scaling-stroke"
            />
            <text x={lx} y={ly} fontSize={font} textAnchor="middle" dominantBaseline="middle" fill="currentColor">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function surfaceLabel(t: TFunction, s: Pick<RoomSurface, 'kind' | 'edgeIndex'>): string {
  const kind = t(`envelope.surfaceKind.${s.kind}`);
  return s.edgeIndex == null ? kind : `${kind}, ${t('envelope.edge', { n: s.edgeIndex + 1 })}`;
}

type ConstructionKey = keyof typeof deCH.envelope.constructionName;
/** Catalogue keys are strings in the shared package; i18n.test checks every one has a label. */
const constructionName = (t: TFunction, key: string) => t(`envelope.constructionName.${key as ConstructionKey}`);

function constructionSource(t: TFunction, c: Construction): string {
  const u = formatFixed(c.u, 2);
  if (c.layers) {
    const layers = c.layers
      .map((l) => t('envelope.layer', { thickness: formatNumber(l.thicknessM * 100), material: t(`envelope.material.${l.material}`), lambda: String(MATERIALS[l.material].lambda) }))
      .join(', ');
    const sources = [...new Set(c.layers.map((l) => t(`envelope.materialSource.${l.material}`)))].join('; ');
    return t('envelope.source.layers', { u, layers, sources });
  }
  return t(c.group === 'window' && !c.key.endsWith('_limit') ? 'envelope.source.glass' : 'envelope.source.limit', { u });
}

function SurfaceItem({
  house,
  room,
  surface,
  est,
  selected,
  open,
  onToggle,
  canEdit,
  m,
}: {
  house: HouseDetail;
  room: Room;
  surface: RoomSurface;
  est: RoomEstimate;
  selected: boolean;
  open: boolean;
  onToggle: () => void;
  canEdit: boolean;
  m: Mutation;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLLIElement>(null);
  const result = est.surfaces.find((r) => r.id === surface.id)!;
  const openings = house.surfaces.filter((s) => s.parentId === surface.id);
  // An edge tapped in the outline may open a wall further down the list.
  useEffect(() => {
    if (open) ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [open]);
  const editing = canEdit && open;
  return (
    <li ref={ref} className={`rounded-lg border p-3 ${selected ? 'border-ink/40 bg-ink/5' : 'border-hairline'}`}>
      {canEdit ? (
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-2 text-left">
          <SurfaceLine house={house} surface={surface} result={result} />
          <Icon name={open ? 'perfect' : 'edit'} className="mt-0.5 h-4 w-4 text-ink-muted" />
        </button>
      ) : (
        <SurfaceLine house={house} surface={surface} result={result} />
      )}
      {editing && (
        <div className="mt-3 border-t border-hairline pt-3">
          <SurfaceForm
            key={`${surface.id}:${surface.areaM2}:${surface.construction}:${surface.uValue}:${surface.adjacency}:${surface.adjacentRoomId}`}
            house={house}
            room={room}
            surface={surface}
            result={result}
            openings={openings.length}
            compact
            m={m}
          />
        </div>
      )}
      {(openings.length > 0 || (editing && surface.kind === 'wall')) && (
        <ul className="mt-2 space-y-2 border-l border-hairline pl-3">
          {openings.map((o) => {
            const r = est.surfaces.find((x) => x.id === o.id)!;
            return (
              <li key={o.id}>
                {editing ? (
                  <SurfaceForm key={`${o.id}:${o.areaM2}:${o.construction}:${o.uValue}`} house={house} room={room} surface={o} result={r} openings={0} m={m} />
                ) : (
                  <SurfaceLine house={house} surface={o} result={r} />
                )}
              </li>
            );
          })}
          {editing && surface.kind === 'wall' && <NewOpening key={openings.length} wall={surface} m={m} />}
        </ul>
      )}
    </li>
  );
}

function Issues({ result }: { result: SurfaceResult }) {
  const { t } = useTranslation();
  if (result.issues.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {result.issues.map((i) => (
        <Badge key={i} tone={i === 'review' ? 'gate' : 'warm'}>
          {t(`envelope.issue.${i}`)}
        </Badge>
      ))}
    </span>
  );
}

function adjacencyText(t: TFunction, house: HouseDetail, s: RoomSurface): string | null {
  if (!s.adjacency) return null;
  const base = t(`envelope.adjacencyType.${s.adjacency}`);
  const neighbour = s.adjacency === 'heated_room' && s.adjacentRoomId ? house.rooms.find((r) => r.id === s.adjacentRoomId)?.name : null;
  return neighbour ? `${base}: ${neighbour}` : base;
}

function lossText(t: TFunction, r: SurfaceResult): string {
  if (r.hWK > 0) return t('envelope.lossH', { value: formatFixed(r.hWK, 1) });
  return formatWatts(r.zoneW);
}

function SurfaceLine({ house, surface, result }: { house: HouseDetail; surface: RoomSurface; result: SurfaceResult }) {
  const { t } = useTranslation();
  const c = construction(surface.construction);
  const adj = adjacencyText(t, house, surface);
  return (
    <span className="block min-w-0 flex-1 space-y-1 text-sm">
      <span className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-medium">{surfaceLabel(t, surface)}</span>
          {adj && <span className="ml-2 text-ink-muted">{adj}</span>}
          {result.behindC != null && surface.adjacency !== 'heated_room' && (
            <span className="ml-2 text-ink-muted">{t('envelope.behind', { value: formatTemp(result.behindC) })}</span>
          )}
        </span>
        <span className="num">
          {formatArea(result.areaM2)}
          {result.netAreaM2 != null && result.areaM2 != null && result.netAreaM2 !== result.areaM2 && (
            <span className="text-ink-muted"> ({t('envelope.netArea', { value: formatFixed(result.netAreaM2, 1) })})</span>
          )}
          {' · '}
          {t('envelope.uShort', { value: formatFixed(result.u, 2) })}
          {' · '}
          {lossText(t, result)}
        </span>
      </span>
      {c && surface.uValue == null && <span className="block text-ink-muted">{constructionName(t, c.key)}</span>}
      <Issues result={result} />
    </span>
  );
}

/** Catalogue select plus an own U-value; both for a new and an existing surface. */
function useConstruction(kind: SurfaceType, s?: Pick<RoomSurface, 'construction' | 'uValue'>) {
  const group = constructionGroup(kind);
  const options = group ? CONSTRUCTIONS.filter((c) => c.group === group) : [];
  const [key, setKey] = useState(s?.uValue == null ? (s?.construction ?? options[0]?.key ?? '') : '');
  const [u, setU] = useState(str(s?.uValue));
  return {
    options,
    key,
    setKey,
    u,
    setU,
    body: () => (key ? { construction: key, uValue: null } : { construction: null, uValue: toNum(u) }),
  };
}

function ConstructionFields({ c }: { c: ReturnType<typeof useConstruction> }) {
  const { t } = useTranslation();
  const picked = construction(c.key);
  return (
    <>
      {c.options.length > 0 && (
        <Field label={t('envelope.construction')}>
          {(id) => (
            <Select id={id} value={c.key} onChange={(e) => c.setKey(e.target.value)}>
              {c.options.map((o) => (
                <option key={o.key} value={o.key}>
                  {constructionName(t, o.key)} ({t('envelope.uShort', { value: formatFixed(o.u, 2) })})
                </option>
              ))}
              <option value="">{t('envelope.ownU')}</option>
            </Select>
          )}
        </Field>
      )}
      {!c.key && (
        <Field label={t('envelope.uValue')}>
          {(id) => <Input id={id} inputMode="decimal" required value={c.u} onChange={(e) => c.setU(e.target.value)} />}
        </Field>
      )}
      <p className="text-xs text-ink-muted sm:col-span-full">{picked ? constructionSource(t, picked) : t('envelope.uHint')}</p>
    </>
  );
}

function AdjacencyFields({
  house,
  room,
  adjacency,
  setAdjacency,
  neighbour,
  setNeighbour,
}: {
  house: HouseDetail;
  room: Room;
  adjacency: Adjacency;
  setAdjacency: (a: Adjacency) => void;
  neighbour: string;
  setNeighbour: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Field label={t('envelope.adjacency')}>
        {(id) => (
          <Select id={id} value={adjacency} onChange={(e) => setAdjacency(e.target.value as Adjacency)}>
            {ADJACENCIES.map((a) => (
              <option key={a} value={a}>
                {t(`envelope.adjacencyType.${a}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {adjacency === 'heated_room' && (
        <Field label={t('envelope.neighbour')}>
          {(id) => (
            <Select id={id} value={neighbour} onChange={(e) => setNeighbour(e.target.value)}>
              <option value="">{t('envelope.neighbourSame')}</option>
              {house.rooms
                .filter((r) => r.id !== room.id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({formatTemp(r.targetTempC)})
                  </option>
                ))}
            </Select>
          )}
        </Field>
      )}
    </>
  );
}

function SurfaceForm({
  house,
  room,
  surface,
  result,
  openings,
  compact = false,
  m,
}: {
  house: HouseDetail;
  room: Room;
  surface: RoomSurface;
  result: SurfaceResult;
  openings: number;
  /** Below the surface's own line, which already shows label, figures and issues. */
  compact?: boolean;
  m: Mutation;
}) {
  const { t } = useTranslation();
  const opening = surface.parentId != null;
  const [area, setArea] = useState(str(surface.areaM2));
  const [adjacency, setAdjacency] = useState<Adjacency>(surface.adjacency ?? 'outside');
  const [neighbour, setNeighbour] = useState(surface.adjacentRoomId ?? '');
  const c = useConstruction(surface.kind, surface);
  const label = surfaceLabel(t, surface);
  // Area from the outline when none is entered (walls from an edge, floor and ceiling).
  const derived = surface.areaM2 == null && result.areaM2 != null ? result.areaM2 : null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void m.run(() =>
      api.updateSurface(surface.id, {
        areaM2: toNum(area),
        ...c.body(),
        ...(opening ? {} : { adjacency, adjacentRoomId: adjacency === 'heated_room' && neighbour ? neighbour : null }),
      }),
    );
  };
  const remove = () => {
    const text = openings > 0 ? t('envelope.deleteWallConfirm', { label, count: openings }) : t('envelope.deleteSurfaceConfirm', { label });
    if (window.confirm(text)) void m.run(() => api.deleteSurface(surface.id));
  };
  return (
    <form onSubmit={save} aria-label={label} className="space-y-2">
      {!compact && (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">{label}</span>
            <span className="num text-ink-muted">
              {t('envelope.uShort', { value: formatFixed(result.u, 2) })} · {lossText(t, result)}
            </span>
          </div>
          <Issues result={result} />
        </>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('envelope.area')}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              required={opening}
              value={area}
              placeholder={derived != null ? t('envelope.areaFromOutline', { value: formatFixed(derived, 1) }) : undefined}
              onChange={(e) => setArea(e.target.value)}
            />
          )}
        </Field>
        {!opening && <AdjacencyFields house={house} room={room} adjacency={adjacency} setAdjacency={setAdjacency} neighbour={neighbour} setNeighbour={setNeighbour} />}
        <ConstructionFields c={c} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={m.busy}>
          {t('common.save')}
        </Button>
        <Button variant="danger" disabled={m.busy} onClick={remove}>
          {t('common.delete')}
        </Button>
      </div>
    </form>
  );
}

const TOP_KINDS = ['wall', 'floor', 'ceiling'] as const;

function NewSurface({
  house,
  room,
  edge,
  m,
  onClose,
}: {
  house: HouseDetail;
  room: Room;
  edge: number | null;
  m: Mutation;
  /** With the new surface, so its form opens next (windows go on a wall). */
  onClose: (added?: RoomSurface) => void;
}) {
  const { t } = useTranslation();
  const outline = roomOutline(room, house.floors);
  const taken = new Set(house.surfaces.filter((s) => s.roomId === room.id && s.edgeIndex != null).map((s) => s.edgeIndex));
  const free = outline ? outline.edgesM.map((_, i) => i).filter((i) => !taken.has(i)) : [];
  const [kind, setKind] = useState<(typeof TOP_KINDS)[number]>('wall');
  const [edgeIndex, setEdgeIndex] = useState(edge != null && free.includes(edge) ? String(edge) : '');
  const [area, setArea] = useState('');
  const [adjacency, setAdjacency] = useState<Adjacency>('outside');
  const [neighbour, setNeighbour] = useState('');
  const c = useConstruction(kind);
  const onEdge = kind === 'wall' && edgeIndex !== '';
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const before = new Set(house.surfaces.map((s) => s.id));
    let added: RoomSurface | undefined;
    const ok = await m.run(async () => {
      const h = await api.addSurface(room.id, {
        kind,
        edgeIndex: onEdge ? Number(edgeIndex) : null,
        areaM2: toNum(area),
        adjacency,
        adjacentRoomId: adjacency === 'heated_room' && neighbour ? neighbour : null,
        ...c.body(),
      });
      added = h.surfaces.find((s) => !before.has(s.id));
      return h;
    });
    if (ok) onClose(added);
  };
  return (
    <form onSubmit={add} aria-label={t('envelope.addSurface')} className="space-y-2 border-t border-hairline pt-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('envelope.kind')}>
          {(id) => (
            <Select
              id={id}
              value={kind}
              onChange={(e) => {
                const k = e.target.value as (typeof TOP_KINDS)[number];
                setKind(k);
                const first = CONSTRUCTIONS.find((x) => x.group === k);
                c.setKey(first?.key ?? '');
              }}
            >
              {TOP_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`envelope.surfaceKind.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {kind === 'wall' && outline && (
          <Field label={t('envelope.edgeField')}>
            {(id) => (
              <Select id={id} value={edgeIndex} onChange={(e) => setEdgeIndex(e.target.value)}>
                <option value="">{t('envelope.noEdge')}</option>
                {free.map((i) => (
                  <option key={i} value={i}>
                    {t('envelope.edgeLength', { n: i + 1, length: `${formatFixed(outline.edgesM[i]!, 2)} m` })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('envelope.area')}>
          {(id) => <Input id={id} inputMode="decimal" required={!onEdge && !(outline && kind !== 'wall')} value={area} onChange={(e) => setArea(e.target.value)} />}
        </Field>
        <AdjacencyFields house={house} room={room} adjacency={adjacency} setAdjacency={setAdjacency} neighbour={neighbour} setNeighbour={setNeighbour} />
        <ConstructionFields c={c} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={m.busy}>
          {t('envelope.addSurface')}
        </Button>
        <Button onClick={() => onClose()}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

function NewOpening({ wall, m }: { wall: RoomSurface; m: Mutation }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<'window' | 'door'>('window');
  const [area, setArea] = useState('');
  const c = useConstruction(kind);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    await m.run(() => api.addSurface(wall.roomId, { kind, parentId: wall.id, areaM2: toNum(area), ...c.body() }));
  };
  return (
    <li>
      <form onSubmit={add} aria-label={`${t('envelope.addOpening')}: ${surfaceLabel(t, wall)}`} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
        <Field label={t('envelope.openingKind')}>
          {(id) => (
            <Select
              id={id}
              value={kind}
              onChange={(e) => {
                const k = e.target.value as 'window' | 'door';
                setKind(k);
                c.setKey(k === 'window' ? (CONSTRUCTIONS.find((x) => x.group === 'window')?.key ?? '') : '');
              }}
            >
              <option value="window">{t('envelope.surfaceKind.window')}</option>
              <option value="door">{t('envelope.surfaceKind.door')}</option>
            </Select>
          )}
        </Field>
        <Field label={t('envelope.area')}>
          {(id) => <Input id={id} inputMode="decimal" required value={area} onChange={(e) => setArea(e.target.value)} />}
        </Field>
        <ConstructionFields c={c} />
        <Button type="submit" disabled={m.busy}>
          {t('envelope.addOpening')}
        </Button>
      </form>
    </li>
  );
}

// ---------------------------------------------------------------- consumption

function ConsumptionCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const c = house.consumption;
  const carrier = c.energyCarrier ? CARRIERS[c.energyCarrier] : null;
  const unit = carrier?.unit ?? '–';
  const est = consumptionEstimate(c);
  const remove = (year: number) => {
    if (window.confirm(t('envelope.deleteYearConfirm', { year }))) void m.run(() => api.deleteConsumption(house.id, year));
  };
  return (
    <Card title={t('envelope.consumption')}>
      <p className="mb-3 text-sm text-ink-muted">{t('envelope.consumptionHint')}</p>
      {canEdit ? (
        <ConsumptionForm key={JSON.stringify({ ...c, years: undefined })} house={house} m={m} />
      ) : (
        <dl className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2">
          <Pair label={t('envelope.carrier')} value={c.energyCarrier ? t(`envelope.carrierType.${c.energyCarrier}`) : t('envelope.carrierNone')} />
          {carrier && <Pair label={t('envelope.heatingValue', { unit })} value={formatNumber(c.heatingValueKwh ?? carrier.heatingValueKwh)} />}
          {carrier && (
            <Pair label={c.energyCarrier === 'electricity' ? t('envelope.efficiencyHeatPump') : t('envelope.efficiency')} value={formatFixed(c.efficiency ?? carrier.efficiency, 2)} />
          )}
          <Pair label={t('envelope.hotWater')} value={formatNumber(Math.round(c.hotWaterShare * 1000) / 10)} />
          <Pair label={t('envelope.fullLoadHours')} value={formatNumber(c.fullLoadHours)} />
        </dl>
      )}
      <h3 className="mt-4 text-sm font-semibold">{t('envelope.years')}</h3>
      {c.years.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('envelope.noYears')}</p>
      ) : (
        <ul className="divide-y divide-hairline text-sm">
          {c.years.map((y) => (
            <li key={y.year} className="flex items-center justify-between gap-3 py-1">
              <span className="num">{y.year}</span>
              <span className="flex items-center gap-2">
                <span className="num">
                  {formatNumber(y.amount)} {unit}
                </span>
                {canEdit && (
                  <Button variant="danger" disabled={m.busy} onClick={() => remove(y.year)} aria-label={`${t('common.delete')} ${y.year}`}>
                    {t('common.delete')}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {est && (
        <p className="mt-2 text-sm text-ink-muted">
          {t('envelope.meanAmount', { value: formatNumber(Math.round(est.meanAmount)), unit, kwh: formatNumber(Math.round(est.spaceHeatKwh)) })}
        </p>
      )}
      {canEdit && <NewYear key={c.years.length} house={house} unit={unit} m={m} />}
      <Errors m={m} />
    </Card>
  );
}

function ConsumptionForm({ house, m }: { house: HouseDetail; m: Mutation }) {
  const { t } = useTranslation();
  const c = house.consumption;
  const [carrier, setCarrier] = useState<EnergyCarrier | ''>(c.energyCarrier ?? '');
  const [heatingValue, setHeatingValue] = useState(str(c.heatingValueKwh));
  const [efficiency, setEfficiency] = useState(str(c.efficiency));
  const [hotWater, setHotWater] = useState(str(Math.round(c.hotWaterShare * 1000) / 10));
  const [hours, setHours] = useState(str(c.fullLoadHours));
  const d = carrier ? CARRIERS[carrier] : null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    const share = toNum(hotWater);
    void m.run(() =>
      api.updateEnvelope(house.id, {
        energyCarrier: carrier || null,
        heatingValueKwh: toNum(heatingValue),
        efficiency: toNum(efficiency),
        hotWaterShare: share == null ? ENVELOPE_DEFAULTS.hotWaterShare : share / 100,
        fullLoadHours: Math.round(toNum(hours) ?? ENVELOPE_DEFAULTS.fullLoadHours),
      }),
    );
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('envelope.carrier')} hint={carrier ? t(`envelope.carrierSource.${carrier}`) : undefined}>
          {(id) => (
            <Select id={id} value={carrier} onChange={(e) => setCarrier(e.target.value as EnergyCarrier | '')}>
              <option value="">{t('envelope.carrierNone')}</option>
              {ENERGY_CARRIERS.map((k) => (
                <option key={k} value={k}>
                  {t(`envelope.carrierType.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('envelope.heatingValue', { unit: d?.unit ?? '–' })}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={heatingValue}
              placeholder={d ? t('envelope.defaultValue', { value: formatNumber(d.heatingValueKwh) }) : undefined}
              onChange={(e) => setHeatingValue(e.target.value)}
            />
          )}
        </Field>
        <Field label={carrier === 'electricity' ? t('envelope.efficiencyHeatPump') : t('envelope.efficiency')} hint={t('envelope.efficiencyHint')}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={efficiency}
              placeholder={d ? t('envelope.defaultValue', { value: formatFixed(d.efficiency, 2) }) : undefined}
              onChange={(e) => setEfficiency(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('envelope.hotWater')} hint={t('envelope.hotWaterHint')}>
          {(id) => <Input id={id} inputMode="decimal" value={hotWater} onChange={(e) => setHotWater(e.target.value)} />}
        </Field>
        <Field label={t('envelope.fullLoadHours')} hint={t('envelope.fullLoadHoursHint')}>
          {(id) => <Input id={id} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} />}
        </Field>
      </div>
      <Button type="submit" variant="primary" disabled={m.busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}

function NewYear({ house, unit, m }: { house: HouseDetail; unit: string; m: Mutation }) {
  const { t } = useTranslation();
  const taken = new Set(house.consumption.years.map((y) => y.year));
  let next = new Date().getFullYear() - 1;
  while (taken.has(next)) next--;
  const [year, setYear] = useState(String(next));
  const [amount, setAmount] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const a = toNum(amount);
    if (a == null) return;
    void m.run(() => api.putConsumption(house.id, Number(year), a));
  };
  return (
    <form onSubmit={add} aria-label={t('envelope.years')} className="mt-3 grid grid-cols-2 gap-2 border-t border-hairline pt-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
      <Field label={t('envelope.year')}>
        {(id) => <Input id={id} inputMode="numeric" required value={year} onChange={(e) => setYear(e.target.value)} />}
      </Field>
      <Field label={t('envelope.amount', { unit })}>
        {(id) => <Input id={id} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
      <Button type="submit" disabled={m.busy}>
        {t('common.add')}
      </Button>
    </form>
  );
}
