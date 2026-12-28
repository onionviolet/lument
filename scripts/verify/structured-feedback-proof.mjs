// Run after npm run build: node scripts/verify/structured-feedback-proof.mjs
// Authors a synthetic matrix in the normal UI; isolated browser/storage/port5217.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = 5217, origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/structured-feedback-proof-"));
const prompt = "SYNTHETIC: enter the two by two identity matrix.";
const explanation = "SYNTHETIC authored explanation: the diagonal entries are one and the other entries are zero.";
const sourcePassage = "SYNTHETIC matrix fixture: a two by two identity matrix has row-major entries 1, 0, 0, 1.";
const fixture = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8"));
const revision = fixture.workspace.sources[0].revisions[0];
revision.text += "\n" + sourcePassage;
revision.original = revision.text;
const fixturePath = join(output, "synthetic-matrix-authoring.json");
await writeFile(fixturePath, JSON.stringify(fixture));
const cells = ["Row 1, column 1", "Row 1, column 2", "Row 2, column 1", "Row 2, column 2"];
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
let browser, server, page;
const pass = (label) => { checks.push(label); console.log("PASS", label); };
async function snapshot() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return page.evaluate("(async () => {" + snapshotScript + "})()");
}
const parts = (region) => region.locator('.structured-feedback-parts > li');
async function pressButton(locator) { await locator.focus(); await page.keyboard.press("Enter"); }

