import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Me } from '@hb/shared';
import { api } from '../lib/api';
import { AppVersion } from './AppVersion';
import { ThemeSwitch } from './ThemeSwitch';

export function Layout({ me, children }: { me: Me; children: ReactNode }) {
  const { t } = useTranslation();
  const name = me.displayName ?? me.email ?? '';

  const logout = async () => {
    window.location.href = await api.logout().catch(() => '/');
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-hairline bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <span className="font-semibold tracking-tight">{t('app.name')}</span>
          <div className="flex items-center gap-3 text-sm">
            <ThemeSwitch />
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
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-6">
        <AppVersion />
      </footer>
    </div>
  );
}
