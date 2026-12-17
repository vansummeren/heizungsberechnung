import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { INSULATION_GRADES, type InsulationGrade } from '@hb/shared';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Field, Input, Notice, Select } from '../components/ui';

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
        <div>
          <p className="font-medium">{t('home.empty')}</p>
          <p className="text-ink-muted">{t('home.emptyHint')}</p>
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
    </div>
  );
}
