// Run after npm run build. SG5 short answer with a model answer and a checklist: a synthetic
// political science guide is imported through the guide file input, an answer is typed, the model
// answer is revealed, two of three required parts are ticked and the learner marks themselves; the
// page reloads and the answer, ticks and attempt persist; a backup (envelope 11) made from the same
// kind of guide restores them in a fresh profile. Synthetic data only. Port 5237 by default (never
// 5173, 5192, 5195). Output: work/proof-output/model-answer/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_MODEL_PORT || 5237);
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/model-answer");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/model-proof-"));
const checks = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const ANSWER = "Judicial review is the power of courts to void laws that break the constitution. It comes from Marbury v. Madison.";
const sheet = (id) => ({
  schema: "lumen-study-sheet-2",
  id,
  title: "SYNTHETIC political science short answers",
  source: { label: "SYNTHETIC review sheet" },
  styles: [{ id: "s1", name: "Short answers", lesson: { idea: "A good short answer names the idea and its source.", spot: "Look for what, where and why.", move: "Write first, then compare.", why: "Comparing a written answer finds gaps rereading hides.", trap: "Recognising a model answer is not writing one." } }],
  questions: [{
    id: "M1",
    style: "s1",
    prompt: "In two sentences, explain judicial review.",
    steps: ["Define it in one clause.", "Name the case that established it."],
    teach: "Say what it is, then where it comes from.",
    ref: { label: "M1" },
    modelAnswer: {
      text: "SYNTHETIC model: Judicial review is the power of courts to strike down laws that conflict with the constitution.\n\nThe Court claimed the power in Marbury v. Madison, which limits what legislatures may do.",
      checklist: ["Names judicial review", "Cites a case such as Marbury", "States the constitutional limit on legislatures"],
    },
  }],
});

