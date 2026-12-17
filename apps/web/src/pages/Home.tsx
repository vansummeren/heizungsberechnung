import { useTranslation } from 'react-i18next';

export function Home() {
  const { t } = useTranslation();
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t('home.title')}</h1>
      <div className="rounded-xl border border-hairline bg-surface-raised p-6">
        <p className="font-medium">{t('home.empty')}</p>
        <p className="mt-1 text-ink-muted">{t('home.emptyHint')}</p>
      </div>
    </section>
  );
}
