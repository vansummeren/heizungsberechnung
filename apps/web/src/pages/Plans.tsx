import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  circuitLengthRows,
  floorElevations,
  runLength,
  type Floor,
  type HouseDetail,
  type LengthHint,
  type Manifold,
  type PipeRun,
} from '@hb/shared';
import { api } from '../lib/api';
import { formatMeters, formatNumber } from '../lib/format';
import { ACCEPT, isPdf, openPdf, prepareImage, preparePdfPage, type PdfFile } from '../lib/planImage';
import { useHouseMutation, type Mutation } from '../lib/useHouseMutation';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Explain, Field, Input, Notice, Select } from '../components/ui';
import { PlanEditor, runLabel } from '../components/PlanEditor';
import { LevelInput, levelText, parseLevel, useLevelFromLabel } from '../components/FloorLevel';

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const str = (n: number | null | undefined): string => (n == null ? '' : String(n));

/** FR-01b: optional floor plans, manifolds and pipe runs of a house. */
export function Plans() {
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

  return (
    <div className="space-y-5">
      <div>
        <Link to={`/haus/${h.id}`} className="text-sm text-ink-muted hover:text-ink">
          ← {h.name}
        </Link>
        <div className="mt-1 flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t('plan.title')}</h1>
          {isOwner && (
            <Button variant={canEdit ? 'primary' : 'secondary'} className="shrink-0" onClick={() => setEditing((e) => !e)}>
              {canEdit ? t('house.editDone') : t('house.edit')}
            </Button>
          )}
        </div>
        <p className="text-ink-muted">{t('plan.intro')}</p>
        <Link to={`/haus/${h.id}/3d`} className="mt-1 inline-block text-sm font-medium underline">
          {t('plan.view3d')}
        </Link>
        {isOwner && !canEdit && h.floors.length === 0 && (
          <div className="mt-3">
            <Notice>{t('plan.editHint')}</Notice>
          </div>
        )}
      </div>
      <FloorsCard house={h} setHouse={house.set} canEdit={canEdit} />
      {h.floors.length > 0 && <PlanCard house={h} setHouse={house.set} canEdit={canEdit} />}
      <ManifoldsCard house={h} setHouse={house.set} canEdit={canEdit} />
      <PipeRunsCard house={h} setHouse={house.set} canEdit={canEdit} />
      <LengthsCard house={h} />
    </div>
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

// ---------------------------------------------------------------- floors

function FloorsCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const missing = house.floors.filter((f) => f.level == null);
  const elevations = floorElevations(house.floors);
  return (
    <Card title={t('plan.floors')}>
      <p className="mb-3 text-sm text-ink-muted">{t('plan.floorsHint')}</p>
      {missing.length > 0 && (
        <div className="mb-3">
          <Notice tone="warm">{t('plan.levelMissing', { labels: missing.map((f) => f.label).join(', ') })}</Notice>
        </div>
      )}
      {house.floors.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('plan.noFloors')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {house.floors.map((f) => (
            <FloorRow
              key={`${f.id}:${f.label}:${f.elevationM}:${f.heightM}:${f.level}`}
              floor={f}
              derivedElevation={elevations.get(f.id) ?? null}
              canEdit={canEdit}
              m={m}
            />
          ))}
        </ul>
      )}
      {canEdit && <NewFloor house={house} m={m} />}
      <Errors m={m} />
    </Card>
  );
}

