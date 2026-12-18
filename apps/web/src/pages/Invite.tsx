import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Button, Card, Notice } from '../components/ui';

/** D-33: an invite link opens here (after login); the person sees what they are joining before accepting. */
export function Invite() {
  const { token = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const preview = useResource(() => api.invite(token), [token]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (preview.loading && !preview.data) return <p className="text-ink-muted">{t('common.loading')}</p>;
  const p = preview.data;
  if (!p) return <p className="text-ink-muted">{t('error.notFound')}</p>;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.acceptInvite(token);
      navigate(r.processId ? `/abgleich/${r.processId}` : `/haus/${r.houseId}`, { replace: true });
    } catch (e) {
      setError(errorText(t, e));
      setBusy(false);
    }
  };

  return (
    <Card title={t('invite.title')}>
      <div className="space-y-3">
        <p className="text-lg font-medium">
          {p.processName ? t('invite.toProcess', { process: p.processName, house: p.houseName }) : t('invite.toHouse', { house: p.houseName })}
        </p>
        <p className="text-sm text-ink-muted">
          {[p.invitedByName ? t('invite.by', { name: p.invitedByName }) : null, t('invite.role', { role: t(`enums.role.${p.role}`) })]
            .filter(Boolean)
            .join(' · ')}
          {p.status === 'valid' && <> · {t('invite.validUntil', { date: formatDate(p.expiresAt) })}</>}
        </p>
        {p.alreadyMember ? (
          <Notice>{t('invite.already')}</Notice>
        ) : p.status !== 'valid' ? (
          <Notice tone="warm">{t(`process.error.invite_${p.status}`)}</Notice>
        ) : (
          <Button variant="primary" disabled={busy} onClick={() => void accept()}>
            {t('invite.accept')}
          </Button>
        )}
        {p.alreadyMember && (
          <Button variant="primary" disabled={busy} onClick={() => void accept()}>
            {t('invite.open')}
          </Button>
        )}
        {error && <Notice tone="warm">{error}</Notice>}
        <div>
          <Link to="/" className="text-sm text-ink-muted hover:text-ink">
            ← {t('common.back')}
          </Link>
        </div>
      </div>
    </Card>
  );
}
