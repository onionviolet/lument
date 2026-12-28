import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const assets = (await readdir("dist/assets")).sort();
const icons = (await readdir("dist/icons")).sort();
const files = ["/", "/index.html", ...assets.map(x => "/assets/" + x), ...icons.map(x => "/icons/" + x)];
const digest = createHash("sha256").update(await readFile("dist/index.html")).update(JSON.stringify(files));
// Vite assets include a content hash. Public icons keep stable URLs.
for (const icon of icons) digest.update(await readFile("dist/icons/" + icon));
const version = digest.digest("hex").slice(0, 12);
await writeFile("dist/sw.js", `const CACHE = 'lumen-${version}';
const FILES = ${JSON.stringify(files)};
const buildCache = name => /^lumen-[a-f0-9]{12}$/.test(name);

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())
));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const older = (await caches.keys()).filter(name => name !== CACHE && buildCache(name));
  const state = await caches.open('lumen-shell-state');
  const last = await (await state.match('/last-active-build'))?.text();
  const previous = older.includes(last) ? last : older.at(-1);
  await state.put('/last-active-build', new Response(CACHE));
  await Promise.all(older.filter(name => name !== previous).map(name => caches.delete(name)));
  await self.clients.claim();
})()));

async function asset(request, path) {
  const current = await caches.match(request, { cacheName: CACHE, ignoreVary: true });
  if (current) return current;
  // A tab that was already open can still request chunks from its original build.
  if (path.startsWith('/assets/')) {
    const previous = (await caches.keys()).find(name => name !== CACHE && buildCache(name));
    if (previous) {
      const prior = await caches.match(request, { cacheName: previous, ignoreVary: true });
      if (prior) return prior;
    }
  }
  return fetch(request);
}
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () =>
      (await caches.match('/index.html', { cacheName: CACHE })) || Response.error()));
  } else if (url.pathname.startsWith('/pdfjs/')) {
    // Kept once a PDF has needed it, so that file still opens offline.
    event.respondWith((async () => {
      const kept = await asset(event.request, url.pathname);
      const copy = kept.clone();
      if (kept.ok) void caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
      return kept;
    })());
  } else if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname === '/index.html' || url.pathname === '/') {
    event.respondWith(asset(event.request, url.pathname));
  }
});
`);
console.log("Offline precache", version, files.length, "files.");
