import { useTranslation } from 'react-i18next';

/** The running version (D-31), small and muted: X.Y.Z for a release, sha-<commit> otherwise. */
export function AppVersion({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const version = import.meta.env.VITE_APP_VERSION || 'dev';
  return <p className={`num text-xs text-ink-muted ${className}`}>{t('app.version', { version })}</p>;
}
