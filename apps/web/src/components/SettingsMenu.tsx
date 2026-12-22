import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, setLanguage, type Language } from '../i18n';
import { switchOffline } from '../lib/appShell';
import { useOffline } from '../lib/offline';
import { THEMES, useTheme } from '../lib/theme';
import { Icon } from './graphics';

/** Each language is named in itself, so it can be found whatever is shown now. */
const LANGUAGE_NAMES: Record<Language, string> = { 'de-CH': 'Deutsch', en: 'English' };

function Choice({ checked, onSelect, icon, label, lang }: { checked: boolean; onSelect: () => void; icon: Parameters<typeof Icon>[0]['name']; label: string; lang?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      lang={lang}
      onClick={onSelect}
      className={`flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left ${checked ? 'bg-ink text-surface' : 'hover:bg-surface'}`}
    >
      <Icon name={icon} className="h-5 w-5 shrink-0" />
      <span className="flex-1">{label}</span>
      {checked && <Icon name="perfect" className="h-4 w-4 shrink-0" />}
    </button>
  );
}

/**
 * D-45: the gear at the top right. Language and theme, both stored on this device.
 * A native popover: it closes on Escape and on a click outside without extra code.
 */
export function SettingsMenu() {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useTheme();
  const { enabled } = useOffline();
  const id = useId();
  const panel = `settings-${id.replace(/:/g, '')}`;
  const current = LANGUAGES.find((l) => i18n.language === l) ?? 'de-CH';

  return (
    <>
      <button
        type="button"
        popoverTarget={panel}
        aria-label={t('settings.title')}
        title={t('settings.title')}
        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-hairline hover:bg-surface-raised"
      >
        <Icon name="settings" className="h-5 w-5" />
      </button>
      <div
        id={panel}
        popover="auto"
        role="dialog"
        aria-label={t('settings.title')}
        className="fixed inset-auto top-16 right-4 m-0 w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] space-y-4 overflow-y-auto rounded-xl border border-hairline bg-surface-raised p-3 text-sm text-ink shadow-lg"
      >
        <div role="radiogroup" aria-label={t('settings.language')} className="space-y-1">
          <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">{t('settings.language')}</p>
          {LANGUAGES.map((l) => (
            <Choice key={l} checked={current === l} onSelect={() => void setLanguage(l)} icon="language" label={LANGUAGE_NAMES[l]} lang={l} />
          ))}
        </div>
        <div role="radiogroup" aria-label={t('theme.label')} className="space-y-1">
          <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">{t('theme.label')}</p>
          {THEMES.map((x) => (
            <Choice key={x} checked={theme === x} onSelect={() => setTheme(x)} icon={x} label={t(`theme.${x}`)} />
          ))}
        </div>
        {/* D-46: the page opens again in the other mode */}
        <div className="space-y-1">
          <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">{t('settings.offline')}</p>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-describedby={`${panel}-offline`}
            onClick={() => void switchOffline(!enabled)}
            className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left hover:bg-surface"
          >
            <Icon name="offline" className="h-5 w-5 shrink-0" />
            <span className="flex-1">{t('settings.offlineUse')}</span>
            <span className={enabled ? 'font-medium' : 'text-ink-muted'}>{t(enabled ? 'settings.on' : 'settings.off')}</span>
          </button>
          <p id={`${panel}-offline`} className="px-3 text-xs text-ink-muted">
            {t(enabled ? 'settings.offlineOnHint' : 'settings.offlineOffHint')}
          </p>
        </div>
      </div>
    </>
  );
}
