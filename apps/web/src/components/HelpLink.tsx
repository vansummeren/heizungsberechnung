import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { helpHref, type HelpTarget } from '../help/targets';
import { Icon } from './graphics';

/** D-44: a "?" that opens the chapter of the manual explaining this part of the app. */
export function HelpLink({ to, className = '' }: { to: HelpTarget; className?: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to={helpHref(to)}
      aria-label={t('help.open')}
      title={t('help.open')}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink print:hidden ${className}`}
    >
      <Icon name="help" className="h-5 w-5" />
    </Link>
  );
}

/** Inline text link to a section of the manual, e.g. after a hint. */
export function HelpTextLink({ to, children }: { to: HelpTarget; children?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Link to={helpHref(to)} className="font-medium underline print:hidden">
      {children ?? t('help.more')}
    </Link>
  );
}
