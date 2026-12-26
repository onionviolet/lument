// Browser proof for in-app export job state (UX4): the complete backup shows what it is
// doing in a polite live region, ignores a second press, can be cancelled while it packs
// media (nothing saved, workspace and backup record unchanged), says what failed when the
// save fails and offers Try again and Download instead. Run `npm run build` first.
// Serves dist/ on port 5245 (override LUMEN_EXPORT_JOB_PORT; never 5173, 5192 or 5195)
// from its own `vite preview --strictPort`, so it never tests another server's build.
// Large synthetic fixture: the EMT bank x100 (15,300 questions) plus 300 generated images
// (about 25 MB). Media reads are slowed in the page so Cancel is reachable every time.
// Checks at 1280x900 and 390x844. Captures go to work/proof-output/export-job/.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = Number(process.env.LUMEN_EXPORT_JOB_PORT || 5245);
if ([5173, 5192, 5195].includes(port)) throw new Error(`Refusing reserved port ${port}.`);
const origin = `http://127.0.0.1:${port}`;
const out = "work/proof-output/export-job";
const fixturePath = "work/export-job-large.lumen.zip";
await mkdir(out, { recursive: true });

let passed = 0;
const pass = (label) => { passed++; console.log("PASS", label); };

// Fixture: needs work/emt-proof/emt-synthetic.lumen.zip (made by the proof's fixture step).
if (!existsSync("work/emt-proof/emt-synthetic.lumen.zip")) {
  const made = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/emt-proof-fixture.test.ts"], { env: { ...process.env, EMT_PROOF_OUT: "work/emt-proof" }, stdio: "inherit" });
  assert.equal(made.status, 0, "Could not make the EMT proof fixture.");
}
await build({ entryPoints: ["scripts/verify/export-job-fixture.ts"], bundle: true, platform: "node", format: "esm", outfile: "work/export-job-fixture.mjs", logLevel: "silent" });
const fx = spawnSync(process.execPath, ["work/export-job-fixture.mjs", "100", "300", "40000"], { encoding: "utf8" });
assert.equal(fx.status, 0, fx.stderr);
console.log(fx.stdout.trim());
const fixtureBytes = (await stat(fixturePath)).size;

const reservation = createServer().listen(port, "127.0.0.1");
try { await once(reservation, "listening"); } catch { throw new Error(`Port ${port} is in use; set LUMEN_EXPORT_JOB_PORT to a free port.`); }
await new Promise((done) => reservation.close(done));
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore", windowsHide: true });
let browser, code = 1;
const errors = [];

