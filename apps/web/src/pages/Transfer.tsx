import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TransferResult } from '@hb/shared';
import { Button, Card, Field, Input, Notice } from '../components/ui';
import { HelpTextLink } from '../components/HelpLink';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { download } from '../lib/exportCsv';
import { formatDateTime } from '../lib/format';
import { offline } from '../lib/offline';
import { readTransfer, type TransferPreview } from '../lib/transfer';
import { useResource } from '../lib/useResource';

/** D-47: takes whole houses to another instance of the app, plans and history included. */
export function Transfer() {
  const { t } = useTranslation();
  const houses = useResource(() => api.houses(), []);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link to="/" className="text-sm text-ink-muted hover:text-ink">
          ← {t('home.title')}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t('transfer.title')}</h1>
        <p className="text-ink-muted">
          {t('transfer.intro')} <HelpTextLink to="transfer" />
        </p>
      </div>
      {houses.error != null && <Notice tone="warm">{errorText(t, houses.error)}</Notice>}
      <ExportCard houses={houses.data} />
      <ImportCard existing={houses.data?.map((h) => h.name) ?? []} onDone={houses.reload} />
    </div>
  );
}

function ExportCard({ houses }: { houses: Awaited<ReturnType<typeof api.houses>> | null }) {
  const { t } = useTranslation();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!houses) return null;
  const own = houses.filter((h) => h.role === 'owner');
  const chosen = own.filter((h) => !skipped.has(h.id));
  const waiting = offline.pending().length;

  const toggle = (id: string) =>
    setSkipped((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await api.exportTransfer(chosen.map((h) => h.id));
      download(`heizungsabgleich-umzug-${new Date().toISOString().slice(0, 10)}.json`, file, 'application/json');
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('transfer.export.title')}>
      {own.length === 0 ? (
        <p className="text-ink-muted">{t('transfer.export.none')}</p>
      ) : (
        <div className="space-y-3">
          <fieldset>
            <legend className="text-sm text-ink-muted">{t('transfer.export.choose')}</legend>
            {own.map((h) => (
              <label key={h.id} className="flex min-h-11 items-center gap-3">
                <input type="checkbox" checked={!skipped.has(h.id)} onChange={() => toggle(h.id)} className="size-4" />
                {h.name}
              </label>
            ))}
          </fieldset>
          {own.length < houses.length && <p className="text-sm text-ink-muted">{t('transfer.export.ownersOnly')}</p>}
          {waiting > 0 && <Notice tone="gate">{t('transfer.export.waiting', { count: waiting })}</Notice>}
          <Button variant="primary" disabled={busy || chosen.length === 0} onClick={() => void run()}>
            {t(busy ? 'transfer.export.busy' : 'transfer.export.button')}
          </Button>
          <p className="text-sm text-ink-muted">{t('transfer.export.private')}</p>
        </div>
      )}
      {error && <div className="mt-3"><Notice tone="warm">{error}</Notice></div>}
    </Card>
  );
}

function ImportCard({ existing, onDone }: { existing: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<{ file: File; preview: TransferPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<TransferResult | null>(null);

  const choose = async (file: File | undefined) => {
    setChosen(null);
    setError(null);
    setDone(null);
    if (!file) return;
    const preview = await readTransfer(file);
    if (typeof preview === 'string') setError(t(`process.error.${preview}`));
    else setChosen({ file, preview });
  };
  const run = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await api.importTransfer(chosen.file));
      setChosen(null);
      onDone();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('transfer.import.title')}>
      <div className="space-y-3">
        <Field label={t('transfer.import.file')} hint={t('transfer.import.hint')}>
          {(id) => (
            <Input
              id={id}
              type="file"
              accept=".json,application/json"
              disabled={busy}
              className="py-2"
              onChange={(e) => void choose(e.target.files?.[0])}
            />
          )}
        </Field>
        {chosen && (
          <>
            <p className="text-sm text-ink-muted">{t('transfer.import.from', { time: formatDateTime(chosen.preview.exportedAt) })}</p>
            <ul className="divide-y divide-hairline">
              {chosen.preview.houses.map((h, i) => (
                <li key={i} className="py-2">
                  <span className="font-medium">{h.name}</span>
                  <span className="block text-sm text-ink-muted">
                    {[
                      t('transfer.import.rooms', { count: h.rooms }),
                      t('transfer.import.plans', { count: h.plans }),
                      t('transfer.import.processes', { count: h.processes }),
                    ].join(' · ')}
                  </span>
                  {existing.includes(h.name) && <span className="block text-sm text-gate">{t('transfer.import.sameName')}</span>}
                </li>
              ))}
            </ul>
            <Button variant="primary" disabled={busy} onClick={() => void run()}>
              {t(busy ? 'transfer.import.busy' : 'transfer.import.button')}
            </Button>
          </>
        )}
        {done && (
          <Notice tone="perfect">
            {t('transfer.import.done')}
            <ul>
              {done.houses.map((h) => (
                <li key={h.id}>
                  <Link to={`/haus/${h.id}`} className="font-medium underline">
                    {h.name}
                  </Link>
                </li>
              ))}
            </ul>
          </Notice>
        )}
        {error && <Notice tone="warm">{error}</Notice>}
      </div>
    </Card>
  );
}
