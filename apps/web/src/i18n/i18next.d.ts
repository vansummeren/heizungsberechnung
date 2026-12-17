import 'i18next';
import type deCH from './locales/de-CH.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof deCH };
  }
}
