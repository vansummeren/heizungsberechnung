import { useTranslation } from 'react-i18next';
import { loginUrl } from '../lib/api';
import { formatDayTime } from '../lib/format';
import { useOffline } from '../lib/offline';
import { Icon } from './graphics';

/** D-35: says when the screen shows saved data and how many entries wait to be sent. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const { online, dataFrom, queue, syncing, loginNeeded } = useOffline();
  const waiting = queue.filter((q) => !q.error).length;
  if (online && waiting === 0 && !loginNeeded) return null;

  const lines: string[] = [];
  if (!online) lines.push(dataFrom ? t('offline.showingFrom', { time: formatDayTime(dataFrom) }) : t('offline.offline'));
  if (waiting > 0 && !loginNeeded) lines.push(online && syncing ? t('offline.sending', { count: waiting }) : t('offline.waiting', { count: waiting }));

  return (
    <div role="status" className="border-b border-gate/30 bg-gate/10 text-sm text-ink">
      <div className="mx-auto flex max-w-5xl items-start gap-2 px-4 py-2">
        {!online && <Icon name="offline" className="mt-0.5 h-4 w-4" />}
        <span>
        {lines.join(' ')}
        {loginNeeded && (
          <>
            {t('offline.loginNeeded', { count: waiting })}{' '}
            <a href={loginUrl()} className="font-medium underline">
              {t('auth.login')}
            </a>
          </>
        )}
        </span>
      </div>
    </div>
  );
}
