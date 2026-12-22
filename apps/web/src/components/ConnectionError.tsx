import { useTranslation } from 'react-i18next';
import { failureText } from '../lib/errors';
import { useOffline } from '../lib/offline';
import { AppVersion } from './AppVersion';
import { SettingsMenu } from './SettingsMenu';
import { Logo } from './graphics';
import { Button } from './ui';

/** The app cannot start: the server is unreachable (or answers with an error) and nothing saved is shown. */
export function ConnectionError({ status }: { status: number | null }) {
  const { t } = useTranslation();
  const { failure } = useOffline();
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="absolute top-3 right-4">
        <SettingsMenu />
      </div>
      <Logo className="h-16 w-16" />
      <div role="alert" className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{t(status ? 'error.server' : 'error.offline')}</h1>
        <p className="text-sm break-words text-ink-muted">
          {status ? t('error.status', { status }) : failure && failureText(t, failure)}
        </p>
      </div>
      <Button variant="primary" onClick={() => window.location.reload()}>
        {t('offline.retry')}
      </Button>
      <AppVersion />
    </main>
  );
}
