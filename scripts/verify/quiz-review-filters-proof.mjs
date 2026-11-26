// node scripts/verify/quiz-review-filters-proof.mjs (after npm run build)
// Uses isolated Chrome storage and port5215.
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

assert.equal(process.argv.length, 2, "This proof takes no arguments.");
const port = 5215, origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/quiz-review-filters-proof-"));
const fixture = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8"));
const original = fixture.workspace.questionCollections[0].items[0];
const prompts = ["SYNTHETIC independent answer", "SYNTHETIC hinted answer", "SYNTHETIC incorrect answer", "SYNTHETIC self-marked answer"];
const items = prompts.map((prompt, i) => ({ ...structuredClone(original), id: `review-proof-${i}`, prompt,
  options: [{ id: "a", text: "Alpha", rationale: "Synthetic correct." }, { id: "b", text: "Beta", rationale: "Synthetic distractor." }],
  key: ["a"], explanation: "Synthetic model answer mentions Alpha.", hints: i === 1 ? ["Synthetic hint: choose Alpha."] : [],
  meta: { status: "reviewed", keyOrigin: "learner", aaosChapter: i < 2 ? 1 : 2 },
  ...(i === 3 ? { format: "short-answer", rule: "self-marked-rubric-v1", options: [{ id: "p", text: "Mentions Alpha", rationale: "Synthetic rubric." }], key: ["p"] } : {}),
}));
fixture.workspace.questionCollections = [{ id: "review-proof", title: "Review filters (synthetic)", items, updated: 1 }];
for (const key of ["questionDrafts", "assessmentRuns", "questionAttempts", "questionMarks"]) delete fixture.workspace[key];
const fixturePath = join(output, "synthetic-review-fixture.json");
await writeFile(fixturePath, JSON.stringify(fixture));
const checks = [], errors = [];
const report = { mode: "built dist", origin, output, checks, errors, started: new Date().toISOString() };
let server, browser, page;
const pass = (label) => { checks.push(label); console.log("PASS", label); };
async function snapshot() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return page.evaluate("(async () => {" + snapshotScript + "})()");
}

