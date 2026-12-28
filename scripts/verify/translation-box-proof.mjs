// Run after npm run build. SG5 translation box: a synthetic Mandarin translation drill is
// imported through the guide file input; a translation that misses one required pattern is typed
// and checked (found or not found per label), fixed and checked again, the model translation is
// revealed with the keyboard and the learner marks themselves; the page reloads and the text, the
// check, the reveal and the attempt persist; a backup (envelope 11) restores them in a fresh
// profile. Also asserts that typed text is normal weight in both this box and the model-answer
// box. Synthetic data only. Port 5238 by default (never 5173, 5192, 5195). Output:
// work/proof-output/translation-box/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_TRANSLATION_PORT || 5238);
assert.ok(![5173, 5192, 5195].includes(port), "port is reserved");
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/translation-box");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/translation-proof-"));
const checks = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const MISSING = "我放好了。";
const FIXED = "我 把 书 放 好 了。";
const sheet = (id) => ({
  schema: "lumen-study-sheet-2",
  id,
  title: "SYNTHETIC Mandarin translation drill",
  source: { label: "SYNTHETIC review sheet" },
  styles: [
    { id: "s1", name: "Translation", lesson: { idea: "A pattern is the shape a sentence must have.", spot: "Look for the object that is moved or handled.", move: "Write first, then check the pattern.", why: "Producing the shape beats recognising it.", trap: "Right words in the wrong order." } },
    { id: "s2", name: "Short answers", lesson: { idea: "Name the idea.", spot: "What, where, why.", move: "Write, then compare.", why: "Comparing finds gaps.", trap: "Recognising is not writing." } },
  ],
  questions: [
    {
      id: "T1",
      style: "s1",
      prompt: "Translate into Mandarin using the 把 pattern.",
      steps: ["Find the object, the book.", "Put 把 and the object before the verb."],
      teach: "把 moves the object before the verb and the verb needs a result.",
      ref: { label: "T1" },
      translation: {
        source: "SYNTHETIC: I put the book away.",
        from: "en",
        to: "zh",
        required: [
          { label: "Uses 把 + object + verb", pattern: ["把", "放"] },
          { label: "Marks the result with 了", pattern: ["了"] },
        ],
        model: "SYNTHETIC 我把书放好了。",
      },
    },
    {
      id: "M1",
      style: "s2",
      prompt: "In one sentence, say what 把 does.",
      steps: ["Say what it moves.", "Say where."],
      teach: "It moves the object before the verb.",
      ref: { label: "M1" },
      modelAnswer: { text: "SYNTHETIC model: 把 moves the object before the verb.", checklist: ["Names the object", "Names the verb"] },
    },
  ],
});

