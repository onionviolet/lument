// Run after npm run build: node scripts/verify/quiz-report-export-proof.mjs
// Actual supported UI downloads, isolated Chrome context, synthetic data only.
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

const port = 5213;
const origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/quiz-report-export-proof-"));
const title = 'SYNTHETIC course, "CSV"\nUnit A';
const fixture = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8"));
fixture.workspace.questionCollections[0].title = title;
for (const q of fixture.workspace.questionCollections[0].items) q.meta = { status: "reviewed", keyOrigin: "learner", aaosChapter: 7, nremtDomain: "operations" };
fixture.workspace.courses = [{ id: "csv-course", title: "SYNTHETIC report course", subject: "Engineering fixture", description: "No learner or clinical content.", objectives: [] }];
const fixturePath = join(output, "synthetic-report-fixture.json");
await writeFile(fixturePath, JSON.stringify(fixture));
const checks = [], errors = [], downloads = [];
const report = { origin, output, title, checks, errors, downloads, started: new Date().toISOString() };
let browser, page, server;
const pass = (label) => { checks.push(label); console.log("PASS", label); };

// Independent CSV reader: quoted cells can contain commas, doubled quotes and
// line breaks. Never split a report into lines before parsing its quoted cells.
function parseCsv(text) {
  const rows = [], row = [];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"') {
      assert.equal(cell, "", "A quote inside an unquoted cell is malformed CSV.");
      quoted = true;
    } else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push([...row]); row.length = 0; cell = "";
    } else cell += char;
  }
  assert.equal(quoted, false, "CSV ends inside a quoted cell.");
  if (cell || row.length) { row.push(cell); rows.push([...row]); }
  return rows;
}
const header = (group) => [group, "questions", "questions_seen", "attempts", "correct", "accuracy_percent", "sittings", "last_seen", "evidence"];
async function saved() { await expect(page.locator(".save-bar")).toContainText("Saved on this device"); }
async function snapshot() { await saved(); return page.evaluate("(async () => {" + snapshotScript + "})()"); }
async function collectionTable() {
  const summary = page.getByText("Your progress by collection", { exact: true });
  if (!await summary.evaluate((element) => element.parentElement.open)) await summary.click();
  const table = page.getByRole("table", { name: "By question collection", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table.getByRole("rowheader")).toHaveText(title);
  return table;
}
async function downloadCsv(group, label) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: `Download ${group} report (CSV)`, exact: true }).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), `lumen-progress-by-${group}.csv`);
  const path = join(output, `${label}.csv`);
  await download.saveAs(path);
  const text = await readFile(path, "utf8");
  const rows = parseCsv(text);
  assert.deepEqual(rows[0], header(group));
  assert.equal(rows.length, 2, "Expected one known synthetic report row.");
  assert.equal(rows[1].length, rows[0].length, "CSV escaped name must not shift report columns.");
  assert.ok(!/readiness|ability|proficiency|predicted/i.test(rows[0].join(",")));
  const result = { group, path, suggestedFilename: download.suggestedFilename(), text, rows };
  downloads.push(result);
  return result;
}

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
  assert.equal(ready, true, "Dedicated preview did not become ready.");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(fixturePath);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved();
  await openSidebarPage(page, "Practice quizzes");
  let table = await collectionTable();
  await expect(table.locator("tbody tr").getByRole("cell").nth(0)).toHaveText("3 of 3");
  await expect(table.locator("tbody tr").getByRole("cell").nth(1)).toHaveText("2 of 4");
  await expect(table.locator("tbody tr").getByRole("cell").nth(2)).toHaveText("Not enough attempts");
  const initial = await downloadCsv("collection", "collection-before-practice");
  assert.deepEqual(initial.rows[1], [title, "3", "3", "4", "2", "", "2", "1970-01-01T00:00:02.200Z", "sparse"]);
  assert.ok(initial.text.includes('"SYNTHETIC course, ""CSV""\nUnit A"'), "CSV must quote the comma/newline and double embedded quotes.");
  pass("actual collection CSV download preserves 2/4 attempt denominator, withholds low-evidence percentage and escapes comma, quotes and newline in the name");

  { const customize = page.locator("details.quiz-customize"); await customize.waitFor({ state: "attached" }); if (!await customize.evaluate(e => e.open)) await customize.locator(":scope > summary").click(); }
  await page.getByRole("combobox", { name: "Practice collection", exact: true }).selectOption("oldcol");
  await page.getByRole("searchbox", { name: "Find questions", exact: true }).fill("SYNTHETIC o2");
  await page.getByLabel("Questions in session", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Start practice", exact: true }).click();
  await expect(page.locator(".quiz-prompt")).toContainText("SYNTHETIC o2: which is first?");
  await page.getByRole("radio", { name: "Alpha", exact: true }).check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.locator(".quiz-result")).toContainText("Correct");
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 of 1 correct", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  table = await collectionTable();
  await expect(table.locator("tbody tr").getByRole("cell").nth(1)).toHaveText("3 of 5");
  await expect(table.locator("tbody tr").getByRole("cell").nth(2)).toHaveText("60%");
  const stored = await snapshot();
  const attempts = stored.workspace.questionAttempts.filter((attempt) => ["o1", "o2", "o3"].includes(attempt.snapshot.id));
  assert.equal(attempts.length, 5);
  assert.equal(attempts.filter((attempt) => attempt.correct).length, 3);
  assert.equal(new Set(attempts.map((attempt) => attempt.runId)).size, 3);
  const lastSeen = new Date(Math.max(...attempts.map((attempt) => attempt.time))).toISOString();
  const afterPractice = await downloadCsv("collection", "collection-after-practice");
  assert.deepEqual(afterPractice.rows[1], [title, "3", "3", "5", "3", "60", "3", lastSeen, "moderate"]);
  pass("one normal learner response updates the visible report and downloaded CSV to 3/5 correct, 60%, three sittings and the saved last-practiced timestamp");

  await page.getByRole("combobox", { name: "Practice target", exact: true }).selectOption("emt");
  await page.getByRole("tab", { name: "Evidence", exact: true }).click();
  await page.getByText("Detailed evidence and CSV reports", { exact: true }).click();
  const chapterTable = page.getByRole("table", { name: "By AAOS chapter", exact: true });
  await expect(chapterTable.getByRole("rowheader")).toHaveText("Chapter 7");
  await expect(chapterTable.locator("tbody tr").getByRole("cell").nth(1)).toHaveText("3 of 5");
  const chapter = await downloadCsv("chapter", "chapter-after-practice");
  assert.deepEqual(chapter.rows[1], ["Chapter 7", "3", "3", "5", "3", "60", "3", lastSeen, "moderate"]);
  const unchanged = await snapshot();
  assert.deepEqual(unchanged.workspace.questionAttempts, stored.workspace.questionAttempts);
  assert.deepEqual(unchanged.workspace.assessmentRuns, stored.workspace.assessmentRuns);
  await page.screenshot({ path: join(output, "chapter-report.png"), fullPage: true });
  pass("actual chapter CSV download carries the same known denominators and export leaves saved runs and grading history unchanged");
  assert.deepEqual(errors, []);
  report.result = "passed";
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(output, "failure.png"), fullPage: true }).catch(() => {});
    report.page = await page.evaluate(() => ({ hash: location.hash, text: document.body.innerText.slice(0, 5000) })).catch(String);
  }
  throw error;
} finally {
  await browser?.close().catch((error) => { report.cleanupError = error.message; });
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit"); server.kill(); await exited;
  }
  if (report.cleanupError) report.result = "failed";
  report.finished = new Date().toISOString();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
  if (report.cleanupError) throw Error(report.cleanupError);
}
