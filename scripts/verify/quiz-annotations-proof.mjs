// Run after npm run build: node scripts/verify/quiz-annotations-proof.mjs
// Uses the standard synthetic extras fixture, a dedicated preview port and fresh
// Chrome contexts. Marking is exercised through keyboard selection, never a mouse range.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = Number(process.env.LUMEN_ANNOTATIONS_PORT || 5204);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/quiz-annotations-proof-"));
let fixture = resolve("work/emt-proof/extras-synthetic.lumen.zip");
try { await access(fixture); } catch {
  const fixtureDirectory = join(output, "fixtures");
  const generated = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/emt-proof-fixture.test.ts"], {
    env: { ...process.env, EMT_PROOF_OUT: fixtureDirectory }, stdio: "inherit", windowsHide: true,
  });
  assert.equal(generated.status, 0, "Synthetic fixture generation failed.");
  fixture = join(fixtureDirectory, "extras-synthetic.lumen.zip");
}

const questionId = "ex-case-1";
const questionPrompt = "SYNTHETIC case question one: which is right?";
const highlightQuote = "SYNTHETIC case question one";
const underlineQuote = "case question one: which is right";
const repeatedQuote = "SYNTHETIC";
const checks = [], errors = [];
let server, browser, page;
const report = { origin, output, fixture, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };

async function saved(target) {
  await expect(target.locator(".save-bar")).toContainText("Saved on this device");
}
async function snapshot(target) {
  await saved(target);
  return target.evaluate("(async () => {" + snapshotScript + "})()");
}
async function fresh() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const target = await context.newPage();
  target.setDefaultTimeout(10000);
  target.on("pageerror", (error) => errors.push(error.message));
  await target.goto(origin);
  await saved(target);
  return { context, page: target };
}
async function restore(target, file) {
  await openSidebarPage(target, "Settings & backup");
  await target.locator("input[type=file]").setInputFiles(file);
  await target.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await expect(target.getByText(/Backup imported into your workspace/)).toBeVisible();
  await saved(target);
}
// Tab through the actual focus order instead of assigning focus to an otherwise
// unreachable control. The upper bound makes a broken keyboard path fail clearly.
async function tabTo(target, locator) {
  await expect(locator).toHaveCount(1);
  for (let i = 0; i < 140; i++) {
    if (await locator.evaluate((element) => element === document.activeElement)) return;
    await target.keyboard.press("Tab");
  }
  throw Error(`Control was not reachable with Tab: ${await locator.evaluate((element) => element.outerHTML.slice(0, 400))}`);
}
async function activate(target, locator) {
  await tabTo(target, locator);
  await target.keyboard.press("Enter");
}
async function selectByKeyboard(target, quote, occurrence = 0) {
  const selector = target.getByText("Select passage with keyboard", { exact: true });
  const field = target.getByRole("textbox", { name: "Question text for marking", exact: true });
  if (!await field.isVisible()) await activate(target, selector);
  await tabTo(target, field);
  await expect(field).toHaveAttribute("readonly", "");
  const text = await field.inputValue();
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) offset = text.indexOf(quote, offset + 1);
  assert.ok(offset >= 0 && offset <= 1200, `Quote not available in the bounded keyboard stem: ${quote}`);
  await target.keyboard.press("Control+Home");
  for (let i = 0; i < offset; i++) await target.keyboard.press("ArrowRight");
  await target.keyboard.down("Shift");
  for (let i = 0; i < quote.length; i++) await target.keyboard.press("ArrowRight");
  await target.keyboard.up("Shift");
  assert.equal(await field.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd)), quote);
  return offset;
}
async function ranges(target) {
  return target.evaluate(() => {
    if (!CSS.highlights) throw Error("This Chrome build has no CSS Custom Highlight registry.");
    const prompt = document.querySelector(".quiz-prompt");
    const marks = (name) => Array.from(CSS.highlights.get(name) || [], (range) => ({
      text: range.toString(),
      start: (() => { const prefix = document.createRange(); prefix.selectNodeContents(prompt); prefix.setEnd(range.startContainer, range.startOffset); return prefix.toString().replace(/\s+/g, " ").trimStart().length; })(),
      rectangles: Array.from(range.getClientRects(), ({ x, y, width, height }) => ({ x, y, width, height })),
    }));
    const highlight = marks("quiz-mark"), underline = marks("quiz-underline");
    const overlap = highlight.some((h) => h.rectangles.some((a) => underline.some((u) => u.rectangles.some((b) =>
      Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)))));
    return {
      highlight, underline, overlap,
      highlightBackground: getComputedStyle(prompt, "::highlight(quiz-mark)").backgroundColor,
      underlineDecoration: getComputedStyle(prompt, "::highlight(quiz-underline)").textDecorationLine,
    };
  });
}
function withoutAnnotations(run) {
  const { highlights, underlines, markOffsets, ...rest } = run;
  return rest;
}
function runIn(state, id) {
  const found = state.workspace.assessmentRuns.find((run) => run.id === id);
  assert.ok(found, `Saved run ${id} missing.`);
  return found;
}

