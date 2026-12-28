// Run after npm run build. SG5 code reading: a synthetic guide with a short Python loop is
// imported through the guide file input. Predict the output: a wrong prediction is checked
// (no expected output, line number or key in the page), the answer is shown (first differing
// line), the text is fixed and checked. Trace table: one wrong cell is checked, fixed and checked.
// The page reloads and the text, reveal, cells and attempts persist; a backup (envelope 11)
// restores them in a fresh profile. Phone captures prove the code block and the trace table scroll
// inside their own boxes while the page does not. Nothing is ever run: the keys are the guide's.
// Synthetic data only. Port 5239 by default (never 5173, 5192, 5195). Output:
// work/proof-output/code-reading/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_CODE_READING_PORT || 5239);
assert.ok(![5173, 5192, 5195].includes(port), "port is reserved");
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/code-reading");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/code-reading-proof-"));
const checks = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const WRONG = "1 1\n2 4\n3 6";
const RIGHT = "1 1\r\n2 3\r\n3 6  \r\n";
const CODE = [
  "# SYNTHETIC loop. This comment line is deliberately wider than a phone screen so the block has to scroll sideways inside itself.",
  "total = 0",
  "for i in range(1, 4):",
  "    total += i",
  "    print(i, total)",
].join("\n");
const HEAD = ["Step", "i", "total", ...Array.from({ length: 8 }, (_, k) => "extra" + (k + 1)), "check"];
const TRACE = {
  head: HEAD,
  rows: [1, 2, 3].map((n) => [String(n), { ask: n }, { ask: (n * (n + 1)) / 2 }, ...Array.from({ length: 8 }, () => "0"), { ask: "ok" }]),
  caption: "SYNTHETIC trace of the loop. Extra columns are given.",
  key: "computed",
  trace: true,
};
const sheet = (id) => ({
  schema: "lumen-study-sheet-2",
  id,
  title: "SYNTHETIC code reading drill",
  source: { label: "SYNTHETIC review sheet" },
  styles: [{ id: "s1", name: "Reading code", lesson: { idea: "Run the loop in your head.", spot: "Find the variable that changes.", move: "Write each pass down.", why: "A trace beats a guess.", trap: "Stopping one pass early." } }],
  questions: [
    {
      id: "P1",
      style: "s1",
      prompt: "What does this program print?",
      steps: ["total starts at 0.", "Each pass adds i, then prints i and total."],
      teach: "Follow the loop one pass at a time.",
      ref: { label: "P1" },
      code: { language: "python", text: CODE },
      predict: { expected: "1 1\n2 3\n3 6\n", key: "computed" },
    },
    {
      id: "P2",
      style: "s1",
      prompt: "Fill the trace table for the same loop.",
      steps: ["One row per pass.", "i counts up, total adds i."],
      teach: "A trace table is the loop slowed down.",
      ref: { label: "P2" },
      code: { language: "python", text: CODE },
      table: TRACE,
    },
  ],
});

