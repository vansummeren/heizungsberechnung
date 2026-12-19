import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import deCH from './locales/de-CH.json';
import en from './locales/en.json';

// D-15, D-45: German (Swiss spelling) and English. Every UI string goes through t().
// The language is chosen per device in the settings menu; the first time it follows
// the browser (English if the browser prefers it, German otherwise).
export const DEFAULT_LOCALE = 'de-CH';
export const LANGUAGES = ['de-CH', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const resources = {
  'de-CH': { translation: deCH },
  en: { translation: en },
} as const;

const KEY = 'hb.lang';

export function storedLanguage(): Language | null {
  try {
    const l = localStorage.getItem(KEY);
    return LANGUAGES.includes(l as Language) ? (l as Language) : null;
  } catch {
    return null;
  }
}

/** First visit: the browser's first preferred language that the app speaks. */
export function browserLanguage(preferred: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): Language {
  for (const p of preferred) {
    const l = p.toLowerCase();
    if (l.startsWith('de')) return 'de-CH';
    if (l.startsWith('en')) return 'en';
  }
  return DEFAULT_LOCALE;
}

/** Locale for numbers and dates: Swiss conventions in both languages (1'234.5, 19.12.2026). */
export const formatLocale = (lang: string = i18n.language): string => (lang?.startsWith('en') ? 'en-CH' : 'de-CH');

function reflect(lang: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title = i18n.t('app.name');
}

/** Switches the language now and remembers it on this device. */
export async function setLanguage(lang: Language): Promise<void> {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // private mode: the choice lasts for this page only
  }
  await i18n.changeLanguage(lang);
}

i18n.on('languageChanged', reflect);

void i18n.use(initReactI18next).init({
  resources,
  lng: storedLanguage() ?? browserLanguage(),
  fallbackLng: DEFAULT_LOCALE,
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
});

// `{{name, lowercase}}`: English writes names of values in lower case mid-sentence
// ("Lower the parallel shift"), German keeps nouns capitalised.
i18n.services.formatter?.add('lowercase', (value: unknown, lng?: string) => String(value).toLocaleLowerCase(lng));

export default i18n;
