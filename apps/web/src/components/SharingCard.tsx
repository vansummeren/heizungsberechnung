import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { CreatedInvite, HouseDetail, HouseRole, Member } from '@hb/shared';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useResource } from '../lib/useResource';
import { Badge, Button, Card, Field, Input, Notice, Select } from './ui';
import { HelpTextLink } from './HelpLink';

const ROLES: HouseRole[] = ['owner', 'editor', 'viewer'];
const SHARE_ROLES = ['editor', 'viewer'] as const;

const personOf = (m: Member) => m.displayName ?? m.email ?? '–';

/**
 * D-33: who has access to a house. Everyone sees the list and can give up their own
 * access; owners manage roles and invite links in edit mode. People are only ever
 * added through a link the owner passes on, never by looking up an email address.
 */
export function SharingCard({ house, canEdit }: { house: HouseDetail; canEdit: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sharing = useResource(() => api.sharing(house.id), [house.id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
      sharing.reload();
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const setRole = (m: Member, role: HouseRole) =>
    run(() =>
      m.processId
        ? api.setShareRole(m.processId, m.userId, role as (typeof SHARE_ROLES)[number])
        : api.setMemberRole(house.id, m.userId, role),
    );

  const remove = (m: Member) => {
    const question = m.isMe ? t('sharing.leaveConfirm', { name: m.processName ?? house.name }) : t('sharing.removeConfirm', { person: personOf(m) });
    if (!window.confirm(question)) return;
    const call = () => (m.processId ? api.removeShare(m.processId, m.userId) : api.removeMember(house.id, m.userId));
    // Without a house membership there may be nothing left to see here.
    void run(call, m.isMe ? () => navigate('/') : undefined);
  };

  const data = sharing.data;

  return (
    <Card title={t('sharing.title')}>
      {!data ? (
        <p className="text-sm text-ink-muted">{t('common.loading')}</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {data.members.map((m) => (
            <li key={`${m.userId}:${m.processId ?? ''}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="truncate font-medium">
                  {personOf(m)}
                  {m.isMe && <span className="ml-2 text-sm font-normal text-ink-muted">({t('sharing.you')})</span>}
                </div>
                {(m.email && m.displayName) || m.processName ? (
                  <div className="truncate text-xs text-ink-muted">
                    {[m.displayName ? m.email : null, m.processName ? t('sharing.onlyProcess', { name: m.processName }) : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {canEdit ? (
                  <Select
                    aria-label={t('sharing.roleOf', { person: personOf(m) })}
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => void setRole(m, e.target.value as HouseRole)}
                    className="min-h-8 w-auto py-1"
                  >
                    {(m.processId ? SHARE_ROLES : ROLES).map((r) => (
                      <option key={r} value={r}>
                        {t(`enums.role.${r}`)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Badge>{t(`enums.role.${m.role}`)}</Badge>
                )}
                {m.isMe ? (
                  <Button variant="ghost" className="min-h-8 px-2" disabled={busy} onClick={() => remove(m)}>
                    {t('sharing.leave')}
                  </Button>
                ) : (
                  canEdit && (
                    <Button variant="danger" className="min-h-8 px-2" disabled={busy} onClick={() => remove(m)}>
                      {t('sharing.remove')}
                    </Button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit && data && data.invites.length > 0 && (
        <div className="mt-4 border-t border-hairline pt-4">
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-muted">{t('sharing.openInvites')}</h3>
          <ul className="divide-y divide-hairline">
            {data.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="num">
                  {t('sharing.inviteLine', {
                    role: t(`enums.role.${i.role}`),
                    scope: i.processName ? t('sharing.scopeProcess', { name: i.processName }) : t('sharing.scopeHouse'),
                    uses: i.uses,
                    max: i.maxUses,
                    date: formatDate(i.expiresAt),
                  })}
                </span>
                <Button variant="danger" className="min-h-8 px-2" disabled={busy} onClick={() => void run(() => api.deleteInvite(i.id))}>
                  {t('sharing.revoke')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && (
        <div className="mt-4 border-t border-hairline pt-4">
          {created ? (
            <InviteLink created={created} onDone={() => setCreated(null)} />
          ) : (
            <InviteForm house={house} busy={busy} onCreate={(b) => void run(async () => setCreated(await api.createInvite(house.id, b)))} />
          )}
        </div>
      )}
      {error && <div className="mt-2"><Notice tone="warm">{error}</Notice></div>}
    </Card>
  );
}

function InviteForm({
  house,
  busy,
  onCreate,
}: {
  house: HouseDetail;
  busy: boolean;
  onCreate: (b: { role: 'editor' | 'viewer'; processId: string | null; maxUses: number; expiresInDays: number }) => void;
}) {
  const { t } = useTranslation();
  const [scope, setScope] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [maxUses, setMaxUses] = useState('1');
  const [days, setDays] = useState('7');
  const processes = house.processes.filter((p) => p.status !== 'archived');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCreate({ role, processId: scope || null, maxUses: Number(maxUses) || 1, expiresInDays: Number(days) || 7 });
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <h3 className="text-sm font-medium sm:col-span-4">{t('sharing.inviteTitle')}</h3>
      <Field label={t('sharing.scope')}>
        {(id) => (
          <Select id={id} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">{t('sharing.scopeHouse')}</option>
            {processes.map((p) => (
              <option key={p.id} value={p.id}>
                {t('sharing.scopeProcess', { name: p.name })}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('sharing.role')}>
        {(id) => (
          <Select id={id} value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')}>
            {SHARE_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`enums.role.${r}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('sharing.maxUses')}>
        {(id) => <Input id={id} type="number" min="1" max="20" step="1" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />}
      </Field>
      <Field label={t('sharing.validDays')}>
        {(id) => <Input id={id} type="number" min="1" max="30" step="1" value={days} onChange={(e) => setDays(e.target.value)} />}
      </Field>
      <p className="text-sm text-ink-muted sm:col-span-3">
        {t('sharing.roleHelp')} <HelpTextLink to="sharing" />
      </p>
      <Button type="submit" variant="primary" disabled={busy}>
        {t('sharing.create')}
      </Button>
    </form>
  );
}

function InviteLink({ created, onDone }: { created: CreatedInvite; onDone: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
    } catch {
      // Clipboard denied (e.g. plain http): the field stays selectable by hand.
    }
  };

  return (
    <div className="space-y-2">
      <Notice tone="perfect">{t('sharing.linkReady')}</Notice>
      <Field label={t('sharing.link')}>
        {(id) => <Input id={id} readOnly value={created.url} onFocus={(e) => e.target.select()} />}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => void copy()}>
          {copied ? t('sharing.copied') : t('sharing.copy')}
        </Button>
        {canShare && (
          <Button onClick={() => void navigator.share({ title: t('invite.title'), url: created.url }).catch(() => undefined)}>
            {t('sharing.share')}
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          {t('sharing.done')}
        </Button>
      </div>
    </div>
  );
}
