import { offline } from './offline';

// D-35, D-46: the service worker that keeps the app shell on the device follows the
// offline setting. Without it the browser always asks the server and shows what it
// really answers, a proxy's error page included.

/** On start: registers the worker, or removes one left from before. */
export async function syncAppShell(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  if (offline.get().enabled) {
    await navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    return;
  }
  const workers = await navigator.serviceWorker.getRegistrations().catch(() => []);
  await Promise.all(workers.map((w) => w.unregister().catch(() => false)));
  const names = await caches.keys().catch(() => []);
  await Promise.all(names.filter((n) => n.startsWith('hb-shell-')).map((n) => caches.delete(n)));
}

/** Changes the setting and opens the page again, so that all of it runs in the new mode. */
export async function switchOffline(enabled: boolean): Promise<void> {
  offline.setEnabled(enabled);
  if (!enabled) await syncAppShell();
  window.location.reload();
}
