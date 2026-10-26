import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const assets = await readdir("dist/assets");
const html = await readFile("dist/index.html", "utf8");
const version = createHash("sha256").update(html).digest("hex").slice(0, 12);
// Keep the current cache plus the immediately previous one. A tab opened before an
// update still requests its old hashed assets (e.g. the document worker); caches.match
// searches every remaining cache, so those requests keep resolving.
const icons = await readdir("dist/icons");
const files = ["/", "/index.html", ...assets.map((x) => "/assets/" + x), ...icons.map((x) => "/icons/" + x)];
await writeFile(
  "dist/sw.js",
  `const CACHE='lumen-${version}';const FILES=${JSON.stringify(files)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>{const old=keys.filter(k=>k.startsWith('lumen-')&&k!==CACHE);return Promise.all(old.slice(0,-1).map(k=>caches.delete(k)));}).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(url.origin!==self.location.origin||event.request.method!=='GET')return;if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html')));return;}event.respondWith(caches.match(event.request,{ignoreVary:true}).then(cached=>cached||fetch(event.request)));});
`,
);
console.log("Offline precache", version, files.length, "files.");
