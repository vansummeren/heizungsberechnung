import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAPTERS, HELP_LANGUAGES, allSources, chapterSource } from './chapters';
import { HELP, helpHref } from './targets';
import { parse, slug } from './markdown';

const PUBLIC = resolve(__dirname, '../../public/help');
const source = (lang: string, id: string) => allSources()[`./${lang}/${id}.md`];

function anchors(md: string): string[] {
  return parse(md).flatMap((b) => (b.kind === 'heading' && b.level > 1 ? [b.id] : []));
}

describe('manual (D-44)', () => {
  it('has every chapter in every language, each with a title', () => {
    for (const lang of HELP_LANGUAGES)
      for (const id of CHAPTERS) {
        const md = source(lang, id);
        expect(md, `${lang}/${id}`).toBeDefined();
        expect(parse(md!)[0], `${lang}/${id}`).toMatchObject({ kind: 'heading', level: 1 });
      }
    expect(Object.keys(allSources())).toHaveLength(CHAPTERS.length * HELP_LANGUAGES.length);
  });

  it('uses the same section anchors in both languages, without duplicates', () => {
    for (const id of CHAPTERS) {
      const de = anchors(source('de-CH', id)!);
      expect(new Set(de).size, id).toBe(de.length);
      expect(anchors(source('en', id)!), id).toEqual(de);
    }
  });

  it('picks the language and falls back to German', () => {
    expect(chapterSource('abgleich', 'en')).toBe(source('en', 'abgleich'));
    expect(chapterSource('abgleich', 'fr')).toBe(source('de-CH', 'abgleich'));
  });

  it('points every help target and every link to an existing chapter and section', () => {
    const hrefs = [
      ...Object.keys(HELP).map((t) => helpHref(t as keyof typeof HELP)),
      ...Object.values(allSources()).flatMap((md) => [...md.matchAll(/\]\((\/hilfe[^)\s]*)\)/g)].map((m) => m[1]!)),
    ];
    expect(hrefs.length).toBeGreaterThan(Object.keys(HELP).length);
    for (const href of hrefs) {
      const [, chapter, section] = /^\/hilfe(?:\/([a-z-]+))?(?:#([a-z0-9-]+))?$/.exec(href) ?? [];
      expect(href.startsWith('/hilfe'), href).toBe(true);
      if (!chapter) continue;
      const md = source('de-CH', chapter);
      expect(md, href).toBeDefined();
      if (section) expect(anchors(md!), href).toContain(section);
    }
  });

  it('has a light and a dark screenshot for every picture, in every language', () => {
    const names = new Set(
      Object.values(allSources()).flatMap((md) => parse(md).flatMap((b) => (b.kind === 'shot' ? [b.name] : []))),
    );
    expect(names.size).toBeGreaterThan(10);
    for (const name of names)
      for (const lang of HELP_LANGUAGES)
        for (const theme of ['light', 'dark']) expect(existsSync(`${PUBLIC}/${lang}/${name}-${theme}.webp`), `${lang}/${name}-${theme}`).toBe(true);
  });

  it('uses Swiss spelling and "du" in German', () => {
    for (const id of CHAPTERS) {
      const md = source('de-CH', id)!;
      expect(md.includes('ß'), id).toBe(false);
      // Capitalised Sie/Ihr mid-sentence is the formal address; at a sentence start it is "it"/"they".
      expect(md.match(/(?<![.:!?]\s|^)\b(Sie|Ihnen|Ihr|Ihre[mnrs]?)\b/gm), id).toBeNull();
    }
  });
});

describe('manual markdown', () => {
  it('parses headings, lists with continuation lines, notes and pictures', () => {
    const blocks = parse(
      '# Titel\n\nEin Absatz\nüber zwei Zeilen.\n\n## Zweiter Teil {#zwei}\n\n- eins\n  weiter\n- zwei\n\n1. erst\n2. dann\n\n> Hinweis\n> mehr\n\n![Bild](shot:plan-editor)\n### Grösse ändern',
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Titel', id: 'titel' },
      { kind: 'paragraph', text: 'Ein Absatz über zwei Zeilen.' },
      { kind: 'heading', level: 2, text: 'Zweiter Teil', id: 'zwei' },
      { kind: 'list', ordered: false, items: ['eins weiter', 'zwei'] },
      { kind: 'list', ordered: true, items: ['erst', 'dann'] },
      { kind: 'note', text: 'Hinweis mehr' },
      { kind: 'shot', name: 'plan-editor', caption: 'Bild' },
      { kind: 'heading', level: 3, text: 'Grösse ändern', id: 'groesse-aendern' },
    ]);
  });

  it('makes anchors from headings', () => {
    expect(slug('Wärme & Kühle – über alles')).toBe('waerme-kuehle-ueber-alles');
  });
});