function FloorRow({ floor, derivedElevation, canEdit, m }: { floor: Floor; derivedElevation: number | null; canEdit: boolean; m: Mutation }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(floor.label);
  const [level, setLevel] = useState(floor.level == null ? '' : String(floor.level));
  const [elevation, setElevation] = useState(str(floor.elevationM));
  const [height, setHeight] = useState(str(floor.heightM));
  if (!canEdit) {
    return (
      <li className="flex flex-wrap items-baseline justify-between gap-2 py-2">
        <span>
          <span className="font-medium">{floor.label}</span>
          <span className="ml-2 text-sm text-ink-muted">{levelText(t, floor.level)}</span>
        </span>
        <span className="num text-sm text-ink-muted">
          {t('plan.elevation')}: {formatNumber(derivedElevation)} · {t('plan.height')}: {formatNumber(floor.heightM)}
        </span>
      </li>
    );
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = parseLevel(level);
    void m.run(() =>
      api.updateFloor(floor.id, { label, elevationM: toNum(elevation), heightM: toNum(height), ...(n == null ? {} : { level: n }) }),
    );
  };
  const remove = () => {
    if (window.confirm(t('plan.deleteFloorConfirm', { label: floor.label }))) void m.run(() => api.deleteFloor(floor.id));
  };
  return (
    <li className="py-3">
      <form onSubmit={save} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto_auto] sm:items-end">
        <Field label={t('plan.floorLabel')}>{(id) => <Input id={id} value={label} required onChange={(e) => setLabel(e.target.value)} />}</Field>
        <Field label={t('plan.level')}>{(id) => <LevelInput id={id} value={level} onChange={setLevel} />}</Field>
        <Field label={t('plan.elevation')}>
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={elevation}
              placeholder={floor.elevationM == null && derivedElevation != null ? formatNumber(derivedElevation) : undefined}
              onChange={(e) => setElevation(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('plan.height')}>{(id) => <Input id={id} inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} />}</Field>
        <Button type="submit" disabled={m.busy || parseLevel(level) == null}>
          {t('common.save')}
        </Button>
        <Button variant="danger" disabled={m.busy} onClick={remove}>
          {t('common.delete')}
        </Button>
      </form>
    </li>
  );
}

function NewFloor({ house, m }: { house: HouseDetail; m: Mutation }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [round, setRound] = useState(0);
  const [level, setLevel] = useLevelFromLabel(label, house.floors, round);
  const [elevation, setElevation] = useState('');
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const n = parseLevel(level);
    if (n == null) return;
    if (await m.run(() => api.addFloor(house.id, { label: label.trim(), level: n, elevationM: toNum(elevation) }))) {
      setLabel('');
      setElevation('');
      setRound((r) => r + 1);
    }
  };
  return (
    <form onSubmit={add} className="mt-3 grid grid-cols-2 gap-2 border-t border-hairline pt-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
      <Field label={t('plan.floorLabel')}>{(id) => <Input id={id} value={label} required onChange={(e) => setLabel(e.target.value)} />}</Field>
      <Field label={t('plan.level')}>{(id) => <LevelInput id={id} value={level} onChange={setLevel} />}</Field>
      <Field label={t('plan.elevation')}>{(id) => <Input id={id} inputMode="decimal" value={elevation} onChange={(e) => setElevation(e.target.value)} />}</Field>
      <Button type="submit" variant="primary" disabled={m.busy || !label.trim() || parseLevel(level) == null}>
        {t('plan.addFloor')}
      </Button>
    </form>
  );
}

// ---------------------------------------------------------------- plan per floor

function PlanCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  // Opens on the ground floor where there is one (D-37)
  const [floorId, setFloorId] = useState((house.floors.find((f) => f.level === 0) ?? house.floors[0]!).id);
  const floor = house.floors.find((f) => f.id === floorId) ?? house.floors[0]!;
  const [replacing, setReplacing] = useState(false);

  const removePlan = () => {
    if (window.confirm(t('plan.removeConfirm', { label: floor.label }))) void m.run(() => api.deletePlan(floor.id));
  };

  return (
    <Card title={floor.label}>
      {house.floors.length > 1 && (
        <div role="tablist" className="mb-3 flex flex-wrap gap-1.5">
          {house.floors.map((f) => (
            <Button
              key={f.id}
              role="tab"
              aria-selected={f.id === floor.id}
              variant={f.id === floor.id ? 'primary' : 'secondary'}
              className="min-h-9 px-3"
              onClick={() => {
                setFloorId(f.id);
                setReplacing(false);
              }}
            >
              {f.label}
            </Button>
          ))}
        </div>
      )}
      {floor.plan ? (
        <PlanEditor key={floor.id} house={house} floor={floor} canEdit={canEdit} m={m} />
      ) : (
        <p className="text-sm text-ink-muted">{t('plan.noPlan')}</p>
      )}
      {canEdit && (!floor.plan || replacing) && <PlanUpload key={floor.id} floor={floor} m={m} onDone={() => setReplacing(false)} />}
      {canEdit && floor.plan && !replacing && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => setReplacing(true)}>{t('plan.replace')}</Button>
          <Button variant="danger" disabled={m.busy} onClick={removePlan}>
            {t('plan.remove')}
          </Button>
        </div>
      )}
      <Errors m={m} />
    </Card>
  );
}

