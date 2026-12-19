import { beforeAll, describe, expect, it } from 'vitest';
import deCH from './locales/de-CH.json';
import en from './locales/en.json';
import { CONSTRUCTIONS, MATERIALS } from '@hb/shared';
import { formatDate, formatSlope, formatTemp } from '../lib/format';
import i18n, { browserLanguage, formatLocale } from './index';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}
function values(obj: object): string[] {
  return Object.values(obj).flatMap((v) => (typeof v === 'object' && v !== null ? values(v) : [String(v)]));
}

describe('locales', () => {
  it('have the same keys in every language', () => {
    expect(keys(en).sort()).toEqual(keys(deCH).sort());
  });

  it('use Swiss spelling (no ß) in de-CH', () => {
    expect(values(deCH).filter((v) => v.includes('ß'))).toEqual([]);
  });

  it('address the user informally ("du") in de-CH', () => {
    // Capitalised Sie/Ihr/Ihnen is the formal address; lower-case "sie"/"ihr" (they/her) stays allowed.
    expect(values(deCH).filter((v) => /\b(Sie|Ihnen|Ihr|Ihre[mnrs]?)\b/.test(v))).toEqual([]);
  });
});

describe('envelope catalogue (D-42)', () => {
  it('has a label for every construction and material of the shared catalogue', () => {
    for (const loc of [deCH, en]) {
      expect(Object.keys(loc.envelope.constructionName).sort()).toEqual(CONSTRUCTIONS.map((c) => c.key).sort());
      expect(Object.keys(loc.envelope.material).sort()).toEqual(Object.keys(MATERIALS).sort());
    }
  });
});

describe('number formatting', () => {
  beforeAll(() => i18n.changeLanguage('de-CH'));
  it('formats temperatures with tabular-friendly minus and unit', () => {
    expect(formatTemp(20.5)).toBe('20.5 °C');
    expect(formatTemp(-10)).toBe('−10.0 °C');
    expect(formatTemp(null)).toBe('–');
  });

  it('formats slopes with two decimals', () => {
    expect(formatSlope(1.4)).toBe('1.40');
  });
});

describe('language choice (D-45)', () => {
  it('follows the browser the first time: English if preferred, German otherwise', () => {
    expect(browserLanguage(['en-US', 'de'])).toBe('en');
    expect(browserLanguage(['de-DE', 'en'])).toBe('de-CH');
    expect(browserLanguage(['fr-CH', 'en-GB'])).toBe('en');
    expect(browserLanguage(['fr-CH'])).toBe('de-CH');
    expect(browserLanguage([])).toBe('de-CH');
  });

  it('formats numbers and dates the Swiss way in both languages', async () => {
    await i18n.changeLanguage('en');
    expect(formatLocale()).toBe('en-CH');
    expect(formatTemp(-1234.5)).toBe("−1’234.5 °C".replace('’', "'"));
    expect(formatDate('2026-12-19T12:00:00Z')).toBe('19.12.2026');
    await i18n.changeLanguage('de-CH');
    expect(formatDate('2026-12-19T12:00:00Z')).toBe('19.12.26');
  });
});

describe('English sentences', () => {
  it('name the value to change in a sentence, the controller\'s own word in quotes', () => {
    const en = i18n.getFixedT('en');
    expect(en('process.rec.lower_shift', { shift: en('terms.shiftObject') })).toBe('All rooms are warm enough. Lower the parallel shift by one step.');
    const de = i18n.getFixedT('de-CH');
    expect(de('process.rec.lower_shift', { shift: de('terms.shiftObject') })).toBe('Alle Räume sind warm genug. Senk die Parallelverschiebung um einen Schritt ab.');
    expect(de('process.rec.lower_shift', { shift: de('terms.quoted', { name: 'Niveau' }) })).toBe('Alle Räume sind warm genug. Senk «Niveau» um einen Schritt ab.');
    expect(en('process.lastFeedback', { feedback: 'Too cold', time: 'today' })).toBe('last too cold, today');
  });
});
