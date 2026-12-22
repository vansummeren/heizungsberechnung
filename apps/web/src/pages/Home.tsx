import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { INSULATION_GRADES, type DueItem, type InsulationGrade } from '@hb/shared';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { formatDayTime } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Field, Input, Notice, Select } from '../components/ui';
import { Art } from '../components/graphics';

export function Home() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const houses = useResource(() => api.houses(), []);
  const [name, setName] = useState('');
  const [insulation, setInsulation] = useState<InsulationGrade | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const house = await api.createHouse({ name, insulationGrade: insulation || null });
      navigate(`/haus/${house.id}`);
    } catch (err) {
      setError(errorText(t, err));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <DueList />

      <h1 className="text-2xl font-semibold tracking-tight">{t('home.title')}</h1>

      {houses.data && houses.data.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {houses.data.map((h) => (
            <li key={h.id}>
              <Link
                to={h.activeProcessId ? `/abgleich/${h.activeProcessId}` : `/haus/${h.id}`}
                className="block rounded-xl border border-hairline bg-surface-raised p-4 transition hover:border-ink/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{h.name}</span>
                  <Badge>{t(`enums.role.${h.role}`)}</Badge>
                </div>
                <div className="mt-1 text-sm text-ink-muted">
                  {h.insulationGrade ? t(`enums.insulation.${h.insulationGrade}`) : ''}
                  {h.activeProcessId && <span className="ml-2 text-perfect">● {t('home.activeProcess')}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {houses.data && houses.data.length === 0 && (
        <div className="flex items-center gap-4">
          <Art name="house" className="h-16 w-16" />
          <div>
          <p className="font-medium">{t('home.empty')}</p>
          <p className="text-ink-muted">{t('home.emptyHint')}</p>
          </div>
        </div>
      )}

      <Card title={t('home.newHouse')}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
          <Field label={t('home.houseName')}>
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
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {t('home.create')}
          </Button>
        </form>
        {error && <div className="mt-3"><Notice tone="warm">{error}</Notice></div>}
      </Card>

      <p className="text-sm text-ink-muted">
        <Link to="/umzug" className="underline underline-offset-4 hover:text-ink">
          {t('transfer.title')}
        </Link>
        {' – '}
        {t('transfer.linkHint')}
      </p>
    </div>
  );
}

/** D-12, D-34: what is due across all processes the person can work on, most urgent first. */
function DueList() {
  const { t } = useTranslation();
  const due = useResource(() => api.due(), []);
  if (!due.data || due.data.length === 0) return null;
  const now = new Date();

  return (
    <Card title={t('due.title')}>
      <ul className="divide-y divide-hairline">
        {due.data.map((d) => (
          <DueRow key={d.processId} item={d} now={now} />
        ))}
      </ul>
    </Card>
  );
}

function DueRow({ item, now }: { item: DueItem; now: Date }) {
  const { t } = useTranslation();
  const isNow = new Date(item.at) <= now;
  // Waiting and weather are information, not tasks.
  const muted = item.kind === 'wait' || item.kind === 'too_warm';
  const text = item.kind === 'give_feedback' ? t('due.give_feedback', { count: item.rooms ?? 0 }) : t(`due.${item.kind}`);

  return (
    <li>
      <Link to={`/abgleich/${item.processId}`} className="flex items-start justify-between gap-3 py-2 hover:underline">
        <span className="min-w-0">
          <span className={muted ? 'text-ink-muted' : 'font-medium'}>{text}</span>
          <span className="block truncate text-xs text-ink-muted">
            {item.houseName} · {item.processName}
          </span>
        </span>
        {item.kind !== 'too_warm' && (
          <span className={`num shrink-0 text-sm ${isNow ? 'font-medium text-perfect' : 'text-ink-muted'}`}>
            {isNow ? t('due.now') : t('due.from', { date: formatDayTime(item.at) })}
          </span>
        )}
      </Link>
    </li>
  );
}
