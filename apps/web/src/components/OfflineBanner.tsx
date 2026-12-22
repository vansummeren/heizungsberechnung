import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loginUrl, reconnect } from '../lib/api';
import { failureText } from '../lib/errors';
import { formatDayTime } from '../lib/format';
import { useOffline } from '../lib/offline';
import { Icon } from './graphics';

/** D-35: says when the screen shows saved data and how many entries wait to be sent. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const { enabled, failure, online, dataFrom, queue, syncing, loginNeeded } = useOffline();
  const waiting = queue.filter((q) => !q.error).length;
  if (online && waiting === 0 && !loginNeeded) return null;

  const lines: string[] = [];
  if (!online) lines.push(dataFrom ? t('offline.showingFrom', { time: formatDayTime(dataFrom) }) : enabled ? t('offline.offline') : t('error.offline'));
  if (waiting > 0 && !loginNeeded) lines.push(online && syncing ? t('offline.sending', { count: waiting }) : t('offline.waiting', { count: waiting }));

  return (
    <div role="status" className="border-b border-gate/30 bg-gate/10 text-sm text-ink">
      <div className="mx-auto flex max-w-5xl items-start gap-2 px-4 py-2">
        {!online && <Icon name="offline" className="mt-0.5 h-4 w-4" />}
        <span className="min-w-0 flex-1">
        {lines.join(' ')}
        {loginNeeded && (
          <>
            {t('offline.loginNeeded', { count: waiting })}{' '}
            <a href={loginUrl()} className="font-medium underline">
              {t('auth.login')}
            </a>
          </>
        )}
        {!online && failure && <span className="block text-xs break-words text-ink-muted">{failureText(t, failure)}</span>}
        </span>
        {!online && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void reconnect().finally(() => setBusy(false));
            }}
            className="min-h-9 shrink-0 rounded-md border border-hairline px-3 hover:bg-surface-raised disabled:opacity-40"
          >
            {t('offline.retry')}
          </button>
        )}
      </div>
    </div>
  );
}
