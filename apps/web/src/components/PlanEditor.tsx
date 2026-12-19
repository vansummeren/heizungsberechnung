import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  nodeInfo,
  polygonCentroid,
  polylineLengthPx,
  runFrom,
  runTo,
  scaleFromReference,
  type Floor,
  type HouseDetail,
  type PipeRun,
  type PlanPoint,
  type SupplyLevel,
} from '@hb/shared';
import { api } from '../lib/api';
import { runLabel } from '../lib/deleteWarnings';
import { formatMeters, formatNumber } from '../lib/format';
import type { Mutation } from '../lib/useHouseMutation';
import { Button, Field, Input, Notice, Select, cx } from './ui';
import { HelpTextLink } from './HelpLink';

export type Tool = 'view' | 'scale' | 'generator' | 'manifold' | 'marker' | 'outline' | 'pipe';
const TOOLS: Tool[] = ['view', 'scale', 'generator', 'manifold', 'marker', 'outline', 'pipe'];
const ZOOMS = [1, 1.5, 2, 3, 4];

// The plan is paper: overlays use the light palette in both themes so they stay legible.
export const SUPPLY_COLOUR: Record<SupplyLevel, string> = { low: '#0f766e', medium: '#a16207', high: '#b91c1c' };
const INK = '#1c1917';
const ROOM = '#1d4ed8';

const round1 = (v: number) => Math.round(v * 10) / 10;
const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));


interface Props {
  house: HouseDetail;
  floor: Floor;
  canEdit: boolean;
  m: Mutation;
}

/**
 * FR-01b, architecture §5.2: the plan image with an SVG overlay. Taps are turned into
 * plan pixels; markers keep their size on screen whatever the zoom.
 */
