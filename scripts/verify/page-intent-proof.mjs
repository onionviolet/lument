// Builds only into a new work/ folder. SW-blocked Chrome contexts distinguish
// requested/evaluated route modules from the unchanged offline precache policy.
// Before an edit: node scripts/verify/page-intent-proof.mjs --baseline
// After an edit: node scripts/verify/page-intent-proof.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";

const baseline = process.argv.includes("--baseline");
const port = Number(process.env.LUMEN_PAGE_INTENT_PORT || 5207);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173);
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/page-intent-proof-"));
const build = join(output, "build");
const built = spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", build, "--manifest"], { stdio: "inherit", windowsHide: true });
assert.equal(built.status, 0, "Isolated build failed; shared dist was not modified.");
const manifest = JSON.parse(await readFile(join(build, ".vite/manifest.json"), "utf8"));
const routeFiles = Object.fromEntries(["QuizHub", "Assessments", "Library", "CourseHome", "Courses", "SettingsPage"].map((name) => {
  const entry = manifest[`src/${name}.tsx`];
  assert.ok(entry?.file, `Missing route manifest entry: ${name}`);
  return [name, "/" + entry.file];
}));
const origin = `http://127.0.0.1:${port}`;
const report = { baseline, origin, output, build, routeFiles, checks: [], errors: [], started: new Date().toISOString() };
let server, browser, currentPage;
const pass = (text) => { report.checks.push(text); console.log("PASS", text); };

async function fresh(hash = "") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  currentPage = page;
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => report.errors.push(error.message));
  const parsed = new Set();
  const client = await context.newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  client.on("Debugger.scriptParsed", ({ url }) => { if (url.startsWith(origin)) parsed.add(new URL(url).pathname); });
  await client.send("Debugger.enable");
  const started = performance.now();
  await page.goto(origin + "/" + hash);
  return { page, context, parsed, started };
}
async function resources(session) {
  await session.page.waitForLoadState("networkidle");
  const requests = await session.page.evaluate(() => performance.getEntriesByType("resource").filter((r) => /\.js(?:\?|$)/.test(r.name)).map((r) => ({ path: new URL(r.name).pathname, bytes: r.decodedBodySize, transfer: r.transferSize })));
  return { requests, jsBytes: requests.reduce((sum, r) => sum + r.bytes, 0), parsed: [...session.parsed] };
}
function loaded(measurement, name) { return measurement.requests.some((r) => r.path === routeFiles[name]); }
async function tabTo(page, target) {
  for (let i = 0; i < 120; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Intent control was not keyboard reachable.");
}

try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--outDir", build, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore", windowsHide: true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Isolated preview exited early.");
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.ok(ready);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const session = await fresh();
  const { page } = session;
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  report.todayInteractiveMs = performance.now() - session.started;
  report.today = await resources(session);
  const unrelated = ["QuizHub", "Assessments", "Library", "CourseHome", "Courses", "SettingsPage"];
  if (baseline) {
    for (const name of unrelated) {
      assert.ok(loaded(report.today, name), `Baseline eager preload missing ${name}`);
      assert.ok(session.parsed.has(routeFiles[name]), `Baseline module was not parsed: ${name}`);
    }
    pass("baseline Today immediately requests and parses unrelated route screens after workspace open");
  } else {
    for (const name of unrelated) {
      assert.equal(loaded(report.today, name), false, `Today requested unrelated ${name}`);
      assert.equal(session.parsed.has(routeFiles[name]), false, `Today parsed unrelated ${name}`);
    }
    pass("Today becomes interactive without requesting or parsing quiz, authoring, library, course or settings screen modules");
    const urlBefore = page.url();
    const focusBefore = await page.evaluate(() => ({ tag: document.activeElement.tagName, id: document.activeElement.id }));
    await page.locator("#workspace-side").getByRole("button", { name: "Library", exact: true }).hover();
    await expect.poll(async () => loaded(await resources(session), "Library")).toBe(true);
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
    assert.equal(page.url(), urlBefore);
    assert.deepEqual(await page.evaluate(() => ({ tag: document.activeElement.tagName, id: document.activeElement.id })), focusBefore);
    pass("pointer intent warms the Library route without navigating, mounting it or stealing focus");

    await page.locator("#workspace-side").getByRole("button", { name: "Practice", exact: true }).click();
    await expect(page).toHaveURL(/page=sets/);
    const quizTab = page.locator(".beside").getByRole("button", { name: "Questions", exact: true });
    await tabTo(page, quizTab);
    await expect.poll(async () => loaded(await resources(session), "QuizHub")).toBe(true);
    await expect(quizTab).toBeFocused();
    await expect(page).toHaveURL(/page=sets/);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Questions", exact: true })).toBeVisible();
    assert.equal(await page.locator("#main-content").evaluate((main) => main.contains(document.activeElement)), true);
    await page.goBack();
    await expect(page).toHaveURL(/page=sets/);
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
    await expect(page.locator("#main-content")).toBeFocused();
    pass("keyboard focus warms the quiz route, Enter navigates immediately, and browser Back restores routes and main focus");
    report.afterIntent = await resources(session);
    assert.equal(loaded(report.afterIntent, "Assessments"), false);
    // Tab passes the courses in the panel on its way, so a course page may be warm by now.
  }
  const direct = await fresh("#page=quiz");
  await expect(direct.page.getByRole("heading", { name: "Questions", exact: true })).toBeVisible();
  report.directQuiz = await resources(direct);
  assert.ok(loaded(report.directQuiz, "QuizHub"));
  await expect(direct.page).toHaveURL(/page=quiz/);
  pass("a fresh direct quiz hash loads its route immediately without prior pointer, focus or general warming");
  await direct.page.screenshot({ path: join(output, "direct-quiz.png"), fullPage: true });
  assert.deepEqual(report.errors, []);
  report.result = "passed";
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  await currentPage?.screenshot({ path: join(output, "failure.png"), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) { const exited = once(server, "exit"); server.kill(); await exited; }
  report.finished = new Date().toISOString();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
}
