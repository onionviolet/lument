// Run after npm run build: node scripts/verify/quiz-review-pages-proof.mjs
// Synthetic historical data only, isolated Chrome profile and dedicated port.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = Number(process.env.LUMEN_REVIEW_PAGES_PORT || 5206);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
assert.ok(process.argv.length === 2 || (process.argv.length === 4 && process.argv[2] === "--outDir"), "Optional --outDir <isolated build>");
const outDir = resolve(process.argv[3] || "dist");
if (process.argv[3]) assert.ok(outDir.startsWith(resolve("work") + sep), "Use an isolated build under work");

await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/quiz-review-pages-proof-"));
const fixture = join(output, "review-pages-synthetic.json");
const runId = "review-pages-run", sourceId = "review-pages-source";
const sourceTitle = "SYNTHETIC review page source";
const passages = Array.from({ length: 23 }, (_, index) => `SYNTHETIC cited passage ${index + 1}: option A is the fixture answer.`);
const items = passages.map((excerpt, index) => ({
  id: `review-pages-${index + 1}`, revision: 1, prompt: `SYNTHETIC review question ${index + 1}: choose option A.`, format: "single-choice", rule: "exact-set-v1",
  options: [{ id: "a", text: `Synthetic A ${index + 1}`, rationale: "SYNTHETIC correct option." }, { id: "b", text: `Synthetic B ${index + 1}`, rationale: "SYNTHETIC incorrect option." }],
  key: ["a"], explanation: "SYNTHETIC explanation: option A is correct.", hints: [], source: { id: sourceId, revision: "r1", title: sourceTitle, excerpt },
}));
const submitted = Date.now() - 30000;
const attempts = items.map((item, index) => ({ id: `review-pages-attempt-${index + 1}`, runId, collectionId: "review-pages-collection", snapshot: item,
  response: [index % 2 ? "b" : "a"], correct: index % 2 === 0, time: submitted, assistance: "none", eventIds: [] }));
const { preferences } = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8")).workspace;
const workspace = { schema: 1, preferences, sets: [], folders: [], reviews: [], sessions: [], notes: [], courses: [], evidence: [],
  sources: [{ id: sourceId, title: sourceTitle, author: "Synthetic fixture", location: "synthetic", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: passages.join("\n\n"), original: passages.join("\n\n"), name: "synthetic.txt", created: 1, modified: 1 }] }],
  questionCollections: [{ id: "review-pages-collection", title: "SYNTHETIC 23-question historical result", items: items.map((item, index) => index === 21 ? { ...item, meta: { status: "retired" } } : item), updated: 1 }],
  assessmentRuns: [{ id: runId, collectionId: "review-pages-collection", title: "SYNTHETIC 23-question historical result", mode: "test", items,
    responses: Object.fromEntries(attempts.map((attempt) => [attempt.snapshot.id, attempt.response])), events: [], started: submitted - 60000, submitted,
    attemptIds: attempts.map((attempt) => attempt.id), score: 12, denominator: 23, flags: ["review-pages-11", "review-pages-23"] }], questionAttempts: attempts };
await writeFile(fixture, JSON.stringify({ format: "lumen-backup", version: 1, exported: new Date().toISOString(), workspace }));

const checks = [], errors = [];
const report = { origin, outDir, output, fixture, checks, errors, started: new Date().toISOString() };
let browser, server, page;
const pass = (label) => { checks.push(label); console.log("PASS", label); };
async function saved() { await expect(page.locator(".save-bar")).toContainText("Saved on this device"); }
async function snapshot() { await saved(); return page.evaluate("(async()=>{" + snapshotScript + "})()"); }
const top = () => page.getByRole("navigation", { name: "Answer review pages", exact: true });
const bottom = () => page.getByRole("navigation", { name: "Answer review pages, bottom", exact: true });
async function visible(first, last) {
  await expect(page.locator(".quiz-review")).toHaveCount(last - first + 1);
  assert.deepEqual(await page.locator(".quiz-review h3").allTextContents(), Array.from({ length: last - first + 1 }, (_, i) => {
    const n = first + i;
    return `Question ${n} · ${n % 2 ? "Correct" : "Missed"}${n === 11 || n === 23 ? " · Flagged" : ""}`;
  }));
}

