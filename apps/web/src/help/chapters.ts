/**
 * D-44: the manual, one Markdown file per chapter and language (`help/<lang>/<id>.md`).
 * The ids are the URL slugs under /hilfe. Everything is bundled into the help chunk,
 * which belongs to the offline copy (D-35), so the manual opens in the cellar.
 */
export const CHAPTERS = [
  'erste-schritte',
  'abgleich',
  'heizkurve',
  'teilen',
  'offline',
  'plaene',
  'huelle',
  'export',
  'probleme',
  'begriffe',
] as const;
export type ChapterId = (typeof CHAPTERS)[number];

export const HELP_LANGUAGES = ['de-CH', 'en'] as const;
type HelpLanguage = (typeof HELP_LANGUAGES)[number];

const files = import.meta.glob<string>('./*/*.md', { query: '?raw', import: 'default', eager: true });

export const isChapter = (id: string | undefined): id is ChapterId => CHAPTERS.includes(id as ChapterId);

function language(lang: string): HelpLanguage {
  return lang.startsWith('en') ? 'en' : 'de-CH';
}

/** Markdown of a chapter in the app language, German when a translation is missing. */
export function chapterSource(id: ChapterId, lang: string): string {
  return files[`./${language(lang)}/${id}.md`] ?? files[`./de-CH/${id}.md`] ?? '';
}

/** Folder of the screenshots for a language: the same rule as the chapters. */
export const shotLanguage = (lang: string) => language(lang);

/** Every chapter file, for the tests: path → Markdown. */
export const allSources = (): Record<string, string> => files;
