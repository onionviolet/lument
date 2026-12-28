// Run after npm run build. SG5 pattern table with hideable columns: a synthetic Mandarin-style
// grammar pattern table is imported through the guide file input, a column is hidden, one cell
// is revealed, the page reloads and the state persists; a backup (envelope 11) made from the same
// kind of guide restores its state in a fresh profile. Synthetic data only. Port 5236 by default
// (never 5173, 5192, 5195). Output: work/proof-output/pattern-table/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PATTERN_PORT || 5236);
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/pattern-table");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/pattern-proof-"));
const checks = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const sheet = (id) => ({
  schema: "lumen-study-sheet-2",
  id,
  title: "SYNTHETIC grammar patterns",
  source: { label: "SYNTHETIC pattern review" },
  styles: [{ id: "s1", name: "Patterns", lesson: { idea: "Patterns carry meaning.", spot: "Look for the frame.", move: "Hide a column and say it.", why: "Recall beats rereading.", trap: "Reading is not recall." } }],
  questions: [{
    id: "P1",
    style: "s1",
    prompt: "Recall each column of these synthetic patterns.",
    steps: ["Hide the Pinyin column.", "Say each line aloud, then show the cell to check."],
    teach: "Hide one column at a time.",
    ref: { label: "P1" },
    patternTable: {
      head: ["Pattern", "Example", "Pinyin", "Meaning"],
      rows: [
        ["SYNTHETIC 把 + O + V", "我把书放好了", "wǒ bǎ shū fàng hǎo le", "I put the book away"],
        ["SYNTHETIC 被 + V", "书被他拿走了", "shū bèi tā ná zǒu le", "The book was taken by him"],
        ["SYNTHETIC 连 ... 都", "他连水都不喝", "tā lián shuǐ dōu bù hē", "He will not even drink water"],
      ],
      caption: "SYNTHETIC grammar patterns",
    },
  }],
});

