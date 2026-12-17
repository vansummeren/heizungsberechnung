import { useTranslation } from 'react-i18next';
import { THEMES, useTheme, type Theme } from '../lib/theme';

const ICONS: Record<Theme, string> = {
  // monitor, sun, moon (24px outline icons, drawn inline: no icon library)
  system: 'M4 5h16v11H4zM9 20h6M12 16v4',
  light: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  dark: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
};

/** Three-way switch: follow the system, light, dark. */
export function ThemeSwitch() {
  const { t } = useTranslation();
  const [theme, setTheme] = useTheme();
  return (
    <div role="radiogroup" aria-label={t('theme.label')} className="inline-flex rounded-md border border-hairline p-0.5">
      {THEMES.map((x) => (
        <button
          key={x}
          type="button"
          role="radio"
          aria-checked={theme === x}
          title={t(`theme.${x}`)}
          aria-label={t(`theme.${x}`)}
          onClick={() => setTheme(x)}
          className={`grid size-8 place-items-center rounded ${theme === x ? 'bg-ink text-surface' : 'text-ink-muted hover:text-ink'}`}
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICONS[x]} />
          </svg>
        </button>
      ))}
    </div>
  );
}
