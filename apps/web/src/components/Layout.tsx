import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Me } from '@hb/shared';
import { api, OfflineError } from '../lib/api';
import { offline } from '../lib/offline';
import { AppVersion } from './AppVersion';
import { OfflineBanner } from './OfflineBanner';
import { SettingsMenu } from './SettingsMenu';
import { Icon, Logo } from './graphics';
import { Link } from 'react-router';

export function Layout({ me, children }: { me: Me; children: ReactNode }) {
  const { t } = useTranslation();
  const name = me.displayName ?? me.email ?? '';

  const logout = async () => {
    // Logout clears this device's copy, the outbox included (D-35).
    const waiting = offline.pending().length;
    if (waiting > 0 && !window.confirm(t('offline.logoutConfirm', { count: waiting }))) return;
    try {
      window.location.href = await api.logout();
    } catch (e) {
      // Only the server can end the session. Going to the start page here would look like
      // a logout that did not work: the session, or the saved state, logs straight in again.
      window.alert(t(e instanceof OfflineError ? 'offline.logoutFailed' : 'error.generic'));
    }
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b print:hidden border-hairline bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" aria-label={t('app.name')} className="flex min-h-11 items-center gap-2 font-semibold tracking-tight">
            <Logo className="h-7 w-7" />
            {/* Phones: the logo alone, so help, settings and logout keep their room */}
            <span className="hidden sm:inline">{t('app.name')}</span>
          </Link>
          <div className="flex items-center gap-2 text-sm sm:gap-3">
            <Link
              to="/hilfe"
              aria-label={t('help.title')}
              title={t('help.title')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-hairline hover:bg-surface-raised"
            >
              <Icon name="help" className="h-5 w-5" />
            </Link>
            <SettingsMenu />
            <span className="hidden text-ink-muted sm:inline" title={t('auth.loggedInAs', { name })}>
              {name}
            </span>
            <button
              type="button"
              onClick={logout}
              className="rounded-md border border-hairline px-3 py-1.5 hover:bg-surface-raised"
            >
              {t('auth.logout')}
            </button>
          </div>
        </div>
        <OfflineBanner />
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-6 print:hidden">
        <AppVersion />
      </footer>
    </div>
  );
}
