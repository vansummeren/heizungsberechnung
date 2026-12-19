import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Plugin, Rolldown } from 'vite';

type OutputBundle = Rolldown.OutputBundle;
type OutputChunk = Rolldown.OutputChunk;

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
  // Screenshots of the manual (D-44): kept once seen, not downloaded in advance.
  if (url.pathname.startsWith('/help/')) {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) void cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
`;

/** Lazy chunks that still belong to the offline copy: the manual (D-44). */
const OFFLINE_CHUNKS = ['Help'];

/**
 * Files the app shell needs: the entry chunks and everything they import statically,
 * styles, fonts and other assets. Chunks only reached by import() (plan editor, PDF
 * reader, 3D view) and their assets are left out: they need the server anyway, and
 * the core app should not download them (architecture §5.3). The manual is the
 * exception: it is small and wanted in the cellar.
 */
export function shellFiles(bundle: OutputBundle): string[] {
  const chunks = Object.values(bundle).filter((f): f is OutputChunk => f.type === 'chunk');
  const shell = new Set<string>();
  const visit = (name: string) => {
    if (shell.has(name)) return;
    shell.add(name);
    const chunk = chunks.find((c) => c.fileName === name);
    chunk?.imports.forEach(visit);
  };
  chunks.filter((c) => c.isEntry || OFFLINE_CHUNKS.includes(c.name)).forEach((c) => visit(c.fileName));
  const lazyAssets = new Set(
    chunks
      .filter((c) => !shell.has(c.fileName))
      .flatMap((c) => [...((c as OutputChunk & { viteMetadata?: { importedAssets: Set<string> } }).viteMetadata?.importedAssets ?? [])]),
  );
  return Object.values(bundle)
    .filter((f) => !f.fileName.endsWith('.map') && f.fileName !== 'index.html')
    .filter((f) => (f.type === 'chunk' ? shell.has(f.fileName) : !lazyAssets.has(f.fileName)))
    .map((f) => f.fileName);
}

export function serviceWorker(): Plugin {
  return {
    name: 'hb-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = shellFiles(bundle);
      // Files from public/ (copied as they are), e.g. the theme script.
      const publicDir = path.resolve(import.meta.dirname, 'public');
      // Top level only: public/help/ (screenshots of the manual) is cached when viewed.
      const fromPublic = readdirSync(publicDir, { withFileTypes: true })
        .filter((f) => f.isFile() && !f.name.startsWith('.'))
        .map((f) => f.name);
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
