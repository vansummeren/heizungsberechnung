import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Routes } from "react-router";
import { useTranslation } from "react-i18next";
import type { Me } from "@hb/shared";
import { api, ApiError, startSync } from "./lib/api";
import { Layout } from "./components/Layout";
import { ConnectionError } from "./components/ConnectionError";
import { LoginScreen } from "./components/LoginScreen";
import { Home } from "./pages/Home";
import { House } from "./pages/House";
import { Invite } from "./pages/Invite";
import { Summary } from "./pages/Summary";
import { Process } from "./pages/Process";

// Optional modules (FR-01b, FR-01d): own chunks, loaded when opened.
const Plans = lazy(() =>
  import("./pages/Plans").then((m) => ({ default: m.Plans })),
);
const View3D = lazy(() => import("./pages/View3D"));
// D-44: the manual; its own chunk, kept in the offline copy (sw-plugin.ts)
const Help = lazy(() => import("./pages/Help"));
// D-47
const Transfer = lazy(() =>
  import("./pages/Transfer").then((m) => ({ default: m.Transfer })),
);
// FR-01c (D-42)
const Envelope = lazy(() =>
  import("./pages/Envelope").then((m) => ({ default: m.Envelope })),
);

type SessionState =
  | { kind: "loading" }
  | { kind: "anonymous" }
  | { kind: "user"; me: Me }
  | { kind: "error"; status: number | null };

export function App() {
  const { t } = useTranslation();
  const [session, setSession] = useState<SessionState>({ kind: "loading" });

  useEffect(() => {
    api
      .me()
      .then((me) =>
        setSession(me ? { kind: "user", me } : { kind: "anonymous" }),
      )
      .catch((e: unknown) =>
        setSession({
          kind: "error",
          status: e instanceof ApiError ? e.status : null,
        }),
      );
  }, []);

  // D-35: entries made offline are sent once the server is reachable with a session.
  const loggedIn = session.kind === "user";
  useEffect(() => (loggedIn ? startSync() : undefined), [loggedIn]);

  if (session.kind === "loading") return null;
  if (session.kind === "anonymous") return <LoginScreen />;
  if (session.kind === "error") {
    return <ConnectionError status={session.status} />;
  }

  const loading = <p className="text-ink-muted">{t("common.loading")}</p>;
  return (
    <Layout me={session.me}>
      <Suspense fallback={loading}>
        <Routes>
          <Route path="/haus/:id" element={<House />} />
          <Route path="/haus/:id/zusammenfassung" element={<Summary />} />
          <Route path="/haus/:id/plan" element={<Plans />} />
          <Route path="/haus/:id/3d" element={<View3D />} />
          <Route path="/haus/:id/huelle" element={<Envelope />} />
          <Route path="/abgleich/:pid" element={<Process />} />
          <Route path="/einladung/:token" element={<Invite />} />
          <Route path="/umzug" element={<Transfer />} />
          <Route path="/hilfe" element={<Help />} />
          <Route path="/hilfe/:chapter" element={<Help />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
