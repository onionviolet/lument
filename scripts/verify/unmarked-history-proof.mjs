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

const port = Number(process.env.LUMEN_UNMARKED_HISTORY_PORT || 5239);
assert.ok(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173,
  "Use an isolated preview port, never 5173.",
);
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_UNMARKED_HISTORY_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/unmarked-history-proof-"));
const checks = [],
  errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => {
  checks.push(label);
  console.log("PASS", label);
};
let browser, server, page;

async function fixture() {
  const result = await build({
    stdin: {
      sourcefile: "unmarked-history-fixture.ts",
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
    import { blank } from './src/model';
    import { newItem,blankFor,saveCollection,startRun,answerRun,submitRun,setRunNote } from './src/assessment';
    import { exportBackup } from './src/backup';
    let w=blank();const source={id:'s',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC Alpha is supported.'};
    w.sources=[{id:'s',title:source.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:source.excerpt,original:source.excerpt,name:'fixture.txt',created:1,modified:1}]}];
    const choice=i=>({...newItem(source),id:'q'+i,prompt:'SYNTHETIC choice '+(i+1),options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Wrong'}],key:['a'],explanation:'Alpha is supported.'});
    const written=id=>({...blankFor('short-answer',source),id,prompt:'SYNTHETIC explain Alpha '+id,options:[{id:'point',text:'Mentions Alpha',rationale:''}],key:['point'],explanation:'Synthetic model: Alpha is supported.'});
    const items=[...Array.from({length:23},(_,i)=>choice(i)),written('q23'),written('q24')];
    const c={id:'blue',title:'SYNTHETIC Blue notebook',items,updated:1};w=saveCollection(w,c);
    w=startRun(w,c,'test',items,0,100);const main=w.assessmentRuns.at(-1).id;
    for(const q of items)w=answerRun(w,main,q.id,[q.format==='short-answer'?'My Alpha explanation':'a'],101);w=submitRun(w,main,102);w=setRunNote(w,main,'q23',{note:'SYNTHETIC annotation target'});
    const evening={id:'evening',title:'SYNTHETIC Evening review',items:[written('evening-written')],updated:1};w=saveCollection(w,evening);w=startRun(w,evening,'test',evening.items,0,200);const other=w.assessmentRuns.at(-1).id;w=submitRun(answerRun(w,other,'evening-written',['My Alpha response'],201),other,202);
    const ordinary={id:'ordinary',title:'SYNTHETIC ordinary result',items:[choice(50)],updated:1};w=saveCollection(w,ordinary);w=startRun(w,ordinary,'test',ordinary.items,0,300);const settled=w.assessmentRuns.at(-1).id;w=submitRun(answerRun(w,settled,'q50',['a'],301),settled,302);
    export default {blob:(await exportBackup(w,async()=>undefined)).blob,main,other,settled};
  `,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  return (
    await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"))
  ).default;
}
async function saved() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function snapshot() {
  await saved();
  return page.evaluate("(async()=>{" + snapshotScript + "})()");
}
async function tabTo(locator) {
  await expect(locator).toHaveCount(1);
  for (let i = 0; i < 180; i++) {
    if (await locator.evaluate((e) => e === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Control not reachable with Tab");
}
async function activate(locator) {
  await tabTo(locator);
  await page.keyboard.press("Enter");
}
try {
  const data = await fixture(),
    blob = data.blob,
    backup = join(output, "synthetic-unmarked-history.lumen.zip");
  await writeFile(backup, new Uint8Array(await blob.arrayBuffer()));
  const reservation = createServer();
  await new Promise((done, reject) => {
    reservation.once("error", reject);
    reservation.listen(port, "127.0.0.1", done);
  });
  await new Promise((done) => reservation.close(done));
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
      dist,
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Preview exited");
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
  page = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" })
  ).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved();
  const initial = await snapshot();
  await openSidebarPage(page, "Practice quizzes");
  const past = page.getByText("Past quizzes and results", { exact: true });
  const only = page.getByRole("checkbox", { name: "Awaiting my mark", exact: true });
  async function openPending() {
    if (!(await past.locator("..").evaluate((e) => e.open))) await activate(past);
    if (!(await only.isChecked())) {
      await tabTo(only);
      await page.keyboard.press("Space");
    }
  }
  await activate(past);
  await expect(
    page.getByRole("button", { name: "Review results: SYNTHETIC ordinary result", exact: true }),
  ).toBeVisible();
  await openPending();
  await expect(
    page.getByRole("button", { name: "Review results: SYNTHETIC ordinary result", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Review unmarked answers:/ })).toHaveCount(2);
  const title = page.getByRole("searchbox", { name: "Find past quizzes", exact: true });
  await title.fill("Blue");
  await expect(page.getByRole("button", { name: /^Review unmarked answers:/ })).toHaveCount(1);
  const action = page.getByRole("button", {
    name: "Review unmarked answers: SYNTHETIC Blue notebook",
    exact: true,
  });
  await activate(action);
  const filter = page.getByRole("combobox", { name: "Result review filter", exact: true });
  const question24 = page.getByRole("heading", { name: /^Question 24 / });
  await expect(filter).toHaveValue("pending");
  await expect(page.locator(".quiz-review")).toHaveCount(2);
  await expect(question24).toBeFocused();
  await expect(page).toHaveURL(/question=q23/);
  await page.reload();
  await saved();
  await expect(filter).toHaveValue("pending");
  await expect(question24).toBeFocused();
  await expect(page.locator(".quiz-review")).toHaveCount(2);
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  await openPending();
  await page.getByText("Find saved question notes and passages", { exact: true }).click();
  await page
    .getByRole("searchbox", { name: "Find saved annotations", exact: true })
    .fill("annotation target");
  await activate(
    page.getByRole("button", { name: "Open saved question 24: SYNTHETIC Blue notebook", exact: true }),
  );
  await expect(filter).toHaveValue("all");
  await expect(page.locator(".quiz-review")).toHaveCount(5);
  await expect(question24).toBeFocused();
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  await openPending();
  await activate(action);
  await expect(filter).toHaveValue("pending");
  async function markFirst() {
    const card = page
      .locator(".quiz-review")
      .filter({ has: page.getByRole("button", { name: "Save rubric mark", exact: true }) })
      .first();
    await card.getByRole("checkbox", { name: "Mentions Alpha", exact: true }).check();
    await card.getByRole("button", { name: "Save rubric mark", exact: true }).click();
    await saved();
  }
  await markFirst();
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  await openPending();
  await expect(action).toContainText("Review unmarked answers (1)");
  await activate(action);
  await expect(filter).toHaveValue("pending");
  await expect(page.getByRole("heading", { name: /^Question 25 / })).toBeFocused();
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: join(output, "unmarked-answer-phone.png"), fullPage: true });
  await markFirst();
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  await openPending();
  await expect(action).toHaveCount(0);
  await title.fill("");
  await expect(page.getByRole("button", { name: /^Review unmarked answers:/ })).toHaveCount(1);
  await activate(
    page.getByRole("button", { name: "Review unmarked answers: SYNTHETIC Evening review", exact: true }),
  );
  await expect(filter).toHaveValue("pending");
  await markFirst();
  await page.getByRole("button", { name: "Back to quizzes", exact: true }).click();
  await openPending();
  await expect(
    page.getByText("No completed quizzes awaiting your mark match this search.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Review unmarked answers:/ })).toHaveCount(0);
  pass(
    "pending history spans unrelated titles, direct late-question pending focus survives reload and leaves annotation launches unchanged; marking removes each settled answer and reaches zero",
  );
  await tabTo(only);
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Review results: SYNTHETIC Blue notebook", exact: true }).click();
  await expect(page.getByRole("heading", { name: "25 of 25 correct", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review answers", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await expect(filter).toHaveValue("all");
  const final = await snapshot();
  assert.deepEqual(final.workspace.assessmentRuns[0].items, initial.workspace.assessmentRuns[0].items);
  assert.deepEqual(
    final.workspace.questionAttempts.slice(0, initial.workspace.questionAttempts.length),
    initial.workspace.questionAttempts,
  );
  assert.equal(final.workspace.questionAttempts.length, initial.workspace.questionAttempts.length + 3);
  assert.deepEqual(errors, []);
  pass(
    "ordinary result defaults and original checked attempts stay intact; only the three explicit rubric marks add grading evidence",
  );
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
