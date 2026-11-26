// Exercise the production worker generator across upgrade, rollback and offline reload.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { expect } from "@playwright/test";

await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/offline-update-proof-"));
const generator = resolve("scripts/service-worker.mjs");
const builds = new Map();
for (const id of ["A", "B", "C"]) {
  const dir = join(output, id);
  await mkdir(join(dir, "dist", "assets"), { recursive: true });
  await mkdir(join(dir, "dist", "icons"), { recursive: true });
  const html = `<!doctype html><title>Synthetic edition ${id}</title><h1>Edition ${id}</h1><script src="/assets/edition-${id}.js"></script>`;
  const js = `document.body.dataset.edition = "${id}"`;
  await writeFile(join(dir, "dist", "index.html"), html);
  await writeFile(join(dir, "dist", "assets", `edition-${id}.js`), js);
  await writeFile(join(dir, "dist", "icons", "edition.txt"), id);
  execFileSync(process.execPath, [generator], { cwd: dir });
  builds.set(id, new Map([["/", ["text/html", html]], ["/index.html", ["text/html", html]],
    [`/assets/edition-${id}.js`, ["application/javascript", js]], ["/icons/edition.txt", ["text/plain", id]],
    ["/sw.js", ["application/javascript", await readFile(join(dir, "dist", "sw.js"), "utf8")]]]));
}
let served = "A";
const server = createServer((req, res) => {
  const resource = builds.get(served).get(new URL(req.url, "http://localhost").pathname);
  res.writeHead(resource ? 200 : 404, { "Content-Type": resource?.[0] ?? "text/plain", "Cache-Control": "no-store" });
  res.end(resource?.[1] ?? "Missing");
}).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
const checks = [];
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin);
  async function activate(id) {
    served = id;
    await page.evaluate(async () => {
      const changed = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error("Worker did not take control after update.")), 15000);
        navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(timeout); resolve(); }, { once:true });
      });
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) await registration.update();
      else await navigator.serviceWorker.register("/sw.js", { updateViaCache:"none" });
      await changed;
    });
    await expect.poll(() => page.evaluate(async () => (await fetch("/icons/edition.txt")).text())).toBe(id);
  }
  async function offline(id, previous, removed) {
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading")).toHaveText(`Edition ${id}`);
    await expect(page.locator("body")).toHaveAttribute("data-edition", id);
    if (previous) assert.match(await page.evaluate(async path => (await fetch(path)).text(), `/assets/edition-${previous}.js`), new RegExp(previous));
    if (removed) assert.equal(await page.evaluate(async path => {
      try { return (await fetch(path)).ok; } catch { return false; }
    }, `/assets/edition-${removed}.js`), false);
    assert.equal(await page.evaluate(() => localStorage.getItem("synthetic-history")), "saved");
    await context.setOffline(false);
  }
  await page.evaluate(() => localStorage.setItem("synthetic-history", "saved"));
  await activate("A");
  await activate("B");
  await offline("B", "A");
  checks.push("Offline upgrade loads the new shell and current icon while an older tab's chunk stays available.");
  await activate("A");
  await offline("A", "B");
  await activate("C");
  await offline("C", "A", "B");
  checks.push("After rollback and another update, the last active build is retained and the older one is retired.");
  console.log(checks.map(message => "PASS " + message).join("\n"));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(join(output, "report.json"), JSON.stringify({ checks, passed: checks.length === 2 }, null, 2));
  console.log("Evidence retained in", output);
}