function PlanUpload({ floor, m, onDone }: { floor: Floor; m: Mutation; onDone: () => void }) {
  const { t } = useTranslation();
  const [pdf, setPdf] = useState<PdfFile | null>(null);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);

  // Preview of the chosen PDF page, small; the upload renders it again at full size.
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    void pdf
      .render(page, 900)
      .then((canvas) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png')))
      .then((blob) => {
        if (!alive || !blob) return;
        if (previewRef.current) URL.revokeObjectURL(previewRef.current);
        previewRef.current = URL.createObjectURL(blob);
        setPreview(previewRef.current);
      })
      .catch(() => alive && setProblem(t('plan.pdfFailed')));
    return () => {
      alive = false;
    };
  }, [pdf, page, t]);
  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      pdf?.close();
    },
    [pdf],
  );

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setPreparing(true);
    try {
      if (isPdf(file)) {
        const doc = await openPdf(file).catch(() => null);
        if (!doc) return setProblem(t('plan.pdfFailed'));
        setPage(1);
        setPdf(doc);
        return;
      }
      const image = await prepareImage(file).catch(() => null);
      if (!image) return setProblem(t('plan.imageFailed'));
      if (await m.run(() => api.uploadPlan(floor.id, image, null))) onDone();
    } finally {
      setPreparing(false);
    }
  };

  const usePage = async () => {
    if (!pdf) return;
    setPreparing(true);
    try {
      const image = await preparePdfPage(pdf, page).catch(() => null);
      if (!image) return setProblem(t('plan.pdfFailed'));
      if (await m.run(() => api.uploadPlan(floor.id, image, page))) onDone();
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-hairline p-3">
      <Field label={floor.plan ? t('plan.replace') : t('plan.upload')} hint={floor.plan ? t('plan.replaceHint') : t('plan.uploadHint')}>
        {(id) => (
          <input
            id={id}
            type="file"
            accept={ACCEPT}
            disabled={preparing || m.busy}
            onChange={(e) => void choose(e.target.files?.[0])}
            className="text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-hairline file:bg-surface file:px-4 file:text-sm file:font-medium file:text-ink"
          />
        )}
      </Field>
      {pdf && (
        <div className="space-y-2">
          <p className="num text-sm text-ink-muted">{t('plan.pdfPages', { count: pdf.pages })}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('plan.pdfPage')}>
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={pdf.pages}
                  value={page}
                  className="w-28"
                  onChange={(e) => setPage(Math.min(pdf.pages, Math.max(1, Number(e.target.value) || 1)))}
                />
              )}
            </Field>
            <Button variant="primary" disabled={preparing || m.busy} onClick={() => void usePage()}>
              {t('plan.usePage')}
            </Button>
          </div>
          {preview && <img src={preview} alt={t('plan.planAlt', { label: floor.label })} className="max-h-80 rounded border border-hairline bg-white" />}
        </div>
      )}
      {(preparing || m.busy) && <p className="text-sm text-ink-muted">{t('plan.preparing')}</p>}
      {problem && <Notice tone="warm">{problem}</Notice>}
      {floor.plan && (
        <Button variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- manifolds

function ManifoldsCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const [editing, setEditing] = useState<string | null>(null);
  const circuitName = (id: string | null) => house.circuits.find((c) => c.id === id)?.name ?? t('plan.anyCircuit');
  const floorLabel = (id: string | null) => house.floors.find((f) => f.id === id)?.label ?? t('plan.noFloor');

  return (
    <Card title={t('plan.manifolds')}>
      <p className="mb-3 text-sm text-ink-muted">{t('plan.manifoldsHint')}</p>
      {house.manifolds.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('plan.noManifoldsYet')}</p>
      ) : (
        <ul className="divide-y divide-hairline" data-testid="manifolds">
          {house.manifolds.map((x) =>
            editing === x.id ? (
              <li key={x.id} className="py-3">
                <ManifoldForm house={house} m={m} manifold={x} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-medium">{x.name}</div>
                  <div className="text-sm text-ink-muted">
                    {circuitName(x.circuitId)} · {floorLabel(x.floorId)}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Button className="min-h-9 px-3" onClick={() => setEditing(x.id)}>
                      {t('house.change')}
                    </Button>
                    <Button
                      variant="danger"
                      className="min-h-9 px-3"
                      disabled={m.busy}
                      onClick={() => window.confirm(deleteManifoldText(t, house, x)) && void m.run(() => api.deleteManifold(x.id))}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {canEdit && (
        <div className="mt-3 border-t border-hairline pt-3">
          <ManifoldForm house={house} m={m} />
        </div>
      )}
      <Errors m={m} />
    </Card>
  );
}

/** Deleting a manifold deletes the pipe runs from and to it (server cascade), so name them. */
function deleteManifoldText(t: TFunction, house: HouseDetail, manifold: Manifold): string {
  const runs = house.pipeRuns.filter((p) => p.fromManifoldId === manifold.id || p.toManifoldId === manifold.id);
  const head = t('plan.deleteManifoldConfirm', { name: manifold.name });
  if (runs.length === 0) return head;
  const generatorName = t('plan.generatorNode');
  const list = runs.map((p) => `• ${runLabel(house, p, generatorName)}`).join('\n');
  return `${head}\n\n${t('plan.deleteManifoldRuns', { count: runs.length })}\n${list}`;
}

function ManifoldForm({ house, m, manifold, onDone }: { house: HouseDetail; m: Mutation; manifold?: Manifold; onDone?: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(manifold?.name ?? '');
  const [circuitId, setCircuitId] = useState(manifold?.circuitId ?? '');
  const [floorId, setFloorId] = useState(manifold?.floorId ?? '');
  // The position is in pixels of the old floor's plan, so it does not carry over.
  const losesPosition = manifold != null && manifold.posX != null && floorId !== (manifold.floorId ?? '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: name.trim(), circuitId: circuitId || null, floorId: floorId || null };
    if (manifold) {
      const patch = losesPosition ? { ...body, posX: null, posY: null } : body;
      if (await m.run(() => api.updateManifold(manifold.id, patch))) onDone?.();
    } else if (await m.run(() => api.addManifold(house.id, body))) {
      setName('');
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
      <Field label={t('plan.manifoldName')}>{(id) => <Input id={id} value={name} required onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label={t('house.circuit')}>
        {(id) => (
          <Select id={id} value={circuitId} onChange={(e) => setCircuitId(e.target.value)}>
            <option value="">{t('plan.anyCircuit')}</option>
            {house.circuits.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('house.floor')}>
        {(id) => (
          <Select id={id} value={floorId} onChange={(e) => setFloorId(e.target.value)}>
            <option value="">{t('plan.noFloor')}</option>
            {house.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {manifold ? (
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={m.busy || !name.trim()}>
            {t('common.save')}
          </Button>
          <Button type="button" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : (
        <Button type="submit" variant="primary" disabled={m.busy || !name.trim()}>
          {t('plan.addManifold')}
        </Button>
      )}
      {losesPosition && <p className="text-sm text-ink-muted sm:col-span-4">{t('plan.manifoldMoveHint')}</p>}
    </form>
  );
}

// ---------------------------------------------------------------- pipe runs

function PipeRunsCard({ house, setHouse, canEdit }: CardProps) {
  const { t } = useTranslation();
  const m = useHouseMutation(setHouse);
  const [editing, setEditing] = useState<string | null>(null);
  const generatorName = t('plan.generatorNode');

  return (
    <Card title={t('plan.pipeRuns')}>
      <p className="mb-3 text-sm text-ink-muted">{t('plan.pipeRunsHint')}</p>
      {house.pipeRuns.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('plan.noPipeRunsYet')}</p>
      ) : (
        <ul className="divide-y divide-hairline" data-testid="pipe-runs">
          {house.pipeRuns.map((p) =>
            editing === p.id ? (
              <li key={p.id} className="py-3">
                <PipeRunForm house={house} m={m} run={p} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <PipeRunRow key={p.id} house={house} run={p} label={runLabel(house, p, generatorName)} canEdit={canEdit} m={m} onEdit={() => setEditing(p.id)} />
            ),
          )}
        </ul>
      )}
      {canEdit && house.circuits.length > 0 && (
        <div className="mt-3 border-t border-hairline pt-3">
          <PipeRunForm house={house} m={m} />
        </div>
      )}
      <Errors m={m} />
    </Card>
  );
}

function PipeRunRow({ house, run, label, canEdit, m, onEdit }: { house: HouseDetail; run: PipeRun; label: string; canEdit: boolean; m: Mutation; onEdit: () => void }) {
  const { t } = useTranslation();
  const l = runLength(house, run);
  const circuit = house.circuits.find((c) => c.id === run.circuitId);
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2">
      <div className="min-w-0">
        <div className="font-medium">{label}</div>
        <div className="text-sm text-ink-muted">
          {circuit?.name}
          {run.diameterMm != null && <span className="num"> · Ø {formatNumber(run.diameterMm)} mm</span>}
        </div>
        <div className="num text-sm text-ink-muted">
          {t('plan.horizontal')} {formatMeters(l.horizontalM)}
          {l.horizontalSource && ` (${t(`plan.source.${l.horizontalSource}`)})`}
          {l.verticalM > 0 && (
            <>
              {' · '}
              {t('plan.verticalShort')} {formatMeters(l.verticalM)}
              {l.verticalSource && ` (${t(`plan.source.${l.verticalSource}`)})`}
            </>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="num font-semibold">{formatMeters(l.totalM)}</span>
        {canEdit && (
          <>
            <Button className="min-h-9 px-3" onClick={onEdit}>
              {t('house.change')}
            </Button>
            <Button variant="danger" className="min-h-9 px-3" disabled={m.busy} onClick={() => window.confirm(`${label}: ${t('common.delete')}?`) && void m.run(() => api.deletePipeRun(run.id))}>
              {t('common.delete')}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** Start and end are encoded as "g:<id>", "m:<id>", "r:<id>" in the selects. */
function PipeRunForm({ house, m, run, onDone }: { house: HouseDetail; m: Mutation; run?: PipeRun; onDone?: () => void }) {
  const { t } = useTranslation();
  const gen = house.generators[0];
  const [circuitId, setCircuitId] = useState(run?.circuitId ?? house.circuits[0]?.id ?? '');
  const [from, setFrom] = useState(
    run ? (run.fromGeneratorId ? `g:${run.fromGeneratorId}` : `m:${run.fromManifoldId}`) : gen ? `g:${gen.id}` : house.manifolds[0] ? `m:${house.manifolds[0].id}` : '',
  );
  const [to, setTo] = useState(run ? (run.toManifoldId ? `m:${run.toManifoldId}` : `r:${run.toRoomId}`) : '');
  const [diameter, setDiameter] = useState(str(run?.diameterMm));
  const [length, setLength] = useState(str(run?.estimatedLengthM));
  const [vertical, setVertical] = useState(str(run?.verticalM));

  const rooms = house.rooms.filter((r) => r.circuitId === circuitId || r.circuitId == null);
  const toOptions = [
    ...house.manifolds.filter((x) => `m:${x.id}` !== from).map((x) => ({ value: `m:${x.id}`, label: `${t('plan.manifold')}: ${x.name}` })),
    ...rooms.map((r) => ({ value: `r:${r.id}`, label: r.name })),
  ];
  const toValue = toOptions.some((o) => o.value === to) ? to : (toOptions[0]?.value ?? '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const [fk, fid] = from.split(':') as [string, string];
    const [tk, tid] = toValue.split(':') as [string, string];
    const body = {
      circuitId,
      fromGeneratorId: fk === 'g' ? fid : null,
      fromManifoldId: fk === 'm' ? fid : null,
      toManifoldId: tk === 'm' ? tid : null,
      toRoomId: tk === 'r' ? tid : null,
      diameterMm: toNum(diameter),
      estimatedLengthM: toNum(length),
      verticalM: toNum(vertical),
    };
    const done = await m.run(() => (run ? api.updatePipeRun(run.id, body) : api.addPipeRun(house.id, body)));
    if (done) {
      if (!run) {
        setLength('');
        setVertical('');
      }
      onDone?.();
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-2 sm:grid-cols-3 sm:items-end">
      <Field label={t('house.circuit')}>
        {(id) => (
          <Select id={id} value={circuitId} onChange={(e) => setCircuitId(e.target.value)}>
            {house.circuits.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('plan.from')}>
        {(id) => (
          <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>
            {gen && <option value={`g:${gen.id}`}>{t('plan.generatorNode')}</option>}
            {house.manifolds.map((x) => (
              <option key={x.id} value={`m:${x.id}`}>
                {`${t('plan.manifold')}: ${x.name}`}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('plan.to')}>
        {(id) => (
          <Select id={id} value={toValue} onChange={(e) => setTo(e.target.value)}>
            {toOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('plan.diameter')}>{(id) => <Input id={id} inputMode="decimal" value={diameter} onChange={(e) => setDiameter(e.target.value)} />}</Field>
      <Field label={t('plan.estimatedLength')} hint={t('plan.estimatedLengthHint')}>
        {(id) => <Input id={id} inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} />}
      </Field>
      <Field label={t('plan.vertical')} hint={t('plan.verticalHint')}>
        {(id) => <Input id={id} inputMode="decimal" value={vertical} onChange={(e) => setVertical(e.target.value)} />}
      </Field>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" variant="primary" disabled={m.busy || !from || !toValue || !circuitId}>
          {run ? t('common.save') : t('plan.addPipeRun')}
        </Button>
        {run && <Button onClick={onDone}>{t('common.cancel')}</Button>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- lengths per room

const HINT_TONE: Record<LengthHint, 'warm' | 'neutral' | 'cold' | 'gate'> = { short: 'warm', middle: 'neutral', long: 'cold', afc: 'gate' };

function LengthsCard({ house }: { house: HouseDetail }) {
  const { t } = useTranslation();
  const circuits = house.circuits
    .map((c) => ({ circuit: c, rows: circuitLengthRows(house, c.id).filter((r) => r.runIds.length > 0) }))
    .filter((x) => x.rows.length > 0);
  const roomName = (id: string) => house.rooms.find((r) => r.id === id)?.name ?? '?';
  return (
    <Card title={t('plan.lengths')}>
      <p className="mb-3 text-sm text-ink-muted">{t('plan.lengthsHint')}</p>
      {circuits.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('plan.noLengths')}</p>
      ) : (
        <div className="space-y-4" data-testid="lengths">
          {circuits.map(({ circuit, rows }) => (
            <div key={circuit.id}>
              <h3 className="mb-1 text-sm font-semibold">{circuit.name}</h3>
              <ul className="divide-y divide-hairline">
                {rows.map((r) => (
                  <li key={r.roomId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{roomName(r.roomId)}</span>
                    <span className="flex items-center gap-2">
                      {!r.complete && <Badge>{t('plan.incomplete')}</Badge>}
                      {r.hint && <Badge tone={HINT_TONE[r.hint]}>{t(`plan.hint.${r.hint}`)}</Badge>}
                      <span className="num w-20 text-right font-semibold">{formatMeters(r.lengthM)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {circuits.some((c) => c.rows.some((r) => !r.complete)) && <Explain term={t('plan.incomplete')}>{t('plan.incompleteHint')}</Explain>}
          <Explain term={t('plan.hint.afc')}>{t('plan.afcExplain')}</Explain>
        </div>
      )}
    </Card>
  );
}