async function backupFixture() {
  const bundled = await build({ stdin: { sourcefile: "pattern-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { importGuide, saveProgress, patternKey } from './src/guide';
    import { exportBackup } from './src/backup';
    let w = importGuide(blank(), ${JSON.stringify(sheet("restored-patterns"))} as any, { now: 1 }).workspace;
    const g = w.guides[0];
    w = saveProgress(w, g, () => ({ widgets: { [patternKey(g.current + '/P1')]: ['h:3', 'r:0:3'] } }), 2);
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const sheetPath = join(tmp, "synthetic-patterns.sheet.json");
  await writeFile(sheetPath, JSON.stringify(sheet("synthetic-patterns")));
  const backup = join(tmp, "synthetic-patterns.lumen.zip");
  const blob = await backupFixture();
  await writeFile(backup, new Uint8Array(await blob.arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  const open = async (viewport) => {
    const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin);
    await saved(page);
    return page;
  };
  const saved = async (page) => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  const openGuide = async (page, title) => {
    await openSidebarPage(page, "Study guides");
    await page.locator(".guide-list").getByRole("button", { name: new RegExp(title) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  };

  // A. Import, hide, reveal one cell, reload.
  let page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Study guides");
  await page.getByLabel("Guide file").setInputFiles(sheetPath);
  await page.getByRole("button", { name: "Import study guide" }).click();
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "SYNTHETIC grammar patterns');
  await saved(page);
  const card = () => page.locator("#guide-item-P1");
  await expect(card().getByText("wǒ bǎ shū fàng hǎo le")).toBeVisible();
  await page.screenshot({ path: join(OUT, "desktop-all-shown.png"), fullPage: true });
  pass("an imported guide shows its pattern table with every column showing");

  // Keyboard: focus the Hide toggle for Pinyin and press Space.
  const region = card().getByRole("region", { name: /SYNTHETIC grammar patterns/ });
  await expect(region).toHaveAttribute("tabindex", "0");
  await expect(card().getByRole("button", { name: "Hide Pinyin", exact: true })).not.toHaveAttribute("aria-pressed", /.*/);
  assert.ok((await card().getByRole("button", { name: "Hide Pinyin", exact: true }).evaluate((b) => parseFloat(getComputedStyle(b).borderTopWidth))) >= 1, "Hide toggle has a visible border");
  await card().getByRole("button", { name: "Hide Pinyin", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(card().getByRole("button", { name: "Show Pinyin", exact: true })).toBeVisible();
  await expect(card().getByText("wǒ bǎ shū fàng hǎo le")).toHaveCount(0);
  await expect(card().getByRole("button", { name: /^Show Pinyin, row/ })).toHaveCount(3);
  await expect(card().getByText("I put the book away")).toBeVisible();
  pass("hiding a column with the keyboard removes its text and leaves one Show button per cell");

  await card().getByRole("button", { name: "Show Pinyin, row 2, item P1" }).focus();
  await page.keyboard.press("Enter");
  await expect(card().getByText("shū bèi tā ná zǒu le")).toBeVisible();
  await expect(card().getByRole("button", { name: /^Show Pinyin, row/ })).toHaveCount(2);
  await expect(card().locator(".guide-pattern td:focus")).toHaveText("shū bèi tā ná zǒu le");
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-hidden-one-revealed.png"), fullPage: true });
  pass("revealing one cell shows only that cell and moves focus to it");

  await page.reload();
  await saved(page);
  await openGuide(page, "SYNTHETIC grammar patterns");
  await expect(card().getByRole("button", { name: "Show Pinyin", exact: true })).toBeVisible();
  await expect(card().getByText("shū bèi tā ná zǒu le")).toBeVisible();
  await expect(card().getByText("wǒ bǎ shū fàng hǎo le")).toHaveCount(0);
  await expect(card().getByRole("button", { name: /^Show Pinyin, row/ })).toHaveCount(2);
  pass("after reload the hidden column and the revealed cell persist");

  await card().getByRole("button", { name: "Show all of P1" }).click();
  await expect(card().getByText("wǒ bǎ shū fàng hǎo le")).toBeVisible();
  await expect(card().getByRole("button", { name: /^Show Pinyin, row/ })).toHaveCount(0);
  await saved(page);
  await page.reload();
  await saved(page);
  await openGuide(page, "SYNTHETIC grammar patterns");
  await expect(card().getByText("wǒ bǎ shū fàng hǎo le")).toBeVisible();
  pass("Show all resets the table and stays reset after reload");
  await page.context().close();

  // B. Restore an envelope 11 backup in a fresh profile.
  page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page, "SYNTHETIC grammar patterns");
  await expect(card().getByRole("button", { name: "Show Meaning", exact: true })).toBeVisible();
  await expect(card().getByText("I put the book away")).toBeVisible();
  await expect(card().getByText("The book was taken by him")).toHaveCount(0);
  await expect(card().getByRole("button", { name: /^Show Meaning, row/ })).toHaveCount(2);
  pass("a backup restore into an empty profile brings back the table, its hidden column and its revealed cell");
  await page.context().close();

  // C. Phone capture of the restored state.
  page = await open({ width: 390, height: 844 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page, "SYNTHETIC grammar patterns");
  await card().scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, "phone-restored.png"), fullPage: true });
  const wrap = card().getByRole("region", { name: /SYNTHETIC grammar patterns/ });
  assert.ok(await wrap.evaluate((e) => e.scrollWidth > e.clientWidth), "phone table overflows its wrapper");
  await expect(card().locator(".guide-scroll-hint")).toBeVisible();
  const first = card().locator(".guide-pattern tbody tr").first().locator("td").first();
  assert.equal(await first.evaluate((e) => getComputedStyle(e).position), "sticky", "first column is sticky");
  await wrap.evaluate((e) => { e.scrollLeft = 200; });
  const left = await first.evaluate((e) => e.getBoundingClientRect().left);
  const wl = await wrap.evaluate((e) => e.getBoundingClientRect().left);
  assert.ok(Math.abs(left - wl) < 2, "first column stays at the left edge after scrolling");
  const minH = await card().getByRole("button", { name: "Show Meaning", exact: true }).evaluate((b) => b.getBoundingClientRect().height);
  assert.ok(minH >= 43.5, "phone toggle is at least 44px high, got " + minH);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, "page scrolls sideways by " + overflow);
  pass("on a 390px phone the page does not scroll sideways and the table scrolls inside its wrapper");
  await page.context().close();

  assert.deepEqual(errors, []);
  console.log(`Pattern table proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