try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore", windowsHide: true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Dedicated preview exited early.");
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.equal(ready, true);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(fixturePath);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await openSidebarPage(page, "Question collections");
  await page.getByRole("button", { name: /^Old collection/ }).last().click();
  await page.getByRole("button", { name: "Edit questions and keys", exact: true }).click();
  await page.getByLabel("Collection title", { exact: true }).fill("Structured feedback (synthetic)");
  await page.getByLabel("New question format", { exact: true }).selectOption("matrix");
  await page.getByRole("button", { name: "Add question", exact: true }).click();
  const editor = page.locator("article.panel").filter({ has: page.getByLabel("Question prompt", { exact: true }) }).last();
  await editor.getByLabel("Question prompt", { exact: true }).fill(prompt);
  await editor.getByRole("combobox", { name: "Rows", exact: true }).selectOption("2");
  await editor.getByRole("combobox", { name: "Columns", exact: true }).selectOption("2");
  for (const [index, value] of ["1", "0", "0", "1"].entries()) await editor.getByLabel(cells[index], { exact: true }).fill(value);
  await editor.getByLabel("Explanation", { exact: true }).fill(explanation);
  if (await editor.locator(".question-passage").getAttribute("open") === null) await editor.locator(".question-passage > summary").click();
  await editor.getByRole("textbox", { name: /^Exact source passage/ }).fill(sourcePassage);
  await page.getByRole("button", { name: "Save questions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit questions and keys", exact: true })).toBeVisible();
  const authored = await snapshot();
  const item = authored.workspace.questionCollections.flatMap((collection) => collection.items).find((question) => question.prompt === prompt);
  assert.deepEqual(item.key, ["2", "2", "1", "0", "0", "1"]);
  await page.getByText("Choose a subset (empty = all)", { exact: true }).click();
  await page.getByRole("checkbox", { name: prompt, exact: true }).check();
  await page.getByLabel("Shuffle questions", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Start practice (1)", exact: true }).click();
  for (const [index, value] of ["+1.0", "9", "0", "1"].entries()) await page.getByLabel(cells[index], { exact: true }).fill(value);
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.locator(".quiz-result h3")).toContainText("Not correct");
  const practiceFeedback = page.locator(".quiz-result").getByRole("region", { name: "Part-by-part feedback", exact: true });
  await expect(practiceFeedback).toContainText("3/4 parts correct · 1 incorrect");
  await expect(parts(practiceFeedback)).toHaveCount(4);
  await expect(practiceFeedback.locator('[data-part-status="correct"]')).toHaveCount(3);
  const practiceBefore = await snapshot();
  await pressButton(practiceFeedback.getByRole("button", { name: "Review missed parts (1)", exact: true }));
  await expect(parts(practiceFeedback)).toHaveCount(1);
  await expect(practiceFeedback).toContainText("Row 1, column 2: 9 (correct: 0)");
  await expect(page.locator(".quiz-prompt")).toContainText(prompt);
  const practiceAfter = await snapshot();
  assert.deepEqual(practiceAfter.workspace.assessmentRuns, practiceBefore.workspace.assessmentRuns);
  assert.deepEqual(practiceAfter.workspace.questionAttempts, practiceBefore.workspace.questionAttempts);
  assert.equal(practiceAfter.workspace.questionAttempts.at(-1).correct, false);
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "0 of 1 correct", exact: true })).toBeVisible();
  pass("normal authoring creates the frozen matrix; checked practice reports three correct parts and one miss while whole-question scoring stays 0/1");

  await page.getByRole("button", { name: "Back to question collections", exact: true }).click();
  await page.getByRole("button", { name: "Start test (1)", exact: true }).click();
  for (const [index, value] of ["1", "9", "0"].entries()) await page.getByLabel(cells[index], { exact: true }).fill(value);
  await expect(page.getByRole("region", { name: "Part-by-part feedback", exact: true })).toHaveCount(0);
  await expect(page.locator(".quiz-result")).toHaveCount(0);
  await page.getByRole("button", { name: "Review and submit", exact: true }).click();
  await expect(page.getByRole("region", { name: "Part-by-part feedback", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Submit exam", exact: true }).click();
  await expect(page.getByRole("alertdialog", { name: "Submit with incomplete answers?", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Submit incomplete exam", exact: true }).click();
  await expect(page.getByRole("heading", { name: "0 of 1 correct", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  const review = page.locator(".quiz-review");
  const completedFeedback = review.getByRole("region", { name: "Part-by-part feedback", exact: true });
  await expect(completedFeedback).toContainText("2/4 parts correct · 1 incorrect · 1 unanswered");
  await expect(parts(completedFeedback)).toHaveCount(4);
  await expect(completedFeedback.locator('[data-part-status="unanswered"]')).toHaveCount(1);
  const submitted = await snapshot();
  const test = submitted.workspace.assessmentRuns.at(-1);
  assert.equal(test.score, 0);
  assert.equal(test.denominator, 1);
  assert.deepEqual(test.items[0].key, item.key);
  await pressButton(completedFeedback.getByRole("button", { name: "Review missed parts (2)", exact: true }));
  await expect(parts(completedFeedback)).toHaveCount(2);
  await expect(completedFeedback.locator('[data-part-status="incorrect"]')).toHaveCount(1);
  await expect(completedFeedback.locator('[data-part-status="unanswered"]')).toHaveCount(1);
  await expect(completedFeedback).toContainText("Row 2, column 2: no answer (correct: 1)");
  await expect(review).toContainText(explanation);
  pass("active tests hide per-part feedback; submitted partial tests distinguish incorrect and blank cells without partial credit or snapshot-key changes");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.ok((await completedFeedback.getByRole("button", { name: "Review missed parts (2)", exact: true }).boundingBox()).height >= 44);
  await pressButton(completedFeedback.getByRole("button", { name: "All parts (4)", exact: true }));
  await expect(parts(completedFeedback)).toHaveCount(4);
  await pressButton(completedFeedback.getByRole("button", { name: "Review missed parts (2)", exact: true }));
  await expect(parts(completedFeedback)).toHaveCount(2);
  const unchanged = await snapshot();
  assert.deepEqual(unchanged.workspace.assessmentRuns, submitted.workspace.assessmentRuns);
  assert.deepEqual(unchanged.workspace.questionAttempts, submitted.workspace.questionAttempts);
  await page.screenshot({ path: join(output, "phone-missed-parts.png"), fullPage: true });
  pass("phone layout fits without page overflow, and keyboard part-view changes preserve submitted scores and attempts");
  assert.deepEqual(errors, []);
  report.result = "passed";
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
  if (server && server.exitCode === null && server.signalCode === null) { const exited = once(server, "exit"); server.kill(); await exited; }
  if (report.cleanupError) report.result = "failed";
  report.finished = new Date().toISOString();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
  if (report.cleanupError) throw Error(report.cleanupError);
}
