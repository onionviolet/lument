// Run after npm run build. Dedicated port and a fresh Chrome profile; synthetic
// quiz-only history is constructed from the current model and restored via UI.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = Number(process.env.LUMEN_QUESTION_ACTIVITY_PORT || 5211);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
await access("dist/index.html");
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/question-activity-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page, serverError = "";

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "question-activity-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { answerRun, blankFor, checkPractice, disclose, newItem, saveCollection, startRun, submitRun } from './src/assessment';
    import { exportBackup } from './src/backup';
    let w = blank();
    const source = { id:'activity-source', revision:'activity-revision', title:'SYNTHETIC Progress source', excerpt:'SYNTHETIC Progress citation: A is the supported choice.' };
    w.sources = [{ id:source.id, title:source.title, location:'synthetic fixture', author:'Original proof fixture', kind:'text', current:source.revision, missing:false,
      revisions:[{ id:source.revision, text:source.excerpt, original:source.excerpt, name:'activity-source.txt', created:1, modified:1 }] }];
    const choice = (id:string, label:string) => ({ ...newItem(source), id, prompt:'SYNTHETIC '+label+' question: choose A.',
      options:[{id:'a',text:'A',rationale:'The source supports A.'},{id:'b',text:'B',rationale:'The source does not support B.'}], key:['a'], hints:['Use the source.'], explanation:'The source supports A.' });
    const old=choice('old-question','older'), middle=choice('middle-question','prior'), recent=choice('recent-question','recent');
    const written={...blankFor('short-answer',source),id:'written-question',prompt:'SYNTHETIC written question: explain A.',
      options:[{id:'point',text:'Mentions A',rationale:''}],key:['point'],explanation:'The source supports A.'};
    const titles={older:'SYNTHETIC older quiz',prior:'SYNTHETIC prior quiz',recent:'SYNTHETIC recent quiz with a long saved title for narrow screens'};
    const collections=[{id:'old-collection',title:titles.older,items:[old],updated:1},{id:'middle-collection',title:titles.prior,items:[middle],updated:1},{id:'recent-collection',title:titles.recent,items:[recent,written],updated:1}];
    for(const collection of collections)w=saveCollection(w,collection);
    const now=Date.now(), day=86400000;
    const ids={};
    w=startRun(w,collections[0],'test',[old],0,now-61*day);ids.older=w.assessmentRuns.at(-1).id;
    w=answerRun(w,ids.older,old.id,['a'],now-61*day+1);w=submitRun(w,ids.older,now-61*day+2);
    w=startRun(w,collections[1],'practice',[middle],0,now-12*day);ids.prior=w.assessmentRuns.at(-1).id;
    w=answerRun(w,ids.prior,middle.id,['b'],now-12*day+1);w=disclose(w,ids.prior,middle.id,'hint',now-12*day+2);
    w=checkPractice(w,ids.prior,middle.id,now-12*day+3);
    w=checkPractice(answerRun(w,ids.prior,middle.id,['a'],now-12*day+4),ids.prior,middle.id,now-12*day+5);
    w=submitRun(w,ids.prior,now-12*day+6);
    w={...w,questionAttempts:w.questionAttempts.map(a=>a.runId===ids.older?{...a,assistance:'unknown'}:a)};
    w=startRun(w,collections[2],'test',[recent,written],0,now-2*day);ids.recent=w.assessmentRuns.at(-1).id;
    w=answerRun(w,ids.recent,recent.id,['a'],now-2*day+1);w=answerRun(w,ids.recent,written.id,['My explanation mentions A.'],now-2*day+2);w=submitRun(w,ids.recent,now-2*day+3);
    w={...w,questionCollections:w.questionCollections.map(collection=>collection.id==='old-collection'?{...collection,title:'SYNTHETIC renamed current collection'}:collection)};
    const saved=await exportBackup(w,async()=>undefined);
    export default {blob:saved.blob,ids,titles,sourceTitle:source.title,quote:source.excerpt};
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}
async function saved() { await expect(page.locator(".save-bar")).toContainText("Saved on this device"); }
async function snapshot() { await saved(); return page.evaluate("(async()=>{" + snapshotScript + "})()"); }
async function metric(label, value) {
  const row = page.getByRole("region", { name: "Quiz activity", exact: true }).locator(".quiz-activity-stats > div")
    .filter({ has: page.getByText(label, { exact: true }) });
  await expect(row).toHaveCount(1);
  await expect(row.locator("dd")).toHaveText(value);
}
async function tabTo(locator) {
  for (let i = 0; i < 140; i++) {
    if (await locator.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Progress period control was not reachable with Tab.");
}

try {
  const data = await fixture();
  const backup = join(output, "quiz-only-synthetic.lumen.zip");
  await writeFile(backup, new Uint8Array(await data.blob.arrayBuffer()));
  report.fixture = backup;
  report.runIds = data.ids;
  const reservation = createServer();
  await new Promise((done, reject) => { reservation.once("error", reject); reservation.listen(port, "127.0.0.1", done); });
  await new Promise((done) => reservation.close(done));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
  });
  server.on("error", (error) => { serverError = error.message; });
  server.stderr.on("data", (chunk) => { serverError = (serverError + chunk).slice(-8192); });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(`Preview exited early: ${serverError}`);
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch { /* Starting. */ }
    await delay(100);
  }
  assert.ok(ready, `Dedicated preview did not start: ${serverError}`);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block", acceptDownloads: true });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved();
  const initial = await snapshot();
  assert.equal(initial.workspace.sessions.length, 0);
  assert.equal(initial.workspace.reviews.length, 0);
  await openSidebarPage(page, "Progress");
  const activity = page.getByRole("region", { name: "Quiz activity", exact: true });
  await expect(page.getByRole("heading", { name: "Progress", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your first session starts here", exact: true })).toHaveCount(0);
  await expect(activity.getByRole("button", { name: "7 days", exact: true })).toHaveAttribute("aria-pressed", "true");
  await metric("Scored responses", "1/1 correct (100%)");
  await metric("Distinct scored questions", "1");
  await metric("Quiz sessions", "1");
  await metric("Awaiting rubric marking", "1");
  await metric("Assisted responses", "0");
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.older}`, exact: true })).toHaveCount(0);
  await expect(activity.getByRole("figure", { name: "Daily quiz responses" }).getByRole("listitem")).toHaveCount(7);
  await expect(activity.getByRole("listitem", {name: /1 of 1 correct$/})).toHaveCount(1);
  await expect(page.getByText("No card practice recorded yet.", {exact:true})).toBeVisible();
  pass("quiz-only learner sees recent quiz progress and pending written marks without the card-history empty state");

  await tabTo(activity.getByRole("button", { name: "30 days", exact: true }));
  await page.keyboard.press("Space");
  await expect(activity.getByRole("button", { name: "30 days", exact: true })).toHaveAttribute("aria-pressed", "true");
  await metric("Scored responses", "2/3 correct (67%)");
  await metric("Quiz sessions", "2");
  await metric("Assisted responses", "2");
  await expect(activity.getByText("Independence unknown", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.prior}`, exact: true })).toBeVisible();
  const trend = activity.getByRole("figure", { name: "Quiz responses by five-day period" });
  await expect(trend.getByRole("listitem")).toHaveCount(6);
  await expect(trend.getByRole("listitem", { name: /1 of 2 correct$/ })).toHaveCount(1);
  await expect(trend.getByRole("listitem", { name: /1 of 1 correct$/ })).toHaveCount(1);
  await trend.screenshot({path: join(output, "thirty-day-trend.png")});
  pass("daily and five-day quiz trends reconcile with the period totals");
  await tabTo(activity.getByRole("button", { name: "All time", exact: true }));
  await page.keyboard.press("Enter");
  await expect(activity.getByRole("button", { name: "All time", exact: true })).toHaveAttribute("aria-pressed", "true");
  await metric("Scored responses", "3/4 correct (75%)");
  await metric("Distinct scored questions", "3");
  await metric("Assisted responses", "2");
  await metric("Independence unknown", "1");
  await expect(activity.getByText(/Practice totals count every check, including retries/)).toBeVisible();
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.older}`, exact: true })).toContainText("1 independence unknown");
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.prior}`, exact: true })).toContainText("2 assisted");
  await metric("Quiz sessions", "3");
  await metric("Awaiting rubric marking", "1");
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.older}`, exact: true })).toBeVisible();
  await page.screenshot({ path: join(output, "progress-all-time.png"), fullPage: true });
  pass("keyboard period controls include All time and show independently expected window-scoped counts");

  await page.getByRole("button", { name: `Review quiz: ${data.titles.prior}`, exact: true }).click();
  await expect(page.locator(".quiz-summary")).toContainText("0 of 1 correct");
  await page.getByRole("button", { name: "Back to Progress", exact: true }).click();
  await metric("Scored responses", "3/4 correct (75%)");
  pass("unknown independence is distinct from real help and retry activity differs honestly from first-check summary");
  await page.getByRole("button", { name: `Review quiz: ${data.titles.older}`, exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to Progress", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await expect(page.locator(".quiz-review")).toContainText("SYNTHETIC older question: choose A.");
  await page.locator(".quiz-review").getByRole("button", { name: `Read source · ${data.sourceTitle}`, exact: true }).click();
  await expect(page.getByRole("region", { name: "Cited passage", exact: true })).toContainText(data.quote);
  await page.getByRole("button", { name: "Return to quiz", exact: true }).click();
  await expect(page.locator(".quiz-review")).toContainText("SYNTHETIC older question: choose A.");
  await page.getByRole("button", { name: "Back to Progress", exact: true }).click();
  await expect(activity.getByRole("button", { name: "All time", exact: true })).toHaveAttribute("aria-pressed", "true");
  await metric("Scored responses", "3/4 correct (75%)");
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.older}`, exact: true })).toBeVisible();
  pass("saved run drills down through its original source and returns to Progress with All time retained");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(activity.getByRole("button", { name: "All time", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: `Review quiz: ${data.titles.recent}`, exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "Phone Progress must not overflow horizontally.");
  await page.screenshot({ path: join(output, "progress-phone.png"), fullPage: true });
  pass("phone layout keeps period controls and long saved quiz titles reachable without horizontal overflow");

  await page.reload();
  await saved();
  await expect(activity.getByRole("button", { name: "All time", exact: true })).toHaveAttribute("aria-pressed", "true");
  const final = await snapshot();
  for (const field of ["assessmentRuns", "questionAttempts", "questionMarks", "sessions", "reviews"])
    assert.deepEqual(final.workspace[field], initial.workspace[field], `${field} changed during read-only Progress navigation`);
  assert.deepEqual(errors, []);
  pass("Progress period survives reload and drilldown leaves saved grading history unchanged");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.error = error.stack || String(error);
  if (page) await page.screenshot({ path: join(output, "failure.png"), fullPage: true }).catch(() => {});
  console.error(report.error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await Promise.race([stopped, delay(2000)]);
  }
  report.finished = new Date().toISOString();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log("Evidence retained in", output);
}

