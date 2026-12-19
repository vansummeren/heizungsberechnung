import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { HouseDetail, RoomStatus, SupplyLevel } from '@hb/shared';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { buildModel, toneOf, type RoomTone } from '../lib/model3d';
import { useResource } from '../lib/useResource';
import { Button, Notice } from '../components/ui';
import { Scene3D, UNDERSIZED_COLOUR } from '../components/Scene3D';
import { PageTitle } from '../components/graphics';
import { HelpLink } from '../components/HelpLink';

const TONE_CLASS: Record<RoomTone, string> = {
  too_cold: 'bg-cold',
  perfect: 'bg-perfect',
  too_warm: 'bg-warm',
  undersized: '',
  none: 'bg-ink-muted',
};
const SUPPLY_CLASS: Record<SupplyLevel, string> = { low: 'bg-supply-low', medium: 'bg-gate', high: 'bg-supply-high' };

/**
 * FR-01d: optional 3D view. This page and three.js are a separate chunk, loaded only
 * when it is opened (architecture §5.3).
 */
export default function View3D() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const house = useResource(() => api.house(id), [id]);
  // Feedback is decoration here: without it (offline, error) the rooms stay neutral.
  const status = useResource(() => api.roomStatus(id).catch(() => [] as RoomStatus[]), [id]);

  if (house.loading && !house.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  if (!house.data) return <p className="text-ink-muted">{t('error.notFound')}</p>;
  return <View house={house.data} statuses={status.data ?? []} />;
}

function View({ house, statuses }: { house: HouseDetail; statuses: RoomStatus[] }) {
  const { t } = useTranslation();
  const [explode, setExplode] = useState(false);
  const [showPlans, setShowPlans] = useState(true);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [resetKey, setResetKey] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [noWebgl, setNoWebgl] = useState(false);

  const model = useMemo(
    () => buildModel(house, statuses, { explode, hiddenFloors: hidden, generatorName: t('plan.generatorNode'), noFloorLabel: t('plan.noFloor') }),
    [house, statuses, explode, hidden, t],
  );
  const allFloors = useMemo(
    () => buildModel(house, [], { explode: false, hiddenFloors: new Set(), generatorName: '', noFloorLabel: t('plan.noFloor') }).floors,
    [house, t],
  );
  const plans = useMemo(
    () =>
      showPlans
        ? new Map(house.floors.filter((f) => f.plan).map((f) => [f.id, { floor: f, url: api.planUrl(f) }]))
        : null,
    [house, showPlans],
  );
  const toggle = (floorId: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(floorId)) next.delete(floorId);
      else next.add(floorId);
      return next;
    });

  const room = picked ? house.rooms.find((r) => r.id === picked) : undefined;
  const roomStatus = picked ? statuses.find((s) => s.roomId === picked) : undefined;
  const levels = new Set(house.circuits.map((c) => c.supplyLevel));

  return (
    <div className="space-y-4">
      <div>
        <Link to={`/haus/${house.id}/plan`} className="text-sm text-ink-muted hover:text-ink">
          ← {t('plan.title')}
        </Link>
        <div className="mt-1">
          <PageTitle art="view3d" after={<HelpLink to="view3d" />}>{t('view3d.title')}</PageTitle>
        </div>
        <p className="text-ink-muted">{t('view3d.intro')}</p>
      </div>

      {house.rooms.length === 0 ? (
        <Notice>{t('view3d.noData')}</Notice>
      ) : noWebgl ? (
        <Notice tone="warm">{t('view3d.noWebgl')}</Notice>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={explode} onChange={(e) => setExplode(e.target.checked)} className="size-4" />
              {t('view3d.explode')}
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={showPlans} onChange={(e) => setShowPlans(e.target.checked)} className="size-4" />
              {t('view3d.plans')}
            </label>
            <Button className="min-h-9 px-3" onClick={() => setResetKey((k) => k + 1)}>
              {t('view3d.reset')}
            </Button>
          </div>
          {allFloors.length > 1 && (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <legend className="sr-only">{t('view3d.floors')}</legend>
              <span className="text-ink-muted">{t('view3d.floors')}:</span>
              {allFloors.map((f) => (
                <label key={f.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={!hidden.has(f.id)} onChange={() => toggle(f.id)} className="size-4" />
                  {f.label}
                </label>
              ))}
            </fieldset>
          )}

          <Scene3D model={model} plans={plans} resetKey={resetKey} onPick={setPicked} onError={() => setNoWebgl(true)} />

          <p className="min-h-6 text-sm" aria-live="polite">
            {room && (
              <>
                <span className="font-medium">{room.name}</span>
                {' · '}
                {toneOf(roomStatus) === 'undersized'
                  ? t('view3d.undersized')
                  : roomStatus?.feedback
                    ? `${t(`enums.feedback.${roomStatus.feedback}`)} (${formatDateTime(roomStatus.at)})`
                    : t('view3d.noFeedback')}
              </>
            )}
          </p>
        </>
      )}

      <section aria-label={t('view3d.legend')} className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <h2 className="mb-1 font-semibold">{t('view3d.rooms')}</h2>
          <ul className="space-y-1">
            {(['too_cold', 'perfect', 'too_warm', 'undersized', 'none'] as const).map((tone) => (
              <li key={tone} className="flex items-center gap-2">
                <span
                  className={`inline-block size-3 rounded-sm ${TONE_CLASS[tone]}`}
                  style={tone === 'undersized' ? { background: UNDERSIZED_COLOUR } : undefined}
                />
                {tone === 'undersized' ? t('view3d.undersized') : tone === 'none' ? t('view3d.noFeedback') : t(`enums.feedback.${tone}`)}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-1 font-semibold">{t('view3d.pipes')}</h2>
          <ul className="space-y-1">
            {(['high', 'medium', 'low'] as const)
              .filter((l) => levels.has(l) || house.circuits.length === 0)
              .map((l) => (
                <li key={l} className="flex items-center gap-2">
                  <span className={`inline-block h-1.5 w-6 rounded-full ${SUPPLY_CLASS[l]}`} />
                  {t(`enums.supply.${l}`)}
                </li>
              ))}
          </ul>
        </div>
      </section>

      <div className="space-y-1 text-sm text-ink-muted">
        <p className="num">
          {t('view3d.summary', {
            rooms: house.rooms.length,
            manifolds: house.manifolds.length,
            pipes: house.pipeRuns.length,
            floors: house.floors.length,
          })}
        </p>
        <p>{t('view3d.placeholder')}</p>
        {model.uncalibrated.length > 0 && <p>{t('plan.notCalibrated')} ({model.uncalibrated.join(', ')})</p>}
        {model.unplaced.length > 0 && <p>{t('view3d.unplaced', { names: model.unplaced.join(', ') })}</p>}
      </div>
    </div>
  );
}