async function backupFixture() {
  const bundled = await build({ stdin: { sourcefile: "translation-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { importGuide, saveProgress, writeAnswer, translationKey, translationStateKey, checkTranslationState, revealTranslation, recordAttempt, itemView, policyFor, progressFor, TRANSLATION_MAX } from './src/guide';
    import { exportBackup } from './src/backup';
    const sheet = ${JSON.stringify(sheet("restored-translation"))} as any;
    let w = importGuide(blank(), sheet, { now: 1 }).workspace;
    const g = w.guides[0];
    const box = sheet.questions[0].translation;
    const text = ${JSON.stringify(FIXED)};
    w = saveProgress(w, g, () => ({ widgets: { [translationKey(g.current + '/T1')]: writeAnswer(text, TRANSLATION_MAX), [translationStateKey(g.current + '/T1')]: revealTranslation(box, checkTranslationState(box, [], text)) } }), 2);
    const view = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g));
    w = recordAttempt(w, g, g.current, view, { part: 'self', response: ['Found: Uses 把 + object + verb', 'Found: Marks the result with 了'], correct: false, mark: 'self', now: 3 });
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const sheetPath = join(tmp, "synthetic-translation.sheet.json");
  await writeFile(sheetPath, JSON.stringify(sheet("synthetic-translation")));
  const backup = join(tmp, "synthetic-translation.lumen.zip");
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
  const TITLE = "SYNTHETIC Mandarin translation drill";
  const openGuide = async (page) => {
    await openSidebarPage(page, "Study guides");
    await page.locator(".guide-list").getByRole("button", { name: new RegExp(TITLE) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    // SG6 folds a section that was answered correctly; opening it is part of returning to the guide.
    for (const fold of await page.getByRole("button", { name: /^Show section:/ }).all()) await fold.click();
  };
  const card = (page) => page.locator("#guide-item-T1");
  const box = (page) => card(page).getByLabel("Your translation of T1");
  const status = (page) => card(page).getByRole("status").filter({ hasText: /required patterns found|changed since/ });

  // A. Import, type a translation missing one pattern, check, fix, check, reveal, mark, reload.
  let page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Study guides");
  await page.getByLabel("Guide file").setInputFiles(sheetPath);
  await page.getByRole("button", { name: "Import study guide" }).click();
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "' + TITLE);
  await saved(page);
  await expect(card(page).getByText("SYNTHETIC: I put the book away.")).toBeVisible();
  await expect(card(page).locator('[lang="en"]').first()).toBeVisible();
  await expect(box(page)).toHaveAttribute("lang", "zh");
  await expect(card(page).getByText("Uses 把 + object + verb")).toBeVisible();
  await expect(card(page).getByText("SYNTHETIC 我把书放好了")).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Reveal model translation for T1" })).toBeVisible();
  await expect(card(page).getByText("Mark yourself")).toHaveCount(0);
  await expect(card(page).getByText("Not found")).toHaveCount(0);
  await page.screenshot({ path: join(OUT, "desktop-1-write.png"), fullPage: true });
  pass("an imported guide offers the source, the required labels and a text box, with no model, result or mark before the check");

  await box(page).fill(MISSING);
  await expect(card(page).getByText("5 of 1000 characters.")).toBeVisible();
  await card(page).getByRole("button", { name: "Check pattern for T1" }).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(/1 of 2 required patterns found\. Suggestion: I missed it\. Lumen checks the pattern, not the meaning\. The mark is yours\./);
  await expect(card(page).locator("li").filter({ hasText: "Uses 把 + object + verb" })).toContainText("Not found");
  await expect(card(page).locator("li").filter({ hasText: "Marks the result with 了" })).toContainText("Found");
  await expect(card(page).locator("li").filter({ hasText: "Marks the result with 了" })).not.toContainText("Not found");
  await expect(card(page).getByText(/No attempts yet/)).toBeVisible();
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-2-missing-pattern.png"), fullPage: true });
  pass("checking with the keyboard shows found or not found per label, only suggests a mark and records no attempt");

  await box(page).fill(FIXED);
  await expect(status(page)).toHaveText(/changed since the last check/);
  await expect(card(page).getByText("Not found")).toHaveCount(0);
  await card(page).getByRole("button", { name: "Check pattern for T1" }).click();
  await expect(status(page)).toHaveText(/2 of 2 required patterns found\. Suggestion: I had it\./);
  await expect(card(page).getByText("Not found")).toHaveCount(0);
  pass("an edit marks the old result stale and a second check finds both patterns in text with spaces");

  await card(page).getByRole("button", { name: "Reveal model translation for T1" }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByText("SYNTHETIC 我把书放好了。")).toBeVisible();
  await expect(card(page).getByRole("group", { name: "Model translation for T1" })).toBeFocused();
  await expect(card(page).getByText("SYNTHETIC 我把书放好了。")).toHaveAttribute("lang", "zh");
  await expect(box(page)).toHaveValue(FIXED);
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-3-revealed.png"), fullPage: true });
  pass("revealing with the keyboard shows the model translation, keeps the typed text and the check, and moves focus to the model");

  // Typed text is normal weight in both boxes.
  const weight = (l) => l.evaluate((el) => getComputedStyle(el).fontWeight);
  assert.equal(await weight(box(page)), "400");
  const other = page.locator("#guide-item-M1").getByLabel("Your answer to M1");
  await expect(other).toBeVisible();
  assert.equal(await weight(other), "400");
  pass("typed text is normal weight (400) in the translation box and the model-answer box");

  // The learner overrules a suggestion: the recorded mark is theirs.
  await card(page).getByRole("button", { name: "I missed it for T1" }).click();
  await expect(card(page).getByText(/1 attempt on this revision · last missed \(self-marked/)).toBeVisible();
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-4-marked.png"), fullPage: true });
  pass("the learner's own mark is recorded as a self-marked attempt, not the suggestion");

  await page.reload();
  await saved(page);
  await openGuide(page);
  await expect(box(page)).toHaveValue(FIXED);
  await expect(status(page)).toHaveText(/2 of 2 required patterns found/);
  await expect(card(page).getByText("SYNTHETIC 我把书放好了。")).toBeVisible();
  await expect(card(page).getByText(/1 attempt on this revision · last missed \(self-marked/)).toBeVisible();
  pass("after reload the typed text, the current check, the reveal and the attempt persist");

  await card(page).getByRole("button", { name: "I had it for T1, suggested" }).click();
  await expect(card(page).getByText(/2 attempts on this revision · last correct \(self-marked/)).toBeVisible();
  await saved(page);
  pass("a later self-marked hit is recorded through the same path");

  // Long text is capped with a visible counter.
  await box(page).fill("把".repeat(1500));
  await expect(card(page).getByText("1000 of 1000 characters.")).toBeVisible();
  await box(page).fill(FIXED);
  await box(page).blur();
  await saved(page);
  pass("the translation box stops at 1000 characters and says so");
  await page.context().close();

  // B. Restore an envelope 11 backup in a fresh profile.
  page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  await expect(box(page)).toHaveValue(FIXED);
  await expect(status(page)).toHaveText(/2 of 2 required patterns found/);
  await expect(card(page).getByText("SYNTHETIC 我把书放好了。")).toBeVisible();
  await expect(card(page).getByText(/1 attempt on this revision · last missed \(self-marked/)).toBeVisible();
  pass("a backup restore into an empty profile brings back the text, the check, the reveal and the attempt");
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
  console.log(`Translation box proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
  await rm(tmp, { recursive: true, force: true });
}
