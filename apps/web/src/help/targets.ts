import type { ChapterId } from './chapters';

/**
 * D-44: where the app links into the manual. Sections are the `{#id}` anchors of the
 * chapter headings, the same in every language; a test checks that each one exists.
 */
export const HELP = {
  start: ['erste-schritte'],
  house: ['erste-schritte', 'haus'],
  circuits: ['erste-schritte', 'heizkreise'],
  rooms: ['erste-schritte', 'raeume'],
  process: ['abgleich'],
  weather: ['abgleich', 'witterung'],
  thermostats: ['abgleich', 'thermostate'],
  recommendation: ['abgleich', 'empfehlung'],
  feedback: ['abgleich', 'rueckmeldung'],
  log: ['abgleich', 'protokoll'],
  complete: ['abgleich', 'abschluss'],
  curve: ['heizkurve'],
  undersized: ['probleme', 'bleibt-kalt'],
  sharing: ['teilen'],
  offline: ['offline'],
  plans: ['plaene'],
  scale: ['plaene', 'massstab'],
  pipes: ['plaene', 'leitungen'],
  view3d: ['plaene', 'dreid'],
  envelope: ['huelle'],
  surfaces: ['huelle', 'flaechen'],
  incomplete: ['huelle', 'unvollstaendig'],
  consumption: ['huelle', 'verbrauch'],
  summary: ['export'],
  transfer: ['export', 'umzug'],
} as const satisfies Record<string, readonly [ChapterId] | readonly [ChapterId, string]>;

export type HelpTarget = keyof typeof HELP;

export function helpHref(target: HelpTarget): string {
  const [chapter, section] = HELP[target] as readonly [ChapterId, string?];
  return `/hilfe/${chapter}${section ? `#${section}` : ''}`;
}