export function PlanEditor({ house, floor, canEdit, m }: Props) {
  const { t } = useTranslation();
  const plan = floor.plan!;
  const W = plan.widthPx;
  const H = plan.heightPx;
  const svgRef = useRef<SVGSVGElement>(null);
  const [unit, setUnit] = useState(1); // plan pixels per screen pixel
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<Tool>('view');
  const [target, setTarget] = useState('');
  const [draft, setDraft] = useState<PlanPoint[]>([]);
  const [refLength, setRefLength] = useState('');

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => setUnit(W / Math.max(1, svg.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, [W, zoom]);

  // A new tool or target starts a new drawing.
  useEffect(() => setDraft([]), [tool, target, floor.id]);

  const generator = house.generators[0];
  const onThisFloor = (floorId: string | null) => floorId === floor.id;
  const roomsHere = house.rooms.filter((r) => r.floorId === floor.id || r.floorId == null);
  const options: { id: string; label: string }[] =
    tool === 'manifold'
      ? house.manifolds.map((x) => ({ id: x.id, label: x.name }))
      : tool === 'marker' || tool === 'outline'
        ? roomsHere.map((r) => ({ id: r.id, label: r.name }))
        : tool === 'pipe'
          ? house.pipeRuns.map((p) => ({ id: p.id, label: runLabel(house, p, t('plan.generatorNode')) }))
          : [];
  const selected = options.some((o) => o.id === target) ? target : (options[0]?.id ?? '');
  const run = tool === 'pipe' ? house.pipeRuns.find((p) => p.id === selected) : undefined;
  const runStart = run ? posOn(runFrom(run)) : null;
  const runEnd = run ? posOn(runTo(run)) : null;

  function posOn(ref: ReturnType<typeof runFrom>): PlanPoint | null {
    if (!ref) return null;
    const info = nodeInfo(house, ref);
    return info && info.pos && onThisFloor(info.floorId) ? info.pos : null;
  }

  const place = (p: PlanPoint) => {
    const at = { floorId: floor.id, posX: p[0], posY: p[1] };
    switch (tool) {
      case 'generator':
        if (generator) void m.run(() => api.updateGenerator(generator.id, at));
        return;
      case 'manifold':
        if (selected) void m.run(() => api.updateManifold(selected, at));
        return;
      case 'marker':
        if (selected) void m.run(() => api.updateRoom(selected, at));
        return;
      case 'scale':
        setDraft((d) => (d.length >= 2 ? [p] : [...d, p]));
        return;
      case 'outline':
      case 'pipe':
        if (selected) setDraft((d) => [...d, p]);
        return;
      case 'view':
        return;
    }
  };

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    if (!canEdit || tool === 'view' || m.busy) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    if (x < 0 || y < 0 || x > W || y > H) return;
    place([round1(x), round1(y)]);
  };

  const pipePath = (): PlanPoint[] => [...(runStart ? [runStart] : []), ...draft, ...(runEnd ? [runEnd] : [])];
  const scale = floor.scalePxPerM;
  const reference = draft.length === 2 ? scaleFromReference(draft[0]!, draft[1]!, toNum(refLength) ?? 0) : null;

  const finish = async () => {
    if (tool === 'scale' && reference) {
      if (await m.run(() => api.updateFloor(floor.id, { scalePxPerM: Math.round(reference * 10_000) / 10_000 }))) {
        setDraft([]);
        setRefLength('');
      }
    } else if (tool === 'outline' && selected && draft.length >= 3) {
      if (await m.run(() => api.updateRoom(selected, { floorId: floor.id, polygon: draft }))) setDraft([]);
    } else if (tool === 'pipe' && run) {
      const path = pipePath();
      if (path.length >= 2 && (await m.run(() => api.updatePipeRun(run.id, { floorId: floor.id, path })))) setDraft([]);
    }
  };

  const clear = () => {
    const none = { floorId: null, posX: null, posY: null };
    if (tool === 'generator' && generator) void m.run(() => api.updateGenerator(generator.id, none));
    if (tool === 'manifold' && selected) void m.run(() => api.updateManifold(selected, none));
    if (tool === 'marker' && selected) void m.run(() => api.updateRoom(selected, { posX: null, posY: null }));
    // An outline or a traced path takes a while to draw again, so those ask first.
    if (tool === 'outline' && selected) {
      const name = house.rooms.find((x) => x.id === selected)?.name ?? '';
      if (window.confirm(t('plan.clearOutlineConfirm', { name }))) void m.run(() => api.updateRoom(selected, { polygon: null }));
    }
    if (tool === 'pipe' && run) {
      const name = runLabel(house, run, t('plan.generatorNode'));
      if (window.confirm(t('plan.clearPathConfirm', { name }))) void m.run(() => api.updatePipeRun(run.id, { path: null }));
    }
  };

  // ------------------------------------------------------------ drawing helpers
  const r = 7 * unit; // marker radius: 7 screen pixels
  const font = 13 * unit;
  const label = (x: number, y: number, text: string, key: string) => (
    <text
      key={key}
      x={x + r * 1.4}
      y={y + font * 0.35}
      fontSize={font}
      fill={INK}
      stroke="#ffffff"
      strokeWidth={3 * unit}
      paintOrder="stroke"
      className="select-none font-sans"
    >
      {text}
    </text>
  );
  const pipeWidth = (d: number | null) => Math.min(9, Math.max(2.5, (d ?? 16) / 5));
  const circuitOf = (id: string) => house.circuits.find((c) => c.id === id);

  const highlight = (id: string) => tool !== 'view' && id === selected;

  return (
    <div className="space-y-3">
      {canEdit && (
        <div role="toolbar" aria-label={t('plan.tool.view')} className="flex flex-wrap gap-1.5">
          {TOOLS.map((x) => (
            <Button
              key={x}
              variant={tool === x ? 'primary' : 'secondary'}
              aria-pressed={tool === x}
              className="min-h-9 px-3"
              onClick={() => setTool(x)}
            >
              {t(`plan.tool.${x}`)}
            </Button>
          ))}
        </div>
      )}

      {canEdit && tool !== 'view' && (
        <ToolPanel
          tool={tool}
          options={options}
          selected={selected}
          setTarget={setTarget}
          hasGenerator={!!generator}
          draft={draft}
          scale={scale}
          refLength={refLength}
          setRefLength={setRefLength}
          reference={reference}
          drawnM={tool === 'pipe' && scale ? polylineLengthPx(pipePath()) / scale : null}
          canFinish={
            (tool === 'scale' && reference != null) ||
            (tool === 'outline' && draft.length >= 3) ||
            (tool === 'pipe' && pipePath().length >= 2)
          }
          busy={m.busy}
          onFinish={() => void finish()}
          onUndo={() => setDraft((d) => d.slice(0, -1))}
          onClear={clear}
          otherFloor={otherFloorOf()}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-muted">
        <span className="num">
          {scale ? (
            t('plan.scaleValue', { px: formatNumber(Math.round(scale * 10) / 10) })
          ) : (
            <>
              {t('plan.notCalibrated')} <HelpTextLink to="scale" />
            </>
          )}
        </span>
        <span className="flex items-center gap-1">
          {t('plan.zoom')}
          {ZOOMS.map((z) => (
            <Button key={z} variant={zoom === z ? 'primary' : 'ghost'} aria-pressed={zoom === z} className="min-h-9 px-2" onClick={() => setZoom(z)}>
              {formatNumber(z)}×
            </Button>
          ))}
        </span>
      </div>

      <div className="max-h-[75vh] overflow-auto rounded-lg border border-hairline bg-white">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: `${zoom * 100}%` }}
          className={cx('block h-auto', canEdit && tool !== 'view' && 'cursor-crosshair')}
          onClick={onClick}
          role="img"
          aria-label={t('plan.planAlt', { label: floor.label })}
          data-testid="plan-svg"
        >
          <image href={api.planUrl(floor)} width={W} height={H} />

          {house.rooms
            .filter((x) => onThisFloor(x.floorId) && x.polygon && x.polygon.length >= 3)
            .map((x) => (
              <polygon
                key={`p${x.id}`}
                points={x.polygon!.map((p) => p.join(',')).join(' ')}
                fill={ROOM}
                fillOpacity={highlight(x.id) ? 0.18 : 0.08}
                stroke={ROOM}
                strokeWidth={highlight(x.id) ? 3 : 1.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}

          {house.pipeRuns
            .filter((p) => onThisFloor(p.floorId) && p.path && p.path.length >= 2 && !(tool === 'pipe' && p.id === selected && draft.length > 0))
            .map((p) => (
              <polyline
                key={`l${p.id}`}
                points={p.path!.map((q) => q.join(',')).join(' ')}
                fill="none"
                stroke={SUPPLY_COLOUR[circuitOf(p.circuitId)?.supplyLevel ?? 'medium']}
                strokeOpacity={highlight(p.id) ? 1 : 0.85}
                strokeWidth={pipeWidth(p.diameterMm) + (highlight(p.id) ? 2 : 0)}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}

          {house.rooms
            .filter((x) => onThisFloor(x.floorId))
            .map((x) => {
              const marker: PlanPoint | null = x.posX != null && x.posY != null ? [x.posX, x.posY] : null;
              const at = marker ?? (x.polygon && x.polygon.length >= 3 ? polygonCentroid(x.polygon) : null);
              if (!at) return null;
              return (
                <g key={`r${x.id}`}>
                  {marker && <circle cx={at[0]} cy={at[1]} r={highlight(x.id) ? r * 1.3 : r} fill={ROOM} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                  {label(at[0], at[1], x.name, `rl${x.id}`)}
                </g>
              );
            })}

          {house.manifolds
            .filter((x) => onThisFloor(x.floorId) && x.posX != null && x.posY != null)
            .map((x) => {
              const s = (highlight(x.id) ? 1.3 : 1) * r * 1.2;
              return (
                <g key={`m${x.id}`}>
                  <rect
                    x={x.posX! - s}
                    y={x.posY! - s}
                    width={2 * s}
                    height={2 * s}
                    transform={`rotate(45 ${x.posX} ${x.posY})`}
                    fill={SUPPLY_COLOUR.medium}
                    stroke="#fff"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                  {label(x.posX!, x.posY!, x.name, `ml${x.id}`)}
                </g>
              );
            })}

          {generator && onThisFloor(generator.floorId) && generator.posX != null && generator.posY != null && (
            <g>
              <rect x={generator.posX - r * 1.3} y={generator.posY - r * 1.3} width={r * 2.6} height={r * 2.6} fill={INK} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              {label(generator.posX, generator.posY, t('plan.generatorNode'), 'gl')}
            </g>
          )}

          {/* drawing in progress */}
          {tool === 'scale' && draft.length > 0 && (
            <g>
              {draft.length === 2 && (
                <line x1={draft[0]![0]} y1={draft[0]![1]} x2={draft[1]![0]} y2={draft[1]![1]} stroke="#c2410c" strokeWidth={3} strokeDasharray="8 5" vectorEffect="non-scaling-stroke" />
              )}
              {draft.map((p, i) => (
                <circle key={i} cx={p[0]} cy={p[1]} r={r * 0.7} fill="#c2410c" />
              ))}
            </g>
          )}
          {tool === 'outline' && draft.length > 0 && (
            <polyline
              points={[...draft, ...(draft.length >= 3 ? [draft[0]!] : [])].map((p) => p.join(',')).join(' ')}
              fill={ROOM}
              fillOpacity={0.12}
              stroke={ROOM}
              strokeWidth={3}
              strokeDasharray="8 5"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {tool === 'pipe' && run && pipePath().length > 0 && (
            <g>
              <polyline
                points={pipePath().map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke={SUPPLY_COLOUR[circuitOf(run.circuitId)?.supplyLevel ?? 'medium']}
                strokeWidth={pipeWidth(run.diameterMm) + 1}
                strokeDasharray="10 6"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              {draft.map((p, i) => (
                <circle key={i} cx={p[0]} cy={p[1]} r={r * 0.6} fill={INK} />
              ))}
            </g>
          )}
        </svg>
      </div>
    </div>
  );

  /** For the manifold and marker tools: the chosen item is placed on another floor. */
  function otherFloorOf(): string | null {
    const floorId =
      tool === 'manifold'
        ? house.manifolds.find((x) => x.id === selected)?.floorId
        : tool === 'generator'
          ? generator?.floorId
          : tool === 'marker'
            ? house.rooms.find((x) => x.id === selected && x.posX != null)?.floorId
            : null;
    if (!floorId || floorId === floor.id) return null;
    return house.floors.find((f) => f.id === floorId)?.label ?? null;
  }
}

interface PanelProps {
  tool: Exclude<Tool, 'view'>;
  options: { id: string; label: string }[];
  selected: string;
  setTarget: (id: string) => void;
  hasGenerator: boolean;
  draft: PlanPoint[];
  scale: number | null;
  refLength: string;
  setRefLength: (v: string) => void;
  reference: number | null;
  drawnM: number | null;
  canFinish: boolean;
  busy: boolean;
  onFinish: () => void;
  onUndo: () => void;
  onClear: () => void;
  otherFloor: string | null;
}

function ToolPanel(p: PanelProps) {
  const { t } = useTranslation();
  const needsTarget = p.tool === 'manifold' || p.tool === 'marker' || p.tool === 'outline' || p.tool === 'pipe';
  const help = {
    scale: t('plan.scaleHelp'),
    generator: p.hasGenerator ? t('plan.generatorHelp') : t('plan.noGenerator'),
    manifold: p.options.length ? t('plan.manifoldHelp') : t('plan.noManifolds'),
    marker: t('plan.markerHelp'),
    outline: t('plan.outlineHelp'),
    pipe: p.options.length ? t('plan.pipeHelp') : t('plan.noPipeRuns'),
  }[p.tool];
  const targetLabel = p.tool === 'manifold' ? t('plan.manifold') : p.tool === 'pipe' ? t('plan.pipeRun') : t('plan.room');
  const draws = p.tool === 'scale' || p.tool === 'outline' || p.tool === 'pipe';

  return (
    <div className="space-y-3 rounded-lg border border-hairline p-3">
      <p className="text-sm text-ink-muted">{help}</p>
      {needsTarget && p.options.length > 0 && (
        <Field label={targetLabel}>
          {(id) => (
            <Select id={id} value={p.selected} onChange={(e) => p.setTarget(e.target.value)}>
              {p.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {p.otherFloor && <Notice>{t('plan.otherFloor', { label: p.otherFloor })}</Notice>}
      {p.tool === 'scale' && p.draft.length === 2 && (
        <Field label={t('plan.referenceLength')}>
          {(id) => <Input id={id} inputMode="decimal" value={p.refLength} onChange={(e) => p.setRefLength(e.target.value)} />}
        </Field>
      )}
      {draws && (
        <div className="num text-sm text-ink-muted">
          {t('plan.points', { count: p.draft.length })}
          {p.drawnM != null && p.drawnM > 0 && <> · {t('plan.drawnLength', { length: formatMeters(p.drawnM) })}</>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {draws && (
          <Button variant="primary" disabled={!p.canFinish || p.busy} onClick={p.onFinish}>
            {p.tool === 'scale' ? t('plan.setScale') : t('plan.finish')}
          </Button>
        )}
        {draws && p.draft.length > 0 && <Button onClick={p.onUndo}>{t('plan.undo')}</Button>}
        {p.tool !== 'scale' && (p.tool === 'generator' ? p.hasGenerator : p.options.length > 0) && (
          <Button variant="ghost" disabled={p.busy} onClick={p.onClear}>
            {p.tool === 'outline' ? t('plan.clearOutline') : p.tool === 'pipe' ? t('plan.clearPath') : t('plan.clearPlacement')}
          </Button>
        )}
      </div>
    </div>
  );
}
