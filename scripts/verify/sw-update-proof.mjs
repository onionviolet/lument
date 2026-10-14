// F15: after a deploy, a tab opened on the previous build can still load its
// hashed document-worker asset. Usage:
//   node scripts/verify/sw-update-proof.mjs <buildA-dir> <buildB-dir> [expect=retained|lost]
// Serves buildA, then buildB, from a local static server on 5181 (no real data).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const [dirA, dirB, expectation = "retained"] = process.argv.slice(2);
if (!dirA || !dirB) throw new Error("Pass two build directories.");
const port = Number(process.env.LUMEN_PORT || 5181);
let root = dirA;
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  const path = normalize(
    decodeURIComponent(new URL(req.url, "http://x").pathname),
  );
  const file = path === "/" ? "/index.html" : path;
  try {
    const body = await readFile(join(root, file));
    res.writeHead(200, {
      "content-type": types[extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(port, "127.0.0.1", r));
const base = `http://127.0.0.1:${port}/`;
const worker = async (dir) =>
  (await readdir(join(dir, "assets"))).find((f) =>
    /^document-worker.*\.js$/.test(f),
  );
const oldWorker = await worker(dirA),
  newWorker = await worker(dirB);
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const result = {
  date: new Date().toISOString(),
  expectation,
  oldWorker,
  newWorker,
};
try {
  if (!oldWorker || oldWorker === newWorker)
    throw new Error("Builds must have different document-worker hashes.");
  const ctx = await browser.newContext();
  const oldTab = await ctx.newPage();
  await oldTab.goto(base);
  await oldTab.evaluate(() => navigator.serviceWorker.ready);
  await oldTab.reload();
  await oldTab.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cachesA = await oldTab.evaluate(() => caches.keys());
  await oldTab.evaluate(async () => {
    window.firstActive = (
      await navigator.serviceWorker.getRegistration()
    ).active;
  });
  // Deploy build B and let a second tab install and activate its worker.
  root = dirB;
  const newTab = await ctx.newPage();
  await newTab.goto(base);
  await newTab.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    await r?.update();
  });
  await newTab.waitForFunction(
    (before) => caches.keys().then((k) => k.some((x) => !before.includes(x))),
    cachesA,
    { timeout: 20000 },
  );
  await oldTab.waitForFunction(
    async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return (
        !!r?.active &&
        r.active !== window.firstActive &&
        r.active.state === "activated"
      );
    },
    null,
    { timeout: 20000 },
  );
  await oldTab.waitForTimeout(2500);
  result.cachesBefore = cachesA;
  result.serverHasOldWorker = (await fetch(base + "assets/" + oldWorker)).ok;
  result.oldTabFetch = await oldTab.evaluate(
    (f) => fetch("/assets/" + f).then((r) => r.status),
    oldWorker,
  );
  // The real consumer: constructing the module worker from the old tab.
  result.oldTabWorker = await oldTab.evaluate(
    (f) =>
      new Promise((resolve) => {
        const w = new Worker("/assets/" + f, { type: "module" });
        w.onerror = () => resolve("error");
        setTimeout(() => {
          w.terminate();
          resolve("loaded");
        }, 1500);
      }),
    oldWorker,
  );
  result.cachesAfter = await oldTab.evaluate(() => caches.keys());
  const retained =
    result.oldTabFetch === 200 && result.oldTabWorker === "loaded";
  result.outcome = retained ? "retained" : "lost";
  console.log(JSON.stringify(result, null, 2));
  if (result.outcome !== expectation) process.exitCode = 1;
  if (process.env.LUMEN_RECORD)
    await writeFile(
      process.env.LUMEN_RECORD,
      JSON.stringify(result, null, 2) + "\n",
    );
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