try {
  // Refuse an occupied port rather than accidentally driving another proof's app.
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    stdio: "ignore", windowsHide: true,
  });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(`Preview exited before becoming ready on port ${port}.`);
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.equal(ready, true, "Dedicated preview did not start.");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  let session = await fresh();
  page = session.page;
  await restore(page, fixture);
  await openSidebarPage(page, "Question collections");
  await page.getByRole("button", { name: /^Extras \(synthetic\)/ }).last().click();
  await page.getByText("Choose a subset (empty = all)", { exact: true }).click();
  await page.getByRole("checkbox", { name: questionPrompt, exact: true }).check();
  await page.getByLabel("Shuffle questions", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Start test (1)", exact: true }).click();
  await expect(page.locator(".quiz-prompt")).toContainText(questionPrompt);
  const before = await snapshot(page);
  const runId = before.workspace.assessmentRuns.at(-1).id;
  await selectByKeyboard(page, highlightQuote);
  await activate(page, page.getByRole("button", { name: "Highlight selected text", exact: true }));
  await expect(page.getByRole("button", { name: `Remove highlight: ${highlightQuote}`, exact: true })).toBeVisible();
  await selectByKeyboard(page, underlineQuote);
  await activate(page, page.getByRole("button", { name: "Underline selected text", exact: true }));
  await expect(page.getByRole("button", { name: `Remove underline: ${underlineQuote}`, exact: true })).toBeVisible();
  await expect.poll(async () => (await ranges(page)).highlight.map((mark) => mark.text)).toEqual([highlightQuote]);
  await expect.poll(async () => (await ranges(page)).underline.map((mark) => mark.text)).toEqual([underlineQuote]);
  const overlap = await ranges(page);
  assert.equal(overlap.overlap, true, "Highlight and underline ranges must overlap visibly in the rendered stem.");
  assert.notEqual(overlap.highlightBackground, "rgba(0, 0, 0, 0)");
  assert.match(overlap.underlineDecoration, /underline/);
  await page.screenshot({ path: join(output, "overlapping-annotations.png"), fullPage: true });
  const annotated = await snapshot(page);
  assert.deepEqual(withoutAnnotations(runIn(annotated, runId)), withoutAnnotations(runIn(before, runId)));
  assert.deepEqual(annotated.workspace.questionAttempts, before.workspace.questionAttempts);
  pass("keyboard-only passage selection creates overlapping highlight and underline with distinct rendered CSS ranges and no grading mutation");

  const secondOffset = await selectByKeyboard(page, repeatedQuote, 1);
  await activate(page, page.getByRole("button", { name: "Underline selected text", exact: true }));
  await expect.poll(async () => (await ranges(page)).underline.filter((mark) => mark.text === repeatedQuote).map((mark) => mark.start)).toEqual([secondOffset]);

  await expect.poll(async () => runIn(await snapshot(page), runId).markOffsets?.[questionId]?.underlines
    ?.some(mark => mark.text === repeatedQuote && mark.start === secondOffset)).toBe(true);
  await page.reload();
  await saved(page);
  await expect(page.locator(".quiz-prompt")).toContainText(questionPrompt);
  await expect.poll(async () => (await ranges(page)).highlight.map((mark) => mark.text)).toEqual([highlightQuote]);
  await expect.poll(async () => (await ranges(page)).underline.map((mark) => mark.text).sort()).toEqual([underlineQuote, repeatedQuote].sort());
  await expect.poll(async () => (await ranges(page)).underline.filter((mark) => mark.text === repeatedQuote).map((mark) => mark.start)).toEqual([secondOffset]);
  const reloaded = await snapshot(page);
  assert.deepEqual(runIn(reloaded, runId).highlights?.[questionId], [highlightQuote]);
  assert.deepEqual(runIn(reloaded, runId).underlines?.[questionId], [underlineQuote, repeatedQuote]);
  assert.ok(runIn(reloaded, runId).markOffsets?.[questionId]?.underlines.some((mark) => mark.text === repeatedQuote && mark.start === secondOffset));
  pass("both annotation kinds survive reload and are redrawn on the resumed question");

  const firstOffset = await selectByKeyboard(page, repeatedQuote, 0);
  assert.ok(firstOffset < secondOffset);
  await activate(page, page.getByRole("button", { name: "Underline selected text", exact: true }));
  await expect.poll(async () => (await ranges(page)).underline.filter((mark) => mark.text === repeatedQuote).map((mark) => mark.start).sort((a, b) => a - b)).toEqual([firstOffset, secondOffset]);
  await activate(page, page.getByRole("button", { name: `Remove underline: ${repeatedQuote} (position ${firstOffset + 1})`, exact: true }));
  await expect.poll(async () => (await ranges(page)).underline.filter((mark) => mark.text === repeatedQuote).map((mark) => mark.start)).toEqual([secondOffset]);
  const positioned = await snapshot(page);
  assert.deepEqual(runIn(positioned, runId).markOffsets[questionId].underlines.filter((mark) => mark.text === repeatedQuote).map((mark) => mark.start), [secondOffset]);
  pass("second-occurrence underline retains its exact rendered offset after reload and removing the first occurrence leaves the second intact");

  await activate(page, page.getByRole("button", { name: `Remove highlight: ${highlightQuote}`, exact: true }));
  await expect(page.getByRole("button", { name: `Remove highlight: ${highlightQuote}`, exact: true })).toHaveCount(0);
  await expect.poll(async () => (await ranges(page)).highlight.length).toBe(0);
  await expect.poll(async () => (await ranges(page)).underline.map((mark) => mark.text).sort()).toEqual([underlineQuote, repeatedQuote].sort());
  const removed = await snapshot(page);
  assert.deepEqual(runIn(removed, runId).highlights?.[questionId] || [], []);
  assert.deepEqual(runIn(removed, runId).underlines?.[questionId], [underlineQuote, repeatedQuote]);
  assert.deepEqual(withoutAnnotations(runIn(removed, runId)), withoutAnnotations(runIn(before, runId)));
  pass("removing a highlight preserves the overlapping underline, saved responses and scoring state");

  await tabTo(page, page.getByRole("radio", { name: "Synthetic A ex-case-1", exact: true }));
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Synthetic B ex-case-1", exact: true })).toBeChecked();
  await activate(page, page.getByRole("button", { name: "Review and submit", exact: true }));
  await expect(page.getByRole("heading", { name: "Review before you submit", exact: true })).toBeVisible();
  await activate(page, page.getByRole("button", { name: "Submit exam", exact: true }));
  await expect(page.getByRole("heading", { name: "1 of 1 correct", exact: true })).toBeVisible();
  const graded = await snapshot(page);
  const result = runIn(graded, runId);
  assert.equal(result.score, 1);
  assert.equal(result.denominator, 1);
  assert.equal(graded.workspace.questionAttempts.find((attempt) => attempt.runId === runId).assistance, "none");
  assert.deepEqual(result.underlines?.[questionId], [underlineQuote, repeatedQuote]);
  pass("the annotated test grades the authored answer as 1/1 independent, with the underline retained");

  await openSidebarPage(page, "Settings & backup");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download complete backup", exact: true }).click();
  const backup = join(output, "saved-underline.lumen.zip");
  await (await downloadPromise).saveAs(backup);
  await session.context.close();
  session = await fresh();
  page = session.page;
  await restore(page, backup);
  await expect.poll(async () => (await snapshot(page)).workspace.assessmentRuns?.some(run => run.id === runId)).toBe(true);
  const restored = await snapshot(page);
  assert.deepEqual(runIn(restored, runId), result);
  assert.deepEqual(restored.workspace.questionAttempts, graded.workspace.questionAttempts);
  await page.goto(`${origin}/#page=quiz&run=${encodeURIComponent(runId)}`);
  await expect(page.getByRole("heading", { name: "1 of 1 correct", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await page.getByRole("combobox", { name: "Result review filter", exact: true }).selectOption("marked");
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  assert.deepEqual((await page.locator(".quiz-review u").allTextContents()).sort(), [underlineQuote, repeatedQuote].sort());
  assert.equal(await page.locator(".quiz-review u").evaluateAll((elements) => elements.every((element) => getComputedStyle(element).textDecorationLine.includes("underline"))), true);
  await page.screenshot({ path: join(output, "restored-underline-review.png"), fullPage: true });
  pass("a fresh-profile backup restore keeps the saved underline, its visible answer-review rendering and exact scoring history");
  assert.deepEqual(errors, []);
  report.result = "passed";
  report.renderedOverlap = overlap;
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, "failure.png"), fullPage: true }).catch(() => {});
    report.page = await page.evaluate(() => ({ hash: location.hash, text: document.body.innerText.slice(0, 4000) })).catch(String);
  }
  throw error;
} finally {
  await browser?.close().catch((error) => { report.cleanupError = error.message; });
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  if (report.cleanupError) report.result = "failed";
  report.finished = new Date().toISOString();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
  if (report.cleanupError) throw Error(`Browser cleanup failed: ${report.cleanupError}`);
}
