import { useTranslation } from 'react-i18next';
import { LOGIN_ERRORS, type LoginError } from '@hb/shared';
import { loginUrl } from '../lib/api';
import { SettingsMenu } from './SettingsMenu';
import { AppVersion } from './AppVersion';
import { Logo } from './graphics';

function loginErrorFromUrl(): LoginError | null {
  const code = new URLSearchParams(window.location.search).get('loginError');
  return (LOGIN_ERRORS as readonly string[]).includes(code ?? '') ? (code as LoginError) : null;
}

export function LoginScreen() {
  const { t } = useTranslation();
  const error = loginErrorFromUrl();
  const returnTo = error ? '/' : undefined;

  return (
    <main className="relative mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6">
      <div className="absolute top-3 right-4">
        <SettingsMenu />
      </div>
      <div className="space-y-3">
        <Logo className="h-16 w-16" />
        <h1 className="text-4xl font-semibold tracking-tight">{t('app.name')}</h1>
        <p className="text-lg text-ink-muted">{t('app.tagline')}</p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-gate/40 bg-gate/10 px-4 py-3 text-sm">
          {t(`auth.errors.${error}`)}
        </p>
      )}
      <div className="space-y-3">
        <a
          href={loginUrl(returnTo)}
          className="block rounded-lg bg-ink px-5 py-3 text-center font-medium text-surface transition-opacity hover:opacity-90"
        >
          {t('auth.login')}
        </a>
        <p className="text-sm text-ink-muted">{t('auth.loginHint')}</p>
      </div>
      <AppVersion />
    </main>
  );
}
