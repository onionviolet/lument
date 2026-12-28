// U4 measurement: keystroke-to-paint, save frequency and idle script time on a
// large synthetic workspace. Usage:
//   node scripts/verify/perf-workspace.mjs <fixture.json> <out.json>
// Expects a production build on LUMEN_URL (default the isolated 5181 server).
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
const [fixture = "work/large-workspace-backup.json", out] =
  process.argv.slice(2);
const base = process.env.LUMEN_URL || "http://127.0.0.1:5181/";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
await ctx.addInitScript(() => {
  // Count and time full-workspace writes; put() clones the value synchronously.
  window.__saves = [];
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    const t = performance.now();
    const r = put.call(this, value, key);
    if (key === "data")
      window.__saves.push({ at: t, ms: performance.now() - t });
    return r;
  };
  // Keystroke-to-paint: from the key event to a task queued after the next frame.
  window.__keys = [];
  addEventListener(
    "keydown",
    (e) => {
      const start = e.timeStamp;
      requestAnimationFrame(() => {
        const c = new MessageChannel();
        c.port1.onmessage = () => window.__keys.push(performance.now() - start);
        c.port2.postMessage(0);
      });
    },
    true,
  );
});
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
await cdp.send("Performance.enable");
const scriptSeconds = async () =>
  (await cdp.send("Performance.getMetrics")).metrics.find(
    (m) => m.name === "ScriptDuration",
  ).value;
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (f) =>
    +(s[Math.min(s.length - 1, Math.floor(f * s.length))] || 0).toFixed(1);
  return { n: s.length, median: q(0.5), p95: q(0.95), max: q(1) };
};
const result = { date: new Date().toISOString(), base, fixture };
try {
  await p.route("**/__fixture.json", async (r) =>
    r.fulfill({
      body: await readFile(fixture),
      contentType: "application/json",
    }),
  );
  await p.goto(base);
  await p.locator(".save-bar").getByText("Saved on this device").waitFor();
  // Install the fixture directly into this context's IndexedDB, then reload.
  await p.evaluate(async () => {
    const data = (await (await fetch("/__fixture.json")).json()).workspace;
    const db = await new Promise((ok, no) => {
      const r = indexedDB.open("lumen-learning", 1);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    await new Promise((ok, no) => {
      const tx = db.transaction("workspace", "readwrite");
      tx.objectStore("workspace").put(data, "data");
      tx.objectStore("workspace").put(1000, "generation");
      tx.oncomplete = ok;
      tx.onerror = () => no(tx.error);
    });
    db.close();
  });
  const t0 = Date.now();
  await p.reload();
  await p
    .locator(".save-bar")
    .getByText("Saved on this device")
    .waitFor({ timeout: 60000 });
  result.loadMs = Date.now() - t0;
  const typing = async (label, locator) => {
    await locator.click();
    await p.evaluate(() => {
      window.__keys = [];
      window.__saves = [];
    });
    const before = await scriptSeconds();
    await locator.pressSequentially("synthetic typing check", { delay: 80 });
    await p.waitForTimeout(2000);
    const r = await p.evaluate(() => ({
      keys: window.__keys,
      saves: window.__saves,
    }));
    result[label] = {
      keystrokeToPaintMs: stats(r.keys),
      saves: r.saves.length,
      saveCloneMs: stats(r.saves.map((s) => s.ms)),
      scriptSeconds: +((await scriptSeconds()) - before).toFixed(2),
    };
  };
  const nav = (name) =>
    p.locator("#workspace-side").getByRole("button", { name, exact: true }).click();
  await nav("Study sets");
  await p
    .locator(".set-title-button")
    .filter({
      has: p.getByRole("heading", { name: "Synthetic set 1", exact: true }),
    })
    .click();
  await p.locator(".mode-grid").getByRole("button", { name: "Write" }).click();
  await p.getByRole("button", { name: "Start write", exact: true }).click();
  await typing("writeAnswer", p.getByLabel("Your answer", { exact: true }));
  // Idle on an untimed study page: nothing should tick.
  let before = await scriptSeconds();
  await p.waitForTimeout(5000);
  result.idleStudyScriptSeconds = +((await scriptSeconds()) - before).toFixed(
    3,
  );
  await p.getByRole("button", { name: "Back to set" }).click();
  await p.getByRole("button", { name: "Edit set" }).click();
  await typing("editorTerm", p.getByLabel("term 1", { exact: true }));
  await nav("Question collections");
  before = await scriptSeconds();
  await p.waitForTimeout(5000);
  result.idleQuestionsScriptSeconds = +(
    (await scriptSeconds()) - before
  ).toFixed(3);
  console.log(JSON.stringify(result, null, 2));
  if (out) await writeFile(out, JSON.stringify(result, null, 2) + "\n");
} catch (e) {
  console.error(e);
  await p.screenshot({ path: "work/perf-failure.png" });
  process.exitCode = 1;
} finally {
  await browser.close();
}