try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore", windowsHide: true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Dedicated preview exited before startup.");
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
  await page.getByRole("button", { name: /^Review filters \(synthetic\)/ }).last().click();
  await page.getByLabel("Shuffle questions", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Start practice (4)", exact: true }).click();
  for (let i = 0; i < 4; i++) {
    await expect(page.locator(".quiz-prompt")).toContainText(prompts[i]);
    if (i === 1) await page.getByRole("button", { name: "Show hint (counts as assisted)", exact: true }).click();
    if (i === 3) {
      await page.getByRole("textbox", { name: "Your answer", exact: true }).fill("Synthetic answer mentions Alpha.");
      await page.getByRole("button", { name: "Show model answer and mark", exact: true }).click();
      await page.getByRole("checkbox", { name: "Mentions Alpha", exact: true }).check();
    } else await page.getByRole("radio", { name: i === 2 ? "Beta" : "Alpha", exact: true }).check();
    await page.getByRole("button", { name: "Check answer", exact: true }).click();
    await expect(page.locator(".quiz-result h3")).toContainText(i === 1 ? "after help or earlier feedback" : i === 3 ? "independence unknown" : "independent response");
    await page.getByRole("button", { name: i === 3 ? "Finish" : "Next", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "3 of 4 correct", exact: true })).toBeVisible();
  await expect(page.locator(".quiz-summary")).toContainText("Review filters (synthetic)");
  await expect(page.locator(".quiz-summary")).toContainText("1 correct independently");
  await expect(page.locator(".quiz-summary")).toContainText("1 correct after help or reveal");
  await expect(page.locator(".quiz-summary")).toContainText("1 correct with independence unknown");
  const before = await snapshot();
  const run = before.workspace.assessmentRuns.at(-1);
  assert.deepEqual(before.workspace.questionAttempts.map((attempt) => attempt.assistance), ["none", "assisted", "none", "unknown"]);
  pass("normal practice records independent, actual hinted and unknown self-marked responses with truthful feedback and the unchanged 3/4 score");

  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Practice these questions/ })).toHaveCount(0);
  const filter = page.getByRole("combobox", { name: "Result review filter", exact: true });
  await expect(filter.locator('option[value="correct"]')).toHaveText("Correct answers (3)");
  await expect(filter.locator('option[value="helped"]')).toHaveText("After help or reveal (1)");
  await expect(filter.locator('option[value="unknown"]')).toHaveText("Independence unknown (1)");
  await filter.selectOption("correct");
  await expect(page.locator(".quiz-review")).toHaveCount(3);
  await expect(page.locator(".quiz-review").filter({ hasText: prompts[2] })).toHaveCount(0);
  await filter.selectOption("helped");
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await expect(page.locator(".quiz-review")).toContainText(prompts[1]);
  await expect(page.locator('.quiz-review [aria-label="Response assistance"]')).toHaveText("after help or earlier feedback");
  await filter.selectOption("unknown");
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await expect(page.locator(".quiz-review")).toContainText(prompts[3]);
  await expect(page.locator('.quiz-review [aria-label="Response assistance"]')).toHaveText("independence unknown");
  await filter.selectOption("missed");
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await expect(page.locator(".quiz-review")).toContainText(prompts[2]);
  await filter.selectOption("all");
  await expect(page.locator(".quiz-review")).toHaveCount(4);
  const after = await snapshot();
  assert.deepEqual(after.workspace.assessmentRuns, before.workspace.assessmentRuns);
  assert.deepEqual(after.workspace.questionAttempts, before.workspace.questionAttempts);
  await page.screenshot({ path: join(output, "review-assistance.png"), fullPage: true });
  pass("correct, after-help and unknown filters select the right completed questions without mutating scores, responses or attempts");

  await page.getByRole("combobox", { name: "Result review topic", exact: true }).selectOption("chapter:1");
  await filter.selectOption("helped");
  const focusedPractice = page.getByRole("button", { name: "Practice these questions (1)", exact: true });
  await expect(focusedPractice).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Practice missed/ })).toHaveCount(0);
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await filter.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Export these answers as CSV (1)", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(focusedPractice).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".quiz-prompt")).toContainText(prompts[1]);
  const focused = await snapshot();
  const newRun = focused.workspace.assessmentRuns.at(-1);
  assert.notEqual(newRun.id, run.id);
  assert.deepEqual(newRun.items.map((q) => q.id), [items[1].id]);
  assert.deepEqual(newRun.origins, { [items[1].id]: "review-proof" });
  assert.deepEqual(focused.workspace.assessmentRuns.find((entry) => entry.id === run.id), run);
  assert.deepEqual(focused.workspace.questionAttempts, before.workspace.questionAttempts);
  assert.ok(newRun.events.some((event) => event.itemId === items[1].id && event.kind === "prior-exposure"));
  await page.getByRole("radio", { name: "Alpha", exact: true }).check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.locator(".quiz-result h3")).toContainText("after help or earlier feedback");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ forcedColors: "active" });
  const resultPanel = page.locator(".quiz-result");
  const feedbackSource = resultPanel.getByRole("button", { name: /^Read source/ });
  await resultPanel.focus();
  for (let keys = 0; keys < 12; keys++) {
    if (await feedbackSource.evaluate(button => button === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(feedbackSource).toBeFocused();
  await expect.poll(() => feedbackSource.evaluate(button => {
    const { top, bottom } = button.getBoundingClientRect();
    return top >= document.querySelector(".quiz-header").getBoundingClientRect().bottom &&
      bottom <= document.querySelector(".quiz-bar").getBoundingClientRect().top;
  })).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Cited passage" })).toBeVisible();
  await page.getByRole("button", { name: "Return to quiz", exact: true }).click();
  pass("320px forced-colors keyboard focus exposes the full source button between the quiz header and fixed bar and opens its citation");
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  pass("keyboard activation starts only the current eligible topic-plus-assistance subset, preserving the original result and prior-exposure assistance");

  await page.getByRole("button", { name: "Back to question collections", exact: true }).click();
  const attemptsBeforeTest = (await snapshot()).workspace.questionAttempts.length;
  await page.getByRole("button", { name: "Start test (4)", exact: true }).click();
  await expect(page.locator(".quiz-prompt")).toContainText(prompts[0]);
  await page.getByRole("radio", { name: "Alpha", exact: true }).check();
  await expect(page.getByRole("combobox", { name: "Result review filter", exact: true })).toHaveCount(0);
  await expect(page.locator('[aria-label="Response assistance"]')).toHaveCount(0);
  await expect(page.locator(".quiz-result")).toHaveCount(0);
  assert.equal((await snapshot()).workspace.questionAttempts.length, attemptsBeforeTest);
  pass("an active test exposes neither completed-result assistance/filter feedback nor new graded attempts");
  assert.deepEqual(errors, []);
  report.runId = run.id;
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