async function run(label, viewport) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  const downloads = [];
  page.on("download", (d) => downloads.push(d));
  const snapshot = async () => { await delay(600); return page.evaluate("(async () => {" + snapshotScript + "})()"); };
  const record = () => page.evaluate(() => localStorage.getItem("lumen.lastBackup.v1"));
  const section = () => page.locator("section.panel", { hasText: "Portable backups" });
  const status = () => section().locator(".export-status p[role=status]");
  const mainButton = () => section().getByRole("button", { name: "Download complete backup", exact: true });
  const shot = (name) => page.screenshot({ path: `${out}/${label}-${name}.png` });
  const noOverflow = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: horizontal overflow ${what}`);

  await page.goto(origin);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(fixturePath);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await expect(page.getByText(/Backup imported/).first()).toBeVisible({ timeout: 120000 });
  await delay(1500);
  await openSidebarPage(page, "Settings & backup");

  // The live region is mounted empty and polite before any job.
  await expect(status()).toHaveCount(1);
  await expect(status()).toHaveText("");
  assert.equal(await status().getAttribute("aria-live"), "polite");
  pass(`${label}: the backup status live region is mounted empty and polite before a job`);

  const before = await snapshot();
  assert.equal(await record(), null, "No backup should be recorded yet.");
  assert.equal(Object.keys(before.media).length, 300, "Restored fixture must hold 300 media blobs.");

  // Slow every media read so a 230 ms job lasts several seconds and Cancel is reachable.
  await page.evaluate(() => {
    window.__slow = true;
    const original = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () { if (window.__slow) await new Promise((r) => setTimeout(r, 12)); return original.call(this); };
  });

  // Start from the save bar on another page, then follow the same job into Settings.
  await openSidebarPage(page, "Study");
  const bar = page.locator(".save-bar");
  const barStatus = bar.locator(".export-status p[role=status]");
  await expect(barStatus).toHaveText("");
  const barButton = bar.getByRole("button", { name: /Back up$/ });
  await barButton.click();
  await expect(barStatus).toHaveText(/Reading media \d+ of 300|Packing \d+ of 301 files|Preparing backup/);
  pass(`${label}: the save bar Back up shows the job's step in its own live region`);
  assert.equal(await barButton.getAttribute("aria-disabled"), "true");
  await barButton.click({ force: true }); // double press: nothing starts
  pass(`${label}: the running button is aria-disabled and a second press does nothing`);

  await openSidebarPage(page, "Settings & backup");
  await expect(status()).toHaveText(/Reading media|Packing/);
  assert.equal(await mainButton().getAttribute("aria-disabled"), "true");
  await mainButton().click({ force: true });
  await expect(page.locator(".save-bar .export-status")).toHaveCount(0); // one live region at a time
  pass(`${label}: Settings joins the same running job; the save bar copy steps aside so nothing is announced twice`);

  const cancel = section().getByRole("button", { name: "Cancel backup", exact: true });
  await expect(cancel).toBeVisible({ timeout: 10000 });
  await shot("preparing-cancel");
  await noOverflow("while preparing");
  await cancel.click();
  await expect(status()).toHaveText("Backup cancelled. Nothing was saved and no new backup was recorded.");
  const tryAgain = section().getByRole("button", { name: "Try again", exact: true });
  await expect(tryAgain).toBeFocused();
  await expect(cancel).toHaveCount(0);
  await shot("cancelled");
  await noOverflow("after cancel");
  await delay(3000); // the aborted run must not finish and save late
  assert.equal(downloads.length, 0, "A cancelled backup must not download a file.");
  assert.equal(await record(), null, "A cancelled backup must not record a backup.");
  assert.deepEqual(await snapshot(), before, "Cancel must leave the stored workspace and media unchanged.");
  await expect(status()).toContainText("cancelled");
  pass(`${label}: Cancel stops the backup: no file, no backup record, stored workspace and media identical, Try again focused`);

  // Try again with fast reads: one file is saved, recorded, and the status says so.
  await page.evaluate(() => { window.__slow = false; });
  await tryAgain.click();
  await expect(status()).toHaveText("Download started. Lumen can't tell whether the file was kept, so check your Downloads folder.", { timeout: 60000 });
  await expect.poll(() => downloads.length).toBe(1);
  assert.match(downloads[0].suggestedFilename(), /^lumen-backup-\d{4}-\d{2}-\d{2}\.lumen\.zip$/);
  const saved = await downloads[0].path();
  const size = (await stat(saved)).size;
  assert.ok(size > 20_000_000 && size < fixtureBytes * 1.2, `Backup file should hold the manifest and all 300 images (got ${size}, fixture ${fixtureBytes}).`);
  assert.equal(await record(), null, "A browser download may not have been kept, so it is not recorded as a backup.");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("lumen.lastPartialBackup.v1")).unsure), "unconfirmed");
  await expect(mainButton()).not.toHaveAttribute("aria-disabled", "true");
  await shot("done");
  pass(`${label}: Try again after Cancel saves exactly one complete backup and records it`);
  assert.deepEqual(await snapshot(), before, "A backup must not change the workspace.");

  // Forced failure: the desktop save path rejects. The stub appears only now, with every
  // method the app shell calls on re-render.
  const stub = () => page.evaluate(() => {
    window.__saveCalls = 0;
    window.lumenDesktop = {
      saveDownload: async () => { window.__saveCalls++; throw "Disk is read-only."; },
      onCapture: () => () => {}, onFile: () => () => {}, ready: async () => {},
      info: async () => ({ globalCapture: false, shortcutAvailable: false }),
    };
  });
  const unstub = () => page.evaluate(() => { delete window.lumenDesktop; });
  const recordBefore = await record();
  await stub();
  await mainButton().click();
  await expect(status()).toContainText("The backup could not be saved: Disk is read-only.");
  await expect(status()).toContainText("no new backup was recorded");
  await expect(section().getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  const instead = section().getByRole("button", { name: "Download instead", exact: true });
  await expect(instead).toBeVisible();
  assert.equal(await page.evaluate(() => window.__saveCalls), 1);
  assert.equal(await record(), recordBefore, "A failed save must not record a backup.");
  assert.equal(downloads.length, 1, "A failed save must not download.");
  await shot("failed");
  await noOverflow("on failure");
  pass(`${label}: a failed save says what failed, keeps the page, records nothing and offers Try again and Download instead`);

  await section().getByRole("button", { name: "Try again", exact: true }).click();
  await expect(status()).toContainText("could not be saved: Disk is read-only.");
  await expect.poll(() => page.evaluate(() => window.__saveCalls)).toBe(2);
  pass(`${label}: Try again runs the backup again (a second save attempt, failing again)`);

  await instead.click();
  await expect(status()).toContainText("Download started. Check your Downloads folder");
  await expect.poll(() => downloads.length).toBe(2);
  assert.ok((await stat(await downloads[1].path())).size > 20_000_000);
  assert.equal(await page.evaluate(() => window.__saveCalls), 2, "Download instead must not retry the desktop save.");
  assert.equal(await record(), recordBefore, "In the desktop app an unconfirmed fallback download must not record a backup.");
  pass(`${label}: Download instead hands the packed file to the browser download without repacking or recording`);

  // Try again after a failure, with the save path healthy again.
  await mainButton().click();
  await expect(status()).toContainText("could not be saved");
  await unstub();
  await section().getByRole("button", { name: "Try again", exact: true }).click();
  await expect(status()).toHaveText("Download started. Lumen can't tell whether the file was kept, so check your Downloads folder.");
  await expect.poll(() => downloads.length).toBe(3);
  pass(`${label}: Try again after a failed save succeeds once the save path works`);

  assert.deepEqual(await snapshot(), before, "Backups and failures must leave the workspace unchanged.");
  pass(`${label}: the stored workspace is identical after every outcome`);
  await context.close();
}

try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Dedicated preview exited early.");
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.equal(ready, true, "Dedicated preview did not become ready.");
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  await run("desktop-1280x900", { width: 1280, height: 900 });
  await run("phone-390x844", { width: 390, height: 844 });
  assert.deepEqual(errors, [], "No page errors.");
  code = 0;
  console.log(`export-job proof: ${passed} checks passed. Captures in ${out}/`);
} catch (e) {
  console.error(e);
} finally {
  await browser?.close();
  server.kill();
}
process.exit(code);
