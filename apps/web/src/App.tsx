import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Me } from '@hb/shared';
import { api, startSync } from './lib/api';
import { Layout } from './components/Layout';
import { LoginScreen } from './components/LoginScreen';
import { Home } from './pages/Home';
import { House } from './pages/House';
import { Invite } from './pages/Invite';
import { Summary } from './pages/Summary';
import { Process } from './pages/Process';

type SessionState = { kind: 'loading' } | { kind: 'anonymous' } | { kind: 'user'; me: Me } | { kind: 'error' };

export function App() {
  const { t } = useTranslation();
  const [session, setSession] = useState<SessionState>({ kind: 'loading' });

  useEffect(() => {
    api
      .me()
      .then((me) => setSession(me ? { kind: 'user', me } : { kind: 'anonymous' }))
      .catch(() => setSession({ kind: 'error' }));
  }, []);

  // D-35: entries made offline are sent once the server is reachable with a session.
  const loggedIn = session.kind === 'user';
  useEffect(() => (loggedIn ? startSync() : undefined), [loggedIn]);

  if (session.kind === 'loading') return null;
  if (session.kind === 'anonymous') return <LoginScreen />;
  if (session.kind === 'error') {
    return <p className="p-6 text-ink-muted">{t('error.offline')}</p>;
  }

  return (
    <Layout me={session.me}>
      <Routes>
        <Route path="/haus/:id" element={<House />} />
        <Route path="/haus/:id/zusammenfassung" element={<Summary />} />
        <Route path="/abgleich/:pid" element={<Process />} />
        <Route path="/einladung/:token" element={<Invite />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </Layout>
  );
}
