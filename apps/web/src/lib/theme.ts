import { useSyncExternalStore } from 'react';

// D-45: follow the system, light, dark, or the Christmas theme (dark-based, with snow).
export const THEMES = ['system', 'light', 'dark', 'christmas'] as const;
export type Theme = (typeof THEMES)[number];

const KEY = 'hb.theme';
const EVENT = 'hb-theme';

export function storedTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return THEMES.includes(t as Theme) ? (t as Theme) : 'system';
  } catch {
    return (document.documentElement.dataset.theme as Theme | undefined) ?? 'system';
  }
}

/** Applies a theme: data-theme on <html> (none = follow the system), stored per device. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // private mode: the choice lasts for this page only
  }
  // Browser chrome colour follows the page surface.
  const surface = getComputedStyle(root).getPropertyValue('--surface').trim();
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    if (theme === 'system') m.content = m.media.includes('dark') ? '#0c0a09' : '#fafaf9';
    else m.content = surface;
  });
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

/** The current theme, shared by every component that shows or changes it. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, storedTheme, () => 'system' as Theme);
  return [theme, applyTheme];
}
