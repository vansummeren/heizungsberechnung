import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { HouseExport } from '@hb/shared';
import { api } from '../lib/api';
import { download, fileName, roomsCsv } from '../lib/exportCsv';
import { formatDate, formatMeters, formatDateTime, formatNumber, formatSlope, formatTemp } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card } from '../components/ui';
import { PageTitle } from '../components/graphics';

const th = 'px-2 py-1.5 text-left text-xs font-medium text-ink-muted';
const td = 'px-2 py-1.5 align-top';

/**
 * D-36: a summary of the house for a heating engineer or a later replacement of the
 * heat generator: curves with the estimated supply temperatures, rooms with their
 * emitters and last feedback, and the history of each balancing process. Printable;
 * the same data as CSV (rooms) and JSON (everything).
 */
export function Summary() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const data = useResource(() => api.exportHouse(id), [id]);

  if (data.loading && !data.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  if (!data.data) return <p className="text-ink-muted">{t('error.notFound')}</p>;
  const x = data.data;
  const temps = x.circuits.find((c) => c.supplyTempC.length > 0)?.supplyTempC.map((p) => p.outdoorC) ?? [];

  return (
    <div className="space-y-5">
      <div>
        <Link to={`/haus/${id}`} className="text-sm text-ink-muted hover:text-ink print:hidden">
          ← {x.house.name}
        </Link>
        <div className="mt-1">
          <PageTitle art="summary">{t('export.title', { name: x.house.name })}</PageTitle>
        </div>
        <p className="text-sm text-ink-muted">
          {[x.house.insulationGrade ? t(`enums.insulation.${x.house.insulationGrade}`) : null, t('export.asOf', { time: formatDateTime(x.exportedAt) })]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 print:hidden">
          <Button variant="primary" onClick={() => window.print()}>
            {t('export.print')}
          </Button>
          <Button onClick={() => download(fileName(x, 'csv'), roomsCsv(x, t), 'text/csv;charset=utf-8')}>{t('export.csv.download')}</Button>
          <Button onClick={() => download(fileName(x, 'json'), JSON.stringify(x, null, 2), 'application/json')}>{t('export.json')}</Button>
        </div>
      </div>

      {x.generators.length > 0 && (
        <Card title={t('house.generator')}>
          {x.generators.map((g, i) => (
            <p key={i}>
              {t(`enums.generator.${g.type}`)}
              {(g.manufacturer || g.model) && <span className="text-ink-muted"> · {[g.manufacturer, g.model].filter(Boolean).join(' ')}</span>}
            </p>
          ))}
        </Card>
      )}

      <Card title={t('house.circuits')}>
        <p className="mb-3 text-sm text-ink-muted">{t('export.curveHint')}</p>
        <div className="overflow-x-auto">
          <table className="num w-full text-sm">
            <thead>
              <tr className="border-b border-hairline">
                <th className={th}>{t('house.circuit')}</th>
                <th className={th}>{t('terms.slope')}</th>
                <th className={th}>{t('terms.shift')}</th>
                {temps.map((o) => (
                  <th key={o} className={th}>
                    {t('export.supplyAt', { temp: formatTemp(o, 0) })}
                  </th>
                ))}
                <th className={th}>{t('house.minSupplyTemp')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {x.circuits.map((c) => (
                <tr key={c.id}>
                  <td className={td}>
                    <div className="font-medium">{c.name}</div>
                    <div className="text-xs text-ink-muted">
                      {t(`enums.supply.${c.supplyLevel}`)} · {t(`enums.circuitStatus.${c.status}`)}
                    </div>
                  </td>
                  <td className={td}>{formatSlope(c.slope)}</td>
                  <td className={td}>{formatNumber(c.shift, true)}</td>
                  {temps.map((o) => (
                    <td key={o} className={td}>
                      {formatTemp(c.supplyTempC.find((p) => p.outdoorC === o)?.supplyC, 0)}
                    </td>
                  ))}
                  <td className={td}>{formatTemp(c.minSupplyTempC, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('house.rooms')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline">
                <th className={th}>{t('house.roomName')}</th>
                <th className={th}>{t('house.circuit')}</th>
                <th className={th}>{t('house.targetTemp')}</th>
                <th className={th}>{t('house.emitters')}</th>
                <th className={th}>{t('export.lastFeedback')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {x.rooms.map((r) => (
                <tr key={r.id}>
                  <td className={td}>
                    <div className="font-medium">{r.name}</div>
                    {r.floor && <div className="text-xs text-ink-muted">{r.floor}</div>}
                    {r.supplyLengthM != null && (
                      <div className="num text-xs text-ink-muted">
                        {t('plan.pipeRun')}: {formatMeters(r.supplyLengthM)}
                      </div>
                    )}
                    {r.undersizedSuspect && <Badge tone="cold">{t('process.undersizedMarked')}</Badge>}
                  </td>
                  <td className={td}>{r.circuitName ?? t('house.unassigned')}</td>
                  <td className={`${td} num`}>{formatTemp(r.targetTempC)}</td>
                  <td className={`${td} num`}>
                    {r.emitters.length === 0 && t('common.none')}
                    {r.emitters.map((e, i) => (
                      <div key={i}>
                        {e.name ?? t(`enums.emitter.${e.type}`)}
                        {e.setting != null && ` · ${formatNumber(e.setting)}${e.scaleMax != null ? ` / ${formatNumber(e.scaleMax)}` : ''}`}
                        {e.flowLMin != null && ` · ${formatNumber(e.flowLMin)} l/min`}
                        {e.valveType === 'afc' && ' · AFC'}
                      </div>
                    ))}
                  </td>
                  <td className={td}>
                    {r.lastFeedback ? (
                      <>
                        {t(`enums.feedback.${r.lastFeedback.feedback}`)}
                        <div className="num text-xs text-ink-muted">{formatDate(r.lastFeedback.at)}</div>
                      </>
                    ) : (
                      t('common.none')
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {x.pipeRuns.length > 0 && (
        <Card title={t('plan.pipeRuns')}>
          <div className="overflow-x-auto">
            <table className="num w-full text-sm">
              <thead>
                <tr className="border-b border-hairline">
                  <th className={th}>{t('house.circuit')}</th>
                  <th className={th}>{t('plan.from')}</th>
                  <th className={th}>{t('plan.to')}</th>
                  <th className={th}>{t('plan.diameter')}</th>
                  <th className={th}>{t('plan.horizontal')}</th>
                  <th className={th}>{t('plan.verticalShort')}</th>
                  <th className={th}>{t('plan.total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {x.pipeRuns.map((p, i) => (
                  <tr key={i}>
                    <td className={td}>{p.circuitName}</td>
                    <td className={td}>{p.from.name ?? t('plan.generatorNode')}</td>
                    <td className={td}>{p.to.name}</td>
                    <td className={td}>{formatNumber(p.diameterMm)}</td>
                    <td className={td}>{formatMeters(p.horizontalM)}</td>
                    <td className={td}>{formatMeters(p.verticalM)}</td>
                    <td className={td}>{formatMeters(p.totalM)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {x.processes.map((p) => (
        <ProcessHistory key={p.id} p={p} />
      ))}
    </div>
  );
}

function ProcessHistory({ p }: { p: HouseExport['processes'][number] }) {
  const { t } = useTranslation();
  const value = (c: (typeof p.changes)[number], v: number | null) =>
    c.parameter === 'slope' ? formatSlope(v) : formatNumber(v, c.parameter === 'shift');

  return (
    <Card title={p.name} aside={t(`enums.processStatus.${p.status}`)} className="break-inside-avoid-page">
      <p className="mb-3 text-sm text-ink-muted">
        {[p.startedAt && t('export.started', { date: formatDate(p.startedAt) }), p.completedAt && t('export.completed', { date: formatDate(p.completedAt) })]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {p.changes.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('process.logEmpty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="num w-full text-sm">
            <thead>
              <tr className="border-b border-hairline">
                <th className={th}>{t('export.when')}</th>
                <th className={th}>{t('export.what')}</th>
                <th className={th}>{t('export.change')}</th>
                <th className={th}>{t('process.weather')}</th>
                <th className={th}>{t('export.reason')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {p.changes.map((c, i) => (
                <tr key={i} className={c.rolledBack ? 'text-ink-muted' : undefined}>
                  <td className={td}>{formatDateTime(c.at)}</td>
                  <td className={td}>
                    {c.target} · {t(`enums.parameter.${c.parameter}`)}
                  </td>
                  <td className={td}>
                    {value(c, c.oldValue)} → {value(c, c.newValue)}
                  </td>
                  <td className={td}>{formatTemp(c.outdoorTempC)}</td>
                  <td className={td}>
                    {t(`enums.reason.${c.reason}`)}
                    {c.rolledBack && ` (${t('process.rolledBack')})`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
