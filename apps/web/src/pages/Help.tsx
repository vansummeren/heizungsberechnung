import { useEffect, useMemo } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CHAPTERS, chapterSource, isChapter, type ChapterId } from '../help/chapters';
import { Markdown, outline, parse } from '../help/markdown';
import { PageTitle } from '../components/graphics';

/** Plain text of a line of Markdown, for the chapter list (no nested links). */
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*|\*(.+?)\*/g, '$1$2').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

function useChapter(id: ChapterId) {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const blocks = parse(chapterSource(id, i18n.language));
    return { blocks, ...outline(blocks) };
  }, [id, i18n.language]);
}

/** D-44: the manual. /hilfe lists the chapters, /hilfe/:chapter shows one. */
export default function Help() {
  const { chapter } = useParams();
  return isChapter(chapter) ? <Chapter key={chapter} id={chapter} /> : <Contents />;
}

function ChapterLink({ id }: { id: ChapterId }) {
  const c = useChapter(id);
  return (
    <li>
      <Link to={`/hilfe/${id}`} className="block rounded-xl border border-hairline bg-surface-raised p-4 hover:border-ink/30">
        <span className="font-semibold tracking-tight">{c.title}</span>
        <span className="mt-1 block text-sm text-ink-muted">{plain(c.lead)}</span>
      </Link>
    </li>
  );
}

function Contents() {
  const { t } = useTranslation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className="space-y-5">
      <div>
        <Link to="/" className="text-sm text-ink-muted hover:text-ink">
          ← {t('help.home')}
        </Link>
        <div className="mt-1">
          <PageTitle art="help">{t('help.title')}</PageTitle>
        </div>
        <p className="mt-1 text-ink-muted">{t('help.intro')}</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {CHAPTERS.map((id) => (
          <ChapterLink key={id} id={id} />
        ))}
      </ol>
    </div>
  );
}

function Chapter({ id }: { id: ChapterId }) {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const c = useChapter(id);
  const index = CHAPTERS.indexOf(id);
  const prev = CHAPTERS[index - 1];
  const next = CHAPTERS[index + 1];

  // A link to a section opens the chapter there (the sticky header is kept clear by scroll-mt).
  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash]);

  return (
    <article className="mx-auto max-w-2xl space-y-5">
      <div>
        <Link to="/hilfe" className="text-sm text-ink-muted hover:text-ink">
          ← {t('help.title')}
        </Link>
        <div className="mt-1">
          <PageTitle art="help">{c.title}</PageTitle>
        </div>
      </div>
      {c.sections.length > 1 && (
        <nav aria-label={t('help.inChapter')} className="rounded-xl border border-hairline bg-surface-raised p-4 text-sm">
          <p className="mb-2 font-medium">{t('help.inChapter')}</p>
          <ul className="space-y-1.5">
            {c.sections.map((s) => (
              <li key={s.id}>
                <Link to={`#${s.id}`} className="underline decoration-hairline underline-offset-4 hover:decoration-ink">
                  {plain(s.text)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <Markdown blocks={c.blocks} />
      <nav aria-label={t('help.more')} className="flex flex-wrap justify-between gap-3 border-t border-hairline pt-4 text-sm print:hidden">
        {prev ? <NeighbourLink id={prev} dir="prev" /> : <span />}
        {next && <NeighbourLink id={next} dir="next" />}
      </nav>
    </article>
  );
}

function NeighbourLink({ id, dir }: { id: ChapterId; dir: 'prev' | 'next' }) {
  const { t } = useTranslation();
  const c = useChapter(id);
  return (
    <Link to={`/hilfe/${id}`} className={`flex min-h-11 flex-col justify-center ${dir === 'next' ? 'ml-auto text-right' : ''}`}>
      <span className="text-xs text-ink-muted">{t(dir === 'prev' ? 'help.prev' : 'help.next')}</span>
      <span className="font-medium underline">{c.title}</span>
    </Link>
  );
}