async function backupFixture() {
  const bundled = await build({ stdin: { sourcefile: "code-reading-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { importGuide, saveProgress, writeAnswer, predictKey, predictStateKey, checkPredictState, revealPredict, recordAttempt, itemView, policyFor, progressFor, tableRule, traceResponse } from './src/guide';
    import { PREDICT_MAX } from './src/study-sheet';
    import { exportBackup } from './src/backup';
    const sheet = ${JSON.stringify(sheet("restored-code"))} as any;
    let w = importGuide(blank(), sheet, { now: 1 }).workspace;
    const g = w.guides[0];
    const text = ${JSON.stringify(WRONG)};
    const k1 = g.current + '/P1', k2 = g.current + '/P2';
    const cells = ['1', '1', 'ok', '2', '3', 'ok', '3', '7', 'ok'];
    w = saveProgress(w, g, () => ({ widgets: { [predictKey(k1)]: writeAnswer(text, PREDICT_MAX), [predictStateKey(k1)]: revealPredict(checkPredictState([], text)), [k2]: cells } }), 2);
    const v1 = itemView(g, g.current, g.revisions[0].sheet.questions[0], policyFor(w, g), progressFor(w, g));
    w = recordAttempt(w, g, g.current, v1, { part: 'check', response: [text], correct: false, rule: 'predict-output-v1', mark: 'computed-key', now: 3 });
    const v2 = itemView(g, g.current, g.revisions[0].sheet.questions[1], policyFor(w, g), progressFor(w, g));
    w = recordAttempt(w, g, g.current, v2, { part: 'table', response: traceResponse(v2.table, cells), correct: false, rule: tableRule(v2.table), mark: 'computed-key', now: 4 });
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const sheetPath = join(tmp, "synthetic-code.sheet.json");
  await writeFile(sheetPath, JSON.stringify(sheet("synthetic-code")));
  const backup = join(tmp, "synthetic-code.lumen.zip");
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
  const TITLE = "SYNTHETIC code reading drill";
  const openGuide = async (page) => {
    await openSidebarPage(page, "Study guides");
    await page.locator(".guide-list").getByRole("button", { name: new RegExp(TITLE) }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    // SG6 folds a section that was answered correctly; opening it is part of returning to the guide.
    for (const fold of await page.getByRole("button", { name: /^Show section:/ }).all()) await fold.click();
  };
  const p1 = (page) => page.locator("#guide-item-P1");
  const p2 = (page) => page.locator("#guide-item-P2");
  const out = (page) => p1(page).getByLabel("Your predicted output for P1");
  const pstatus = (page) => p1(page).getByRole("status").filter({ hasText: /key|changed since/ });
  const cell = (page, label) => p2(page).getByLabel(label, { exact: true });
  const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // A. Import, predict wrong, check, show the answer, fix, check.
  let page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Study guides");
  await page.getByLabel("Guide file").setInputFiles(sheetPath);
  await page.getByRole("button", { name: "Import study guide" }).click();
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "' + TITLE);
  await saved(page);
  const region = p1(page).getByRole("region", { name: "Code for P1, python" });
  await expect(region).toBeVisible();
  await expect(p1(page).locator(".guide-code-lang")).toContainText("python");
  await expect(region).toContainText("for i in range(1, 4):");
  await expect(region).toHaveAttribute("tabindex", "0");
  assert.equal(await region.evaluate((el) => getComputedStyle(el).fontFamily.includes("monospace")), true, "code is monospace");
  await expect(p1(page).getByText("Expected output")).toHaveCount(0);
  await expect(p1(page).getByText("2 3")).toHaveCount(0);
  await expect(p1(page).getByRole("button", { name: "Check prediction for P1" })).toBeDisabled();
  await expect(p1(page).getByRole("button", { name: "Check prediction for P1" })).toHaveAccessibleDescription(/Type your output to turn on Check prediction/);
  await page.screenshot({ path: join(OUT, "desktop-1-predict.png"), fullPage: true });
  pass("an imported guide shows a read-only, focusable, named code block with its language, a predict box and no expected output");

  await out(page).fill(WRONG);
  await expect(p1(page).getByText("11 of 2000 characters.")).toBeVisible();
  await p1(page).getByRole("button", { name: "Check prediction for P1" }).focus();
  await page.keyboard.press("Enter");
  await expect(pstatus(page)).toHaveText(/Does not match the guide's key yet\. Edit and check again, or show the answer\./);
  await expect(p1(page).getByText(/1 attempt on this revision · last missed \(computed key from the guide, code not run/)).toBeVisible();
  await expect(p1(page).getByText("First difference")).toHaveCount(0);
  assert.ok(!(await p1(page).innerText()).includes("2 3\n"), "expected output leaked before the reveal");
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-2-predict-wrong.png"), fullPage: true });
  pass("a wrong prediction checked with the keyboard is a keyed miss labelled as the guide's key, and says nothing about where or what");

  await p1(page).getByRole("button", { name: "Show the answer for P1" }).focus();
  await page.keyboard.press("Enter");
  await expect(p1(page).getByRole("group", { name: "Expected output for P1" })).toBeFocused();
  await expect(p1(page).getByText("First difference: line 2.")).toBeVisible();
  await expect(p1(page).locator(".guide-predict-shown code").first()).toHaveText("2 3");
  await expect(p1(page).locator(".guide-predict-shown code").nth(1)).toHaveText("2 4");
  await expect(p1(page).getByRole("region", { name: "Expected output text for P1" })).toHaveText("1 1\n2 3\n3 6");
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-3-first-difference.png"), fullPage: true });
  pass("after asking, the expected output and the first differing line (line 2, expected 2 3, typed 2 4) appear and focus moves to them");

  await out(page).fill(RIGHT);
  await expect(pstatus(page)).toHaveText(/changed since the last check/);
  await p1(page).getByRole("button", { name: "Check prediction for P1" }).click();
  await expect(pstatus(page)).toHaveText(/Matches the guide's key\. Lumen compared your text with the key and did not run the code\./);
  await expect(p1(page).getByText("matches the expected output line by line")).toBeVisible();
  await expect(p1(page).getByText(/2 attempts on this revision · last correct \(computed key from the guide, code not run/)).toBeVisible();
  const weight = (l) => l.evaluate((el) => getComputedStyle(el).fontWeight);
  assert.equal(await weight(out(page)), "400");
  await saved(page);
  pass("fixing the text (CRLF and trailing spaces included) and checking again matches and records a second keyed attempt; typed text is normal weight");

  // Trace table.
  const traceCells = ["i at step 1", "total at step 1"];
  await expect(cell(page, "Value of i at Step 1, P2")).toBeVisible();
  await expect(p2(page).getByRole("region", { name: "Code for P2, python" })).toBeVisible();
  const fill = async (vals) => {
    for (const [label, v] of Object.entries(vals)) await cell(page, label).fill(v);
  };
  const good = {};
  for (const n of [1, 2, 3]) Object.assign(good, { [`Value of i at Step ${n}, P2`]: String(n), [`Value of total at Step ${n}, P2`]: String((n * (n + 1)) / 2), [`Value of check at Step ${n}, P2`]: "ok" });
  await fill({ ...good, "Value of total at Step 3, P2": "7" });
  await p2(page).getByRole("button", { name: "Check table for P2" }).click();
  await expect(p2(page).locator(".guide-table [role=status]")).toContainText("1 of 9 cells do not match yet");
  await expect(cell(page, "Value of total at Step 3, P2").locator("xpath=..")).toHaveClass(/guide-cell-miss/);
  await expect(p2(page).locator(".guide-table [role=status]")).toContainText("Not matching: Value of total at Step 3, P2.");
  await expect(cell(page, "Value of total at Step 3, P2")).toHaveAttribute("aria-invalid", "true");
  await expect(cell(page, "Value of i at Step 1, P2")).not.toHaveAttribute("aria-invalid", /.*/);
  await expect(cell(page, "Value of total at Step 3, P2").locator("xpath=..").locator(".guide-cell-mark")).toHaveText(/not yet/);
  assert.equal(await cell(page, "Value of total at Step 3, P2").evaluate((el) => getComputedStyle(el).borderTopStyle), "dashed", "a wrong cell has a dashed border, not only a colour");
  assert.equal(await cell(page, "Value of i at Step 1, P2").evaluate((el) => getComputedStyle(el).borderTopStyle), "solid");
  await expect(p2(page).getByText(/1 attempt on this revision · last missed \(computed key from the guide, code not run/)).toBeVisible();
  await page.screenshot({ path: join(OUT, "desktop-4-trace-wrong.png"), fullPage: true });
  await cell(page, "Value of total at Step 3, P2").fill("6");
  await cell(page, "Value of check at Step 1, P2").fill("OK");
  await p2(page).getByRole("button", { name: "Check table for P2" }).click();
  await expect(p2(page).locator(".guide-table [role=status]")).toContainText("1 of 9 cells do not match yet");
  await cell(page, "Value of check at Step 1, P2").fill("ok");
  await p2(page).getByRole("button", { name: "Check table for P2" }).click();
  await expect(p2(page).locator(".guide-table [role=status]")).toContainText("Every cell matches the key.");
  await saved(page);
  await page.screenshot({ path: join(OUT, "desktop-5-trace-right.png"), fullPage: true });
  pass("a trace table with one wrong cell marks that cell, a case-different cell is still wrong, and the fixed table matches; blanks carry labels like Value of total at Step 3");
  void traceCells;

  // Reload.
  await page.reload();
  await saved(page);
  await openGuide(page);
  await expect(out(page)).toHaveValue(RIGHT.replace(/\r/g, ""));
  await expect(p1(page).getByText("matches the expected output line by line")).toBeVisible();
  await expect(p1(page).getByText(/2 attempts on this revision · last correct/)).toBeVisible();
  await expect(cell(page, "Value of total at Step 3, P2")).toHaveValue("6");
  await expect(cell(page, "Value of check at Step 1, P2")).toHaveValue("ok");
  await expect(p2(page).getByText(/3 attempts on this revision · last correct/)).toBeVisible();
  pass("after reload the typed output, the reveal, the check, the trace cells and the attempts persist");
  await page.screenshot({ path: join(OUT, "desktop-6-reloaded.png"), fullPage: true });
  await page.context().close();

  // B. Restore an envelope 11 backup in a fresh profile.
  page = await open({ width: 1280, height: 900 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  await expect(out(page)).toHaveValue(WRONG);
  await expect(p1(page).getByText("First difference: line 2.")).toBeVisible();
  await expect(p1(page).getByText(/1 attempt on this revision · last missed \(computed key from the guide, code not run/)).toBeVisible();
  await expect(cell(page, "Value of total at Step 3, P2")).toHaveValue("7");
  await expect(p2(page).getByText(/1 attempt on this revision · last missed \(computed key from the guide, code not run/)).toBeVisible();
  pass("a backup restore into an empty profile brings back the code, the typed output, the reveal, the trace cells and the attempts");
  await page.screenshot({ path: join(OUT, "desktop-7-restored.png"), fullPage: true });
  await page.context().close();

  // C. Phone: the code block and the trace table scroll inside their boxes; the page does not.
  page = await open({ width: 390, height: 844 });
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  const box1 = await p1(page).getByRole("region", { name: "Code for P1, python" }).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  assert.ok(box1.scroll > box1.client + 20, `code block does not overflow its box (${box1.scroll} vs ${box1.client}), so the scroll check proves nothing`);
  await expect(p2(page).getByRole("region", { name: /\(P2\)$/ })).toHaveAttribute("tabindex", "0");
  assert.equal(await p2(page).locator(".guide-trace tbody th").first().evaluate((el) => getComputedStyle(el).position), "sticky", "trace row header is sticky");
  await expect(p2(page).locator(".guide-scroll-hint")).toBeVisible();
  const tw = await p2(page).locator(".quiz-table-wrap").evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  assert.ok(tw.scroll > tw.client + 100, `trace table does not overflow its wrapper (${tw.scroll} vs ${tw.client})`);
  assert.ok((await overflowX(page)) <= 1, "page scrolls sideways by " + (await overflowX(page)));
  await p1(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, "phone-1-predict.png"), fullPage: true });
  await p1(page).getByRole("region", { name: "Code for P1, python" }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(400);
  assert.ok((await p1(page).getByRole("region", { name: "Code for P1, python" }).evaluate((el) => el.scrollLeft)) > 0, "keyboard cannot scroll the code block");
  await p2(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, "phone-2-trace.png"), fullPage: true });
  assert.ok((await overflowX(page)) <= 1, "page scrolls sideways after the keyboard scroll");
  pass("on a 390px phone the code block and the trace table each scroll inside their own box, the code block by keyboard, and the page does not scroll sideways");
  await page.context().close();

  assert.deepEqual(errors, []);
  console.log(`Code reading proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
  await rm(tmp, { recursive: true, force: true });
}