async function backupFixture() {
  const bundled = await build({ stdin: { sourcefile: "model-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { importGuide, saveProgress, answerKey, modelKey, recordAttempt, itemView, policyFor, progressFor } from './src/guide';
    import { exportBackup } from './src/backup';
    let w = importGuide(blank(), ${JSON.stringify(sheet("restored-short-answer"))} as any, { now: 1 }).workspace;
    const g = w.guides[0];
    w = saveProgress(w, g, () => ({ widgets: { [answerKey(g.current + '/M1')]: [${JSON.stringify(ANSWER)}], [modelKey(g.current + '/M1')]: ['shown', 't:0', 't:2'] } }), 2);
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g));
    w = recordAttempt(w, g, g.current, view, { part: 'self', response: ['Names judicial review', 'States the constitutional limit on legislatures'], correct: false, mark: 'self', now: 3 });
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const sheetPath = join(tmp, "synthetic-short-answer.sheet.json");
  await writeFile(sheetPath, JSON.stringify(sheet("synthetic-short-answer")));
  const backup = join(tmp, "synthetic-short-answer.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await backupFixture()).arrayBuffer()));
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
  const saved = async (page) => { await page.waitForTimeout(500); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  const TITLE = "SYNTHETIC political science short answers";
  const openGuide = async (page) => {
    await openSidebarPage(page, "Study guides");
    await page.locator(".guide-list").getByRole("button", { name: new RegExp(TITLE) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    // SG6 folds a section that was answered correctly; opening it is part of returning to the guide.
    const fold = page.getByRole("button", { name: "Show section: Short answers" });
    if (await fold.count()) await fold.click();
  };
  const card = (page) => page.locator("#guide-item-M1");

  // A. Import, write, reveal, tick two of three, self-mark, reload.
  let page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Study guides");
  await page.getByLabel("Guide file").setInputFiles(sheetPath);
  await page.getByRole("button", { name: "Import study guide" }).click();
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "' + TITLE);
  await saved(page);
  await expect(card(page).getByLabel("Your answer to M1")).toBeVisible();
  await expect(card(page).getByText("SYNTHETIC model")).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Reveal model answer for M1" })).toBeVisible();
  await expect(card(page).getByText("Mark yourself")).toHaveCount(0);
  // The live region is in the page, empty, before the reveal.
  await expect(card(page).getByRole("status").filter({ hasText: /^$/ }).first()).toBeAttached();
  assert.equal(await card(page).locator(".guide-model-status").evaluate((e) => e.textContent), "", "status region is mounted empty");
  await page.screenshot({ path: join(OUT, "desktop-1-write.png"), fullPage: true });
  pass("an imported guide offers a text box and no model answer, checklist or mark before the reveal");

  await card(page).getByLabel("Your answer to M1").fill(ANSWER);
  await card(page).getByRole("button", { name: "Reveal model answer for M1" }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByText("SYNTHETIC model: Judicial review")).toBeVisible();
  await expect(card(page).getByRole("group", { name: "Model answer for M1" })).toBeFocused();
  await expect(card(page).getByRole("checkbox")).toHaveCount(3);
  assert.ok((await card(page).locator(".guide-model-part").first().evaluate((e) => e.getBoundingClientRect().height)) >= 24, "checklist row is at least 24px high");
  pass("revealing with the keyboard shows the model answer and the three required parts and moves focus to them");

  const boxes = card(page).getByRole("checkbox");
  await boxes.nth(0).focus();
  await page.keyboard.press("Space");
  await boxes.nth(1).check();
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(boxes.nth(2)).not.toBeChecked();
  await expect(card(page).getByRole("status").filter({ hasText: "required parts ticked" })).toHaveText(/2 of 3 required parts ticked\. Suggestion: I missed it\. The mark is yours\./);
  await expect(card(page).getByText(/No attempts yet/)).toBeVisible();
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-2-ticked.png"), fullPage: true });
  pass("ticking two parts with the keyboard and mouse only suggests a mark and records no attempt");

  // The learner overrules the suggestion: the recorded mark is theirs.
  await card(page).getByRole("button", { name: "I had it for M1" }).click();
  await expect(card(page).getByText(/1 attempt on this revision · last correct \(self-marked/)).toBeVisible();
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-3-marked.png"), fullPage: true });
  pass("the learner's own mark is recorded as a self-marked attempt, not the suggestion");

  await page.reload();
  await saved(page);
  await openGuide(page);
  await expect(card(page).getByLabel("Your answer to M1")).toHaveValue(ANSWER);
  await expect(card(page).getByText("SYNTHETIC model: Judicial review")).toBeVisible();
  await expect(card(page).getByRole("checkbox").nth(0)).toBeChecked();
  await expect(card(page).getByRole("checkbox").nth(1)).toBeChecked();
  await expect(card(page).getByRole("checkbox").nth(2)).not.toBeChecked();
  await expect(card(page).getByText(/1 attempt on this revision · last correct \(self-marked/)).toBeVisible();
  pass("after reload the typed answer, the reveal, the two ticks and the attempt persist");

  // A later honest miss feeds Weak spots through the same path.
  await expect(page.getByRole("button", { name: /^Weak spots \(/ })).toHaveText("Weak spots (0)");
  await card(page).getByRole("button", { name: "I missed it for M1, suggested" }).click();
  await expect(card(page).getByText(/2 attempts on this revision · last missed \(self-marked/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Weak spots \(/ })).toHaveText("Weak spots (1)");
  await saved(page);
  pass("a later self-marked miss counts in Weak spots");

  // Long answers are capped with a visible counter.
  await card(page).getByLabel("Your answer to M1").fill("x".repeat(2500));
  await expect(card(page).getByText("2000 of 2000 characters.")).toBeVisible();
  await card(page).getByLabel("Your answer to M1").fill(ANSWER);
  await card(page).getByLabel("Your answer to M1").blur();
  await saved(page);
  pass("the answer box stops at 2000 characters and says so");
  await page.context().close();

  // B. Restore an envelope 11 backup in a fresh profile.
  page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  await expect(card(page).getByLabel("Your answer to M1")).toHaveValue(ANSWER);
  await expect(card(page).getByText("SYNTHETIC model: Judicial review")).toBeVisible();
  await expect(card(page).getByRole("checkbox").nth(0)).toBeChecked();
  await expect(card(page).getByRole("checkbox").nth(1)).not.toBeChecked();
  await expect(card(page).getByRole("checkbox").nth(2)).toBeChecked();
  await expect(card(page).getByText(/1 attempt on this revision · last missed \(self-marked/)).toBeVisible();
  pass("a backup restore into an empty profile brings back the answer, the reveal, the ticks and the attempt");
  await page.context().close();

  // C. Phone capture.
  page = await open({ width: 390, height: 844 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  await card(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, "phone-restored.png"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, "page scrolls sideways by " + overflow);
  pass("on a 390px phone the page does not scroll sideways");
  await page.context().close();

  assert.deepEqual(errors, []);
  console.log(`Model answer proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
