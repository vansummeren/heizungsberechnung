import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

// D-35: a service worker that keeps the app shell (HTML, scripts, styles, fonts) on the
// device, so the app opens in a cellar without a connection. Data is not cached here:
// the app keeps its own copy of API answers (src/lib/offline.ts). Generated at build
// time with the list of built files; its cache name changes with every build.

const SW = String.raw`
const CACHE = 'hb-shell-__VERSION__';
const FILES = __FILES__;
const SHELL = '/index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('hb-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// A connection that hangs is treated like none: after a few seconds the saved shell opens.
const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => (clearTimeout(timer), resolve(v)), (e) => (clearTimeout(timer), reject(e)));
  });

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // API, login and health checks always go to the server.
  if (/^\/(api|auth)\//.test(url.pathname) || /^\/(readyz|healthz)$/.test(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      withTimeout(fetch(req), 4000).then(
        (res) => (res.status >= 500 ? caches.match(SHELL).then((hit) => hit || res) : res),
        () => caches.match(SHELL).then((hit) => hit || Response.error()),
      ),
    );
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
`;

export function serviceWorker(): Plugin {
  return {
    name: 'hb-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'index.html');
      // Files from public/ (copied as they are), e.g. the theme script.
      const publicDir = path.resolve(import.meta.dirname, 'public');
      const fromPublic = readdirSync(publicDir).filter((f) => !f.startsWith('.'));
      const files = ['/index.html', ...[...built, ...fromPublic].sort().map((f) => `/${f}`)];
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: SW.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}
