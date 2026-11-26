// Isolated synthetic feedback proof: --outDir work/<build>; dedicated port5239.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";
const outDir = resolve(
  process.argv[2] === "--outDir" ? process.argv[3] : "dist",
);
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/earlier-choices-proof-"));
const port = 5239,
  origin = `http://127.0.0.1:${port}`,
  report = { outDir, output, checks: [], errors: [] };
let server, browser, page;
const pass = (s) => {
  report.checks.push(s);
  console.log("PASS", s);
};
async function saved() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function snapshot() {
  await saved();
  return page.evaluate("(async()=>{" + snapshotScript + "})()");
}
async function openPanels(root = page) {
  for (const summary of await root
    .locator("summary")
    .filter({ hasText: /^Your earlier choices$/ })
    .all())
    await summary.click();
}
async function rowCounts(region) {
  return region.locator("[data-option-id] strong").allTextContents();
}
try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  const fixtureBuild = await build({
    stdin: {
      contents: `
import { blank } from "./model";
import { newItem, startRun, answerRun, submitRun } from "./assessment";
let w = blank();
const source = {
  id: "earlier-source",
  revision: "r",
  title: "SYNTHETIC earlier choices source",
  excerpt: "Alpha is correct; Alpha and Beta form the correct pair.",
};
w.sources = [
  {
    id: source.id,
    title: source.title,
    kind: "text",
    author: "Synthetic",
    location: "synthetic",
    current: "r",
    missing: false,
    revisions: [
      {
        id: "r",
        text: source.excerpt,
        original: source.excerpt,
        name: "synthetic.txt",
        created: 1,
        modified: 1,
      },
    ],
  },
];
const base = {
  ...newItem(source),
  options: [
    { id: "a", text: "Alpha", rationale: "The source supports Alpha." },
    { id: "b", text: "Beta", rationale: "Check the source pair." },
    { id: "c", text: "Gamma", rationale: "This is a distractor." },
  ],
  meta: { status: "reviewed", keyOrigin: "learner" },
};
const sc = {
    ...base,
    id: "earlier-single",
    prompt: "SYNTHETIC single: choose Alpha.",
    key: ["a"],
  },
  mr = {
    ...base,
    id: "earlier-multi",
    prompt: "SYNTHETIC multiple: choose Alpha and Beta.",
    format: "multiple-response",
    key: ["a", "b"],
  };
const c = {
  id: "earlier-collection",
  title: "SYNTHETIC earlier choices collection",
  items: [sc, mr],
  updated: 1,
};
w.questionCollections = [c];
const times = Date.now() - 60000;
let oldRunId, previousMissId;
for (const [i, answers] of [
  [0, [["a"], ["a", "b"]]],
  [1, [["b"], ["b", "c"]]],
  [2, [[], []]],
  [3, [["b"], ["a"]]],
  [4, [["a"], ["a", "b"]]],
]) {
  w = startRun(w, c, "test", [sc, mr], 0, times + i * 1000);
  const r = w.assessmentRuns.at(-1);
  for (const [n, q] of [sc, mr].entries())
    if (answers[n].length) w = answerRun(w, r.id, q.id, answers[n]);
  w = submitRun(w, r.id, times + i * 1000 + 100);
  if (i === 1) previousMissId = r.id;
  if (i === 3) oldRunId = r.id;
}
for (const attempt of w.questionAttempts) if (attempt.runId === previousMissId) attempt.assistance = "unknown";
export { w, oldRunId, previousMissId };
`,
      resolveDir: resolve("src"),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const fixture = await import(
    "data:text/javascript;base64," +
      Buffer.from(fixtureBuild.outputFiles[0].text).toString("base64")
  );
  const file = join(output, "synthetic-earlier-choices.json");
  await writeFile(
    file,
    JSON.stringify({
      format: "lumen-backup",
      version: 1,
      workspace: fixture.w,
    }),
  );
  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
      "--outDir",
      outDir,
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Isolated preview exited");
    try {
      if ((await fetch(origin)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(ready);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
  });
  page = await context.newPage();
  page.on("pageerror", (e) => report.errors.push(e.message));
  await page.goto(origin);
  await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(file);
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  const oldUrl = `${origin}/#page=quiz&run=${encodeURIComponent(fixture.oldRunId)}&question=earlier-single`;
  await page.goto(oldUrl);
  await expect(
    page.getByRole("heading", { name: "0 of 2 correct", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("summary").filter({ hasText: /^Your earlier choices$/ }),
  ).toHaveCount(2);
  const baseline = await snapshot();
  await openPanels();
  const cards = page.locator(".quiz-review");
  const single = cards
      .nth(0)
      .getByRole("region", { name: "Earlier answer choices", exact: true }),
    multi = cards
      .nth(1)
      .getByRole("region", { name: "Earlier answer choices", exact: true });
  assert.deepEqual(await rowCounts(single), ["1 of 2", "1 of 2", "0 of 2"]);
  assert.deepEqual(await rowCounts(multi), ["1 of 2", "2 of 2", "1 of 2"]);
  await expect(single).toContainText("1 earlier blank submission is excluded");
  await expect(multi).toContainText("row counts can add up to more than 2");
  await multi.getByText("Compare with previous miss", { exact: true }).click();
  const comparison = multi.getByRole("region", { name: "Previous choice comparison", exact: true });
  await expect(comparison.locator('[data-change="Added"]')).toContainText("Alpha");
  await expect(comparison.locator('[data-change="Removed"]')).toHaveCount(2);
  await expect(comparison).toContainText("Assistance unknown");
  const priorMr = baseline.workspace.questionAttempts.find(a => a.runId === fixture.previousMissId && a.snapshot.id === "earlier-multi");
  const currentMr = baseline.workspace.questionAttempts.find(a => a.runId === fixture.oldRunId && a.snapshot.id === "earlier-multi");
  assert.deepEqual(await comparison.locator("time").evaluateAll(nodes => nodes.map(node => node.dateTime)), [new Date(priorMr.time).toISOString(), new Date(currentMr.time).toISOString()]);
  await expect(comparison).toContainText("Source: SYNTHETIC earlier choices source · revision r");
  pass("repeated miss compares the immediately preceding answered check, original timestamps, recorded unknown assistance and frozen source citation while skipping blanks/future checks");
  assert.deepEqual((await snapshot()).workspace, baseline.workspace);
  pass(
    "historical single/multiple choice feedback excludes its own and future checks, separates blanks and exposes personal per-option denominators without score writes",
  );
  await openSidebarPage(page, "Question collections");
  await page
    .locator(".source-grid")
    .getByRole("button")
    .filter({
      has: page.getByRole("heading", {
        name: "SYNTHETIC earlier choices collection",
        exact: true,
      }),
    })
    .click();
  await page
    .getByRole("checkbox", { name: "Shuffle questions", exact: true })
    .uncheck();
  await page
    .getByRole("button", { name: "Start test (2)", exact: true })
    .click();
  await expect(
    page.locator("summary").filter({ hasText: /^Your earlier choices$/ }),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: /Beta/ }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("checkbox", { name: /Alpha/ }).check();
  await page.getByRole("checkbox", { name: /Gamma/ }).check();
  await expect(
    page.locator("summary").filter({ hasText: /^Your earlier choices$/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review and submit", exact: true })
    .click();
  await expect(
    page.locator("summary").filter({ hasText: /^Your earlier choices$/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Submit exam", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "0 of 2 correct", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Review answers", exact: true })
    .click();
  await openPanels();
  const latest = (await snapshot()).workspace.assessmentRuns.at(-1);
  assert.equal(latest.score, 0);
  assert.equal(latest.denominator, 2);
  assert.deepEqual(
    await rowCounts(
      page
        .locator(".quiz-review")
        .nth(1)
        .getByRole("region", { name: "Earlier answer choices", exact: true }),
    ),
    ["3 of 4", "3 of 4", "1 of 4"],
  );
  pass(
    "new test shows no personal answer history before submission; its partial multi-select remains all-or-nothing0of2 and earlier denominator excludes the new check",
  );
  await page
    .getByRole("button", { name: "Back to question collections", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start practice (2)", exact: true })
    .click();
  await expect(
    page.locator("summary").filter({ hasText: /^Your earlier choices$/ }),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: /Beta/ }).check();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  const summary = page
    .locator("summary")
    .filter({ hasText: /^Your earlier choices$/ });
  await summary.focus();
  await page.keyboard.press("Enter");
  const checked = page
    .locator(".quiz-result")
    .getByRole("region", { name: "Earlier answer choices", exact: true });
  assert.deepEqual(await rowCounts(checked), ["2 of 5", "3 of 5", "0 of 5"]);
  await checked.getByText("Compare with previous miss", { exact: true }).focus();
  await page.keyboard.press("Enter");
  const immediateComparison = checked.getByRole("region", { name: "Previous choice comparison", exact: true });
  await expect(immediateComparison).toContainText("You selected the same options in both checks.");
  await expect(immediateComparison).toContainText("After help or earlier feedback");
  const checkedBefore = await snapshot();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: join(output, "checked-phone.png"),
    fullPage: true,
  });
  assert.deepEqual((await snapshot()).workspace, checkedBefore.workspace);
  await page.goto(oldUrl);
  await openPanels();
  assert.deepEqual(
    await rowCounts(
      page
        .locator(".quiz-review")
        .nth(0)
        .getByRole("region", { name: "Earlier answer choices", exact: true }),
    ),
    ["1 of 2", "1 of 2", "0 of 2"],
  );
  assert.deepEqual(report.errors, []);
  pass(
    "checked practice supports keyboard disclosure and390px layout while reopening the old result still excludes all later practice/test choices",
  );
  report.result = "passed";
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  if (page && !page.isClosed())
    report.page = await page
      .evaluate(() => ({
        hash: location.hash,
        text: document.body.innerText.slice(0, 6000),
      }))
      .catch(String);
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log("Evidence retained in " + output);
}
