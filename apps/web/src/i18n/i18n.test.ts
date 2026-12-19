import { describe, expect, it } from 'vitest';
import deCH from './locales/de-CH.json';
import en from './locales/en.json';
import { CONSTRUCTIONS, MATERIALS } from '@hb/shared';
import { formatSlope, formatTemp } from '../lib/format';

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
  it('formats temperatures with tabular-friendly minus and unit', () => {
    expect(formatTemp(20.5)).toBe('20.5 °C');
    expect(formatTemp(-10)).toBe('−10.0 °C');
    expect(formatTemp(null)).toBe('–');
  });

  it('formats slopes with two decimals', () => {
    expect(formatSlope(1.4)).toBe('1.40');
  });
});
