import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { shotLanguage } from './chapters';

/**
 * D-44: the small part of Markdown the manual uses, turned into React elements (no
 * HTML strings, so nothing in a chapter can inject markup). Blocks: `#`, `##`, `###`
 * headings with an optional `{#anchor}`, paragraphs, `-` and `1.` lists, `>` notes and
 * images `![caption](shot:name)` for screenshots in `public/help/<lang>/`. Inline: `**bold**`,
 * `*italic*` and links; links starting with `/` or `#` stay inside the app.
 */

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'note'; text: string }
  | { kind: 'shot'; name: string; caption: string };

/** Anchor from a heading text, when none is given: lower case, umlauts spelt out. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function parse(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      i++;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*?)(?:\s+\{#([a-z0-9-]+)\})?\s*$/.exec(line);
    if (heading) {
      const text = heading[2]!;
      blocks.push({ kind: 'heading', level: heading[1]!.length as 1 | 2 | 3, text, id: heading[3] ?? slug(text) });
      i++;
      continue;
    }
    const shot = /^!\[(.*)\]\(shot:([a-z0-9-]+)\)\s*$/.exec(line);
    if (shot) {
      blocks.push({ kind: 'shot', caption: shot[1]!, name: shot[2]! });
      i++;
      continue;
    }
    if (line.startsWith('>')) {
      const text: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) text.push(lines[i++]!.replace(/^>\s?/, ''));
      blocks.push({ kind: 'note', text: text.join(' ') });
      continue;
    }
    const item = /^(-|\d+\.)\s+/;
    if (item.test(line)) {
      const ordered = /^\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && (item.test(lines[i]!) || (/^\s{2,}\S/.test(lines[i]!) && items.length > 0))) {
        const l = lines[i++]!;
        if (item.test(l)) items.push(l.replace(item, ''));
        else items[items.length - 1] += ` ${l.trim()}`;
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }
    const text: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== '' && !/^(#|>|-\s|\d+\.\s|!\[)/.test(lines[i]!)) text.push(lines[i++]!.trim());
    blocks.push({ kind: 'paragraph', text: text.join(' ') });
  }
  return blocks;
}

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Bold, italic and links within one line of text. */
export function inline(text: string, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    if (m[1] != null) out.push(<strong key={k}>{inline(m[1], k)}</strong>);
    else if (m[2] != null) out.push(<em key={k}>{inline(m[2], k)}</em>);
    else {
      const href = m[4]!;
      const label = inline(m[3]!, k);
      out.push(
        /^[/#]/.test(href) ? (
          <Link key={k} to={href} className="font-medium underline">
            {label}
          </Link>
        ) : (
          <a key={k} href={href} rel="noreferrer" className="font-medium underline">
            {label}
          </a>
        ),
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A screenshot in the current theme and language: both themes are in the page, CSS shows one (index.css). */
export function Shot({ name, caption }: { name: string; caption: string }) {
  const { i18n } = useTranslation();
  const dir = `/help/${shotLanguage(i18n.language)}`;
  return (
    <figure className="my-4">
      <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <img src={`${dir}/${name}-light.webp`} alt={caption} loading="lazy" className="shot-light block h-auto w-full" />
        <img src={`${dir}/${name}-dark.webp`} alt={caption} loading="lazy" className="shot-dark block h-auto w-full" />
      </div>
      <figcaption className="mt-1.5 text-xs text-ink-muted">{caption}</figcaption>
    </figure>
  );
}

const H = { 2: 'mt-8 text-xl', 3: 'mt-6 text-base' } as const;

export function Markdown({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map((b, i) => {
        const k = `b${i}`;
        switch (b.kind) {
          case 'heading': {
            if (b.level === 1) return null; // the page title
            const Tag = b.level === 2 ? 'h2' : 'h3';
            return (
              <Tag key={k} id={b.id} className={`${H[b.level]} scroll-mt-24 font-semibold tracking-tight`}>
                {inline(b.text, k)}
              </Tag>
            );
          }
          case 'paragraph':
            return <p key={k}>{inline(b.text, k)}</p>;
          case 'list': {
            const Tag = b.ordered ? 'ol' : 'ul';
            return (
              <Tag key={k} className={`space-y-1.5 pl-5 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
                {b.items.map((item, j) => (
                  <li key={j}>{inline(item, `${k}-${j}`)}</li>
                ))}
              </Tag>
            );
          }
          case 'note':
            return (
              <aside key={k} className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm">
                {inline(b.text, k)}
              </aside>
            );
          case 'shot':
            return <Shot key={k} name={b.name} caption={b.caption} />;
        }
      })}
    </div>
  );
}

/** Title (the `#` heading), lead (first paragraph) and sections (`##`) of a chapter. */
export function outline(blocks: Block[]) {
  const title = blocks.find((b) => b.kind === 'heading' && b.level === 1);
  const lead = blocks.find((b) => b.kind === 'paragraph');
  return {
    title: title?.kind === 'heading' ? title.text : '',
    lead: lead?.kind === 'paragraph' ? lead.text : '',
    sections: blocks.filter((b): b is Extract<Block, { kind: 'heading' }> => b.kind === 'heading' && b.level === 2),
  };
}
