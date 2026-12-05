// Run after npm run build. D3: Coverage, Items and Evidence for a saved non-EMT exam profile,
// derived from its course questions, parts, guide links and attempts. Synthetic backup restored
// through the UI. Port 5235 (never 5173, 5192, 5195). Output: work/proof-output/profile-views/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PROFILE_VIEWS_PORT || 5235);
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/profile-views");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/profile-views-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "profile-views-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { readFileSync } from 'node:fs';
    import { blank } from './src/model';
    import { newExamProfile, saveExamProfile } from './src/exam-profile';
    import { importGuide } from './src/guide';
    import { exportBackup } from './src/backup';
    import { answerRun, blankFor, newItem, saveCollection, startRun, submitRun } from './src/assessment';
    const sheet = JSON.parse(readFileSync('studio/examples/number-theory-review.sheet.json', 'utf8'));
    const imported = importGuide(blank(), sheet, { now: 1 });
    const guide = { ...imported.workspace.guides[0], courseId: 'course-1' };
    let w = { ...imported.workspace, guides: [guide] };
    const mkSource = (id, title) => ({ id, title, location: '', author: 'fixture', kind: 'text', current: 'r1', missing: false, revisions: [{ id: 'r1', text: 'SYNTHETIC passage.', original: 'SYNTHETIC passage.', name: 's.txt', created: 1, modified: 1 }] });
    w.sources = [...w.sources, mkSource('s-mine', 'SYNTHETIC reading'), mkSource('s-other', 'SYNTHETIC other reading')];
    const src = { id: 's-mine', revision: 'r1', title: 'SYNTHETIC reading', excerpt: 'SYNTHETIC passage.' };
    const ref = (itemId) => ({ guideId: guide.id, revisionId: guide.current, itemId });
    const q = (id, extra = {}, status = 'reviewed') => ({ ...newItem(src), id, prompt: 'SYNTHETIC prompt ' + id, options: [{ id: 'a', text: 'Alpha', rationale: 'r' }, { id: 'b', text: 'Beta', rationale: 'r' }], key: ['a'], explanation: 'e', ...extra, meta: { status, ...(extra.meta || {}) } });
    const short = { ...blankFor('short-answer', src), id: 'sa1', prompt: 'SYNTHETIC explain the idea.', options: [{ id: 'p1', text: 'Names a point.', rationale: '' }], key: ['p1'], explanation: 'SYNTHETIC model answer.', meta: { status: 'reviewed' } };
    const items = [q('g1', { meta: { guideRef: ref('Q1') } }), q('g2', { meta: { guideRef: ref('Q3') } }), q('loose'), q('held1', {}, 'disputed'), short];
    w = saveCollection(w, { id: 'bank', title: 'SYNTHETIC bank', items, updated: 1 });
    w = saveCollection(w, { id: 'other', title: 'SYNTHETIC other bank', items: [q('foreign', { source: { ...src, id: 's-other', title: 'SYNTHETIC other reading' } })], updated: 1 });
    w.courses = [{ id: 'course-1', title: 'SYNTHETIC course', subject: 'x', description: '', objectives: [], questionCollectionIds: ['bank'] }];
    const sit = (x, answers, at) => { const c = x.questionCollections.find((y) => y.id === 'bank'); const its = c.items.filter((i) => i.id in answers); let n = startRun(x, c, 'test', its, 0, at); const id = n.assessmentRuns.at(-1).id; for (const i of its) n = answerRun(n, id, i.id, [answers[i.id]], at + 10); return submitRun(n, id, at + 20); };
    w = sit(w, { g1: 'b', loose: 'a' }, 1764900000000);
    w = sit(w, { g1: 'a' }, 1765000000000);
    const k = (value) => ({ value, from: 'syllabus (synthetic)' });
    const u = { unknown: true };
    const p = { ...newExamProfile('SYNTHETIC final', 'course-1', 1, 'pf'), parts: [
      { id: 'p1', label: 'Choice', format: k('single-choice'), count: k(4), points: k(40) },
      { id: 'p2', label: 'Written', format: k('short-answer'), count: k(2), points: u },
      { id: 'p3', label: 'Oral', format: u, count: u, points: u }] };
    w = saveExamProfile(w, p);
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false, external: ["node:*"] });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const backup = join(tmp, "synthetic-profile-views.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture()).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" })).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  await page.goto(origin); await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();

  await openSidebarPage(page, "Questions");
  await page.getByLabel("Exam profile").selectOption("pf");
  const views = page.getByRole("region", { name: "SYNTHETIC final views" });
  const shoot = async (name) => {
    for (const [tag, width, height] of [["desktop", 1280, 900], ["phone", 390, 844]]) {
      await page.setViewportSize({ width, height });
      await views.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(OUT, `${name}-${tag}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  await expect(views).toContainText("4 reviewed questions ready, 2 tried.");
  const parts = views.getByRole("region", { name: "Coverage by part" });
  await expect(parts.getByRole("row", { name: /Choice/ })).toContainText("4");
  await expect(parts.getByRole("row", { name: /Choice/ }).locator('[data-label="Reviewed"]')).toHaveText("3");
  await expect(parts.getByRole("row", { name: /Oral/ })).toContainText("Unknown");
  await expect(views).toContainText("Remainders without the big number");
  await expect(views).not.toContainText("foreign");
  await shoot("coverage");
  pass("Coverage counts reviewed questions against each part's needed count, by guide section, and shows unknown parts as Unknown");

  await views.getByRole("tab", { name: "Items" }).click();
  await expect(views.getByRole("status")).toContainText("Questions 1–5 of 5");
  await views.getByLabel("Guide filter").selectOption("linked");
  await expect(views.getByRole("status")).toContainText("Questions 1–2 of 2");
  await shoot("items-linked");
  await views.getByLabel("Guide filter").selectOption("any");
  await views.getByLabel("Status filter").selectOption("disputed");
  await expect(views.getByRole("status")).toContainText("Questions 1–1 of 1");
  await views.getByLabel("Status filter").selectOption("any");
  await shoot("items");
  pass("Items lists only the profile's course questions and filters by guide link and status");

  await views.getByRole("tab", { name: "Evidence" }).click();
  await expect(views).toContainText("2 of 5 questions tried. 2 correct of 3 attempts.");
  const byQuestion = views.getByRole("region", { name: "Evidence by question" });
  await expect(byQuestion.getByRole("row", { name: /prompt g1/ }).locator('[data-label="Correct of attempts"]')).toHaveText("1 of 2");
  await expect(byQuestion.getByRole("row", { name: /prompt g1/ }).locator('[data-label="Latest result"]')).toContainText("Correct");
  await expect(views).not.toContainText(/ready to pass|likely to pass|\d+% ready/i);
  await shoot("evidence");
  pass("Evidence shows raw attempts per part and per question with the latest result and no readiness estimate");

  await page.getByLabel("Exam profile").selectOption("emt");
  await expect(page.getByRole("tab", { name: "Coverage", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "SYNTHETIC final views" })).toHaveCount(0);
  pass("Choosing the EMT profile restores its own Coverage, Items and Evidence tabs and hides the generic views");

  assert.deepEqual(errors, []);
  console.log(`Profile views proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
