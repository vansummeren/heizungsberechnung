// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// D-28: text colours meet WCAG 2.2 AA (4.5:1) on both surfaces, in light and dark.
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block ${selector}`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT = ['ink', 'ink-muted', 'cold', 'perfect', 'warm', 'gate', 'supply-low', 'supply-high'];
const palettes = {
  light: block(':root'),
  dark: block(":root[data-theme='dark']"),
  christmas: block(":root[data-theme='christmas']"),
};

describe('colour palettes', () => {
  it('keep the system dark palette identical to the chosen dark palette', () => {
    expect(block(":root:not([data-theme='light'])")).toEqual(palettes.dark);
  });

  for (const [mode, p] of Object.entries(palettes)) {
    it(`reach 4.5:1 for every text colour in ${mode} mode`, () => {
      const failing = TEXT.flatMap((t) =>
        ['surface', 'surface-raised']
          .map((s) => ({ pair: `${t} on ${s}`, ratio: Math.round(contrast(p[t]!, p[s]!) * 100) / 100 }))
          .filter((x) => x.ratio < 4.5),
      );
      expect(failing).toEqual([]);
    });
  }
});