try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--outDir", outDir], { stdio: "ignore", windowsHide: true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Dedicated preview exited early.");
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.ok(ready, "Dedicated preview did not start.");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(fixture);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved();
  await page.goto(`${origin}/#page=quiz&run=${encodeURIComponent(runId)}`);
  await expect(page.getByRole("heading", { name: "12 of 23 correct", exact: true })).toBeVisible();
  const before = await snapshot();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await visible(1, 10);
  await expect(top()).toBeVisible();
  await expect(bottom()).toBeVisible();
  await expect(top().getByRole("button", { name: "Previous questions", exact: true })).toBeDisabled();
  await expect(bottom().getByRole("button", { name: "Previous questions", exact: true })).toBeDisabled();
  await page.screenshot({ path: join(output, "review-first-page.png"), fullPage: true });
  pass("23-question submitted review mounts exactly ten cards and exposes matching top/bottom page landmarks");

  await bottom().getByRole("button", { name: "Next questions", exact: true }).click();
  await visible(11, 20);
  await expect(page.getByRole("heading", { name: "Answer review", exact: true })).toBeFocused();
  await top().getByRole("button", { name: "Next questions", exact: true }).click();
  await visible(21, 23);
  await expect(top().getByRole("button", { name: "Next questions", exact: true })).toBeDisabled();
  await expect(bottom().getByRole("button", { name: "Next questions", exact: true })).toBeDisabled();
  await bottom().getByRole("button", { name: "Previous questions", exact: true }).click();
  await visible(11, 20);
  await bottom().getByRole("button", { name: "Next questions", exact: true }).click();
  await visible(21, 23);
  pass("both page controls traverse 10/10/3 cards, respect bounds and move focus to the review heading");

  const later = page.locator(".quiz-review").filter({ has: page.getByRole("heading", { name: /^Question 23 ·/ }) });
  await later.getByRole("button", { name: `Read source · ${sourceTitle}`, exact: true }).click();
  await expect(page.getByRole("region", { name: "Cited passage", exact: true })).toContainText(passages[22]);
  await expect(page.getByRole("region", { name: "Cited passage", exact: true })).toContainText("revision r1");
  await page.getByRole("button", { name: "Return to quiz", exact: true }).click();
  await visible(21, 23);
  await expect(page.getByRole("heading", { name: /^Question 23 ·/ })).toBeFocused();
  await page.screenshot({ path: join(output, "later-citation-return.png"), fullPage: true });
  pass("question23 citation opens its exact saved excerpt/revision and returns to its third-page card with focus");

  await page.getByRole("combobox", { name: "Result review filter", exact: true }).selectOption("flagged");
  await expect(page.locator(".quiz-review")).toHaveCount(2);
  await expect(top()).toHaveCount(0);
  await page.getByRole("combobox", { name: "Result review filter", exact: true }).selectOption("all");
  await visible(1, 10);
  await top().getByRole("button", { name: "Next questions", exact: true }).click();
  await top().getByRole("button", { name: "Next questions", exact: true }).click();
  await visible(21, 23);
  const topic = page.getByRole("combobox", { name: "Result review topic", exact: true });
  const sourceTopic = await topic.locator("option").evaluateAll((options) => options.map((option) => option.value).find((value) => value !== "all"));
  assert.ok(sourceTopic);
  await topic.selectOption(sourceTopic);
  await visible(1, 10);
  pass("answer and topic filters reset pagination to the first page without empty later pages");
  const after = await snapshot();
  assert.deepEqual(after.workspace, before.workspace);
  assert.deepEqual(errors, []);
  pass("review pagination, filters and citation navigation leave historical grading and workspace records unchanged");
  const activeFixture = join(output, "navigation-synthetic.json");
  const activeItems = items.map((item, index) => index === 20 ? { ...item, format: "matrix", rule: "matrix-number-v1", options: [{ id: "value", text: "SYNTHETIC matrix", rationale: "Synthetic label." }], key: ["2", "2", "1", "0", "0", "1"] } : index === 22 ? { ...item, format: "number-line", rule: "number-line-v1",
    options: [{ id: "u", text: "m", rationale: "SYNTHETIC distance unit." }], key: ["0", "0", "0", "10", "1"] } : item);
  const active = { id: "navigation-test", collectionId: "review-pages-collection", title: "SYNTHETIC active exam", mode: "test", items: activeItems,
    responses: {}, events: [], attemptIds: [], started: submitted, flags: ["review-pages-23"], position: 21 };
  await writeFile(activeFixture, JSON.stringify({ format: "lumen-backup", version: 1, exported: new Date().toISOString(),
    workspace: { ...workspace, assessmentRuns: [active], questionAttempts: [] } }));
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(origin);
  await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(activeFixture);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await expect.poll(async () => (await snapshot()).workspace.assessmentRuns?.[0]?.id).toBe(active.id);
  const navigation = page.locator(".quiz-question-nav");
  await expect(navigation.locator("summary")).toBeVisible();
  await expect(page).toHaveURL(/page=quiz&run=navigation-test$/);
  await expect(navigation.getByRole("button", { includeHidden: true })).toHaveCount(0);
  await navigation.locator("summary").focus();
  await page.keyboard.press("Enter");
  const range = navigation.getByLabel("Question range");
  await expect(range).toHaveValue("1");
  await expect(navigation.getByRole("button")).toHaveCount(3);
  await expect(navigation.locator('[aria-current="step"]')).toHaveText("22");
  await expect(navigation.getByRole("button", { name: "Go to question 23: not answered, flagged" })).toBeVisible();
  await navigation.getByRole("button", { name: "Go to question 23: not answered, flagged" }).click();
  const marker = page.getByRole("slider", { name: "Your answer in m" });
  await marker.focus();
  await page.keyboard.press("Space");
  await expect(marker).toHaveAttribute("aria-valuetext", "0 m");
  await expect(navigation.getByRole("button", { name: "Go to question 23: complete, flagged" })).toBeVisible();
  await page.getByRole("button", { name: "Clear answer", exact: true }).click();
  await expect(marker).toBeFocused();
  await expect(navigation.getByRole("button", { name: "Go to question 23: not answered, flagged" })).toBeVisible();
  await range.selectOption("0");
  await expect(navigation.getByRole("button")).toHaveCount(20);
  await navigation.getByRole("button", { name: "Go to question 2: not answered", exact: true }).click();
  await expect(navigation.locator('[aria-current="step"]')).toHaveText("2");
  const radio = page.getByRole("radio").first();
  await radio.check();
  await page.getByRole("button", { name: "Clear answer", exact: true }).click();
  await expect(radio).not.toBeChecked();
  await expect(radio).toBeFocused();
  await expect.poll(async () => (await snapshot()).workspace.assessmentRuns.find(run => run.id === active.id)?.position).toBe(1);
  await page.reload();
  await navigation.locator("summary").click();
  await expect(range).toHaveValue("0");
  await expect(navigation.locator('[aria-current="step"]')).toHaveText("2");
  const resumed = await snapshot();
  assert.deepEqual(resumed.workspace.questionAttempts, []);
  assert.deepEqual(resumed.workspace.assessmentRuns.find(run => run.id === "navigation-test").responses,
    { "review-pages-2": [], "review-pages-23": [] });
  pass("a learner can choose a number line's starting value from the keyboard and clear either a slider or radio response while retaining question flags and focus");
  pass("phone exam navigator opens at the saved question, mounts at most twenty choices and preserves flags, responses and reload position");
  await radio.check();
  await range.selectOption("1");
  await navigation.getByRole("button", { name: "Go to question 21: not answered", exact: true }).click();
  await page.getByLabel("Row 1, column 1", { exact: true }).fill("1");
  const beforeExamReview = await snapshot();
  const grid = page.getByRole("list", { name: "Questions", exact: true });
  const examTop = page.getByRole("navigation", { name: "Exam review question pages", exact: true });
  const examBottom = page.getByRole("navigation", { name: "Exam review question pages, bottom", exact: true });
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review before you submit", exact: true })).toBeFocused();
  await expect(grid.getByRole("button")).toHaveCount(20);
  await expect(page.locator("#quiz-review-title").locator("..")).toContainText("1 answered · 22 unanswered · 1 flagged");
  await expect(examTop.getByRole("button", { name: "Previous questions", exact: true })).toBeDisabled();
  await examBottom.getByRole("button", { name: "Next questions", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(grid.getByRole("button")).toHaveCount(3);
  await expect(grid.getByRole("button").first()).toHaveAccessibleName("Question 21: incomplete");
  await expect(page.getByRole("heading", { name: "Review before you submit", exact: true })).toBeFocused();
  await expect(examBottom.getByRole("button", { name: "Next questions", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: "Exam review questions", exact: true }).selectOption("flagged");
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expect(grid.getByRole("button").first()).toHaveAccessibleName("Question 23: unanswered, flagged");
  await expect(examTop).toHaveCount(0);
  await page.getByRole("combobox", { name: "Exam review questions", exact: true }).selectOption("incomplete");
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expect(grid.getByRole("button").first()).toHaveAccessibleName("Question 21: incomplete");
  await page.getByRole("combobox", { name: "Exam review questions", exact: true }).selectOption("unanswered");
  await expect(grid.getByRole("button")).toHaveCount(20);
  await examTop.getByRole("button", { name: "Next questions", exact: true }).click();
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expect(grid.getByRole("button").first()).toHaveAccessibleName("Question 23: unanswered, flagged");
  await page.getByRole("combobox", { name: "Exam review questions", exact: true }).selectOption("all");
  await expect(grid.getByRole("button")).toHaveCount(20);
  await expect(page.locator(".quiz-rationale, .quiz-result, .quiz-review")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Earlier answer choices", exact: true })).toHaveCount(0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Pre-submit review overflows390px");
  await examTop.getByRole("button", { name: "Next questions", exact: true }).click();
  await grid.getByRole("button", { name: "Question 21: incomplete", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 21 of 23", exact: true })).toBeFocused();
  await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("1");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Back to questions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 23 of 23", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Submit exam", exact: true }).click();
  await page.getByRole("button", { name: "Continue working", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 1 of 23", exact: true })).toBeFocused();
  const examAddress = page.url();
  await page.getByRole("link", { name: "Skip to learning content" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  assert.equal(page.url(), examAddress);
  await expect(page.locator(".save-bar").getByRole("button", {name: /back up/i})).toHaveCount(0);
  await saved();
  await page.reload();
  await expect(page.getByRole("heading", {name:"Question 1 of 23",exact:true})).toBeFocused();
  const afterExamReview = await snapshot();
  const preserved = afterExamReview.workspace.assessmentRuns.find(run => run.id === active.id);
  const original = beforeExamReview.workspace.assessmentRuns.find(run => run.id === active.id);
  assert.deepEqual(preserved.responses, original.responses);
  assert.deepEqual(preserved.flags, original.flags);
  assert.deepEqual(afterExamReview.workspace.questionAttempts, []);
  assert.equal(preserved.submitted, undefined);assert.equal(preserved.score, undefined);
  await page.screenshot({ path: join(output, "pre-submit-return-phone.png"), fullPage: true });
  pass("23-question pre-submit review mounts20or3 choices, resets filtered pages, preserves original numbering and keeps first-incomplete/back navigation, secrecy and390px focus intact");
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
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  report.finished = new Date().toISOString();
  if (report.cleanupError) report.result = "failed";
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
  if (report.cleanupError) throw Error(`Browser cleanup failed: ${report.cleanupError}`);
}
