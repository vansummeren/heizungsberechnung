import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import deCH from './locales/de-CH.json';
import en from './locales/en.json';

// D-15: German (Swiss spelling) only for now. Every UI string goes through t() so a
// language switch can be added later by setting lng (e.g. from the user profile).
export const DEFAULT_LOCALE = 'de-CH';
export const resources = {
  'de-CH': { translation: deCH },
  en: { translation: en },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
});

export default i18n;
