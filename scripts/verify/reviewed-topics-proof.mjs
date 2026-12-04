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

const port = Number(process.env.LUMEN_REVIEWED_TOPICS_PORT || 5237);
assert.ok(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173,
  "Use an isolated preview port, never 5173.",
);
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_REVIEWED_TOPICS_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/reviewed-topics-proof-"));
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
      sourcefile: "reviewed-topics-fixture.ts",
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
    import { blank } from './src/model';
    import { newItem,saveCollection,startRun,answerRun,submitRun } from './src/assessment';
    import { saveCourseGraph } from './src/course-graph';
    import { exportBackup } from './src/backup';
    let w=blank();
    const binding=id=>({id,revision:'r1',title:'SYNTHETIC '+id,excerpt:'SYNTHETIC '+id+' passage.'});
    for(const id of ['source-a','source-b']){const s=binding(id);w.sources.push({id,title:s.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:s.excerpt,original:s.excerpt,name:'fixture.txt',created:1,modified:1}]})}
    const q=(id,source='source-a')=>({...newItem(binding(source)),id,prompt:'SYNTHETIC '+id,options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Wrong'}],key:['a'],explanation:'Alpha is supported.',meta:{status:'reviewed',starred:id==='a2'}});
    const alpha={id:'alpha',title:'SYNTHETIC Alpha topic',items:[q('a1'),q('a2'),q('a3'),q('a4')],updated:1};w=saveCollection(w,alpha);
    w=startRun(w,alpha,'test',alpha.items,0,100);const oldRunId=w.assessmentRuns.at(-1).id;
    for(const item of alpha.items)w=answerRun(w,oldRunId,item.id,[item.id==='a1'?'b':'a'],101);w=submitRun(w,oldRunId,102);
    w=saveCollection(w,{...w.questionCollections[0],items:w.questionCollections[0].items.map(item=>item.id==='a3'?{...item,prompt:'SYNTHETIC changed a3 demand'}:item.id==='a4'?{...item,meta:{...item.meta,status:'retired'}}:item)});
    w=saveCollection(w,{id:'beta',title:'SYNTHETIC Beta topic',items:[q('beta')],updated:1});
    for(let i=1;i<=12;i++)w=saveCollection(w,{id:'extra-'+i,title:'SYNTHETIC Topic '+String(i).padStart(2,'0'),items:[q('extra-'+i)],updated:1});
    w=saveCollection(w,{id:'outside',title:'SYNTHETIC Outside course topic',items:[q('outside','source-b')],updated:1});
    w.courses=[{id:'course-a',title:'SYNTHETIC Course A',subject:'Fixture',description:'',objectives:[]},{id:'course-b',title:'SYNTHETIC Course B',subject:'Fixture',description:'',objectives:[]}];
    for(const [i,source]of ['source-a','source-b'].entries())w=saveCourseGraph(w,w.courses[i],{units:[{id:'u',title:'Unit',objectiveIds:['o']}],objectives:[{id:'o',title:'Synthetic objective',sourceId:source,sourceRevision:'r1'}],prerequisites:{},artifacts:{}});
    export default {blob:(await exportBackup(w,async()=>undefined)).blob,oldRunId};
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
  for (let i = 0; i < 160; i++) {
    if (await locator.evaluate((e) => e === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Control was not reachable with Tab");
}
async function activate(locator) {
  await tabTo(locator);
  await page.keyboard.press("Enter");
}
try {
  const data = await fixture(),
    blob = data.blob,
    backup = join(output, "synthetic-reviewed-topics.lumen.zip");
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
  { const customize = page.locator("details.quiz-customize"); await customize.waitFor({ state: "attached" }); if (!await customize.evaluate(e => e.open)) await customize.locator(":scope > summary").click(); }
  const builder = page.getByRole("region", { name: "Build a practice session", exact: true });
  const course = builder.getByRole("combobox", { name: "Practice course", exact: true }),
    collection = builder.getByRole("combobox", { name: "Practice collection", exact: true });
  await course.selectOption("course-a");
  await collection.selectOption("beta");
  const query = builder.getByRole("searchbox", { name: "Find questions", exact: true });
  await builder.getByRole("combobox", { name: "Question format", exact: true }).selectOption("single-choice");
  await query.fill("a2");
  await builder.getByRole("combobox", { name: "Practice history", exact: true }).selectOption("seen");
  await builder.getByRole("checkbox", { name: "Starred questions only", exact: true }).check();
  await builder.getByRole("spinbutton", { name: "Questions in session", exact: true }).fill("2");
  await builder.getByRole("combobox", { name: "Session feedback", exact: true }).selectOption("test");
  await builder
    .getByRole("spinbutton", { name: "Time limit (minutes, 0 for untimed)", exact: true })
    .fill("7");
  await builder
    .getByRole("checkbox", { name: "Shuffle questions before selecting the session", exact: true })
    .uncheck();
  const summary = builder.getByText("Browse reviewed topics (14)", { exact: true });
  await activate(summary);
  const topicBrowser = builder.getByRole("region", { name: "Reviewed topic browser", exact: true });
  await expect(
    topicBrowser.getByRole("list", { name: "Reviewed topics", exact: true }).getByRole("listitem"),
  ).toHaveCount(10);
  await activate(topicBrowser.getByRole("button", { name: "Next questions", exact: true }));
  await expect(topicBrowser.getByRole("status")).toHaveText("Topics 11 to 14 of 14");
  const topicSearch = topicBrowser.getByRole("searchbox", { name: "Find reviewed topics", exact: true });
  await tabTo(topicSearch);
  await page.keyboard.type("Outside");
  await expect(topicBrowser.getByRole("status")).toHaveText("No reviewed topics match this search.");
  await activate(topicBrowser.getByRole("button", { name: "Clear topic search", exact: true }));
  await expect(collection).toHaveValue("beta");
  await expect(query).toHaveValue("a2");
  await tabTo(topicSearch);
  await page.keyboard.type("alpha");
  const alpha = topicBrowser.getByRole("listitem");
  await expect(alpha).toContainText("2/3 current questions tried");
  await expect(alpha).toContainText("1 missed last time");
  await page.screenshot({ path: join(output, "topic-browser-desktop.png"), fullPage: true });
  await activate(
    topicBrowser.getByRole("button", { name: "Choose topic: SYNTHETIC Alpha topic", exact: true }),
  );
  const preview = builder.getByRole("status", { name: "Session question preview", exact: true });
  await expect(preview).toBeFocused();
  await expect(preview).toContainText("1 matching reviewed question");
  await expect(collection).toHaveValue("alpha");
  await expect(course).toHaveValue("course-a");
  await expect(query).toHaveValue("a2");
  await expect(builder.getByRole("combobox", { name: "Question format", exact: true })).toHaveValue(
    "single-choice",
  );
  await expect(builder.getByRole("combobox", { name: "Practice history", exact: true })).toHaveValue("seen");
  await expect(builder.getByRole("checkbox", { name: "Starred questions only", exact: true })).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await activate(builder.getByRole("button", { name: "Refine this topic", exact: true }));
  await expect(query).toBeFocused();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("no matching question");
  await expect(preview).toContainText("0 matching reviewed questions");
  await page.reload();
  await saved();
  await expect(collection).toHaveValue("alpha");
  await expect(course).toHaveValue("course-a");
  await expect(query).toHaveValue("no matching question");
  await activate(builder.getByRole("button", { name: "Reset question filters", exact: true }));
  await expect(collection).toHaveValue("");
  await expect(course).toHaveValue("course-a");
  await expect(preview).toContainText("16 matching reviewed questions");
  await activate(summary);
  await topicSearch.fill("Alpha");
  await activate(
    topicBrowser.getByRole("button", { name: "Choose topic: SYNTHETIC Alpha topic", exact: true }),
  );
  await activate(builder.getByRole("button", { name: "Refine this topic", exact: true }));
  await page.keyboard.type("a2");
  await expect(preview).toContainText("1 matching reviewed question");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await topicBrowser.scrollIntoViewIfNeeded();
  await topicBrowser.screenshot({ path: join(output, "topic-browser-phone.png") });
  await page.reload();
  await saved();
  await expect(collection).toHaveValue("alpha");
  await expect(course).toHaveValue("course-a");
  await expect(query).toHaveValue("a2");
  await expect(builder.getByRole("spinbutton", { name: "Questions in session", exact: true })).toHaveValue(
    "2",
  );
  await expect(builder.getByRole("combobox", { name: "Session feedback", exact: true })).toHaveValue("test");
  await expect(
    builder.getByRole("spinbutton", { name: "Time limit (minutes, 0 for untimed)", exact: true }),
  ).toHaveValue("7");
  await expect(
    builder.getByRole("checkbox", { name: "Shuffle questions before selecting the session", exact: true }),
  ).not.toBeChecked();
  await activate(builder.getByRole("button", { name: "Start test", exact: true }));
  const final = await snapshot(),
    run = final.workspace.assessmentRuns.at(-1);
  assert.deepEqual(
    run.items.map((q) => q.id),
    ["a2"],
  );
  assert.equal(run.collectionId, "quiz:learner-course:course-a");
  assert.equal(run.mode, "test");
  assert.equal(run.deadline - run.started, 7 * 60000);
  assert.deepEqual(final.workspace.assessmentRuns[0], initial.workspace.assessmentRuns[0]);
  assert.deepEqual(final.workspace.questionAttempts, initial.workspace.questionAttempts);
  assert.deepEqual(errors, []);
  pass(
    "searchable paged topic list shows current demand-bound tried/missed counts and excludes outside-course topics; choosing changes only topic and keeps zero-match recovery",
  );
  pass(
    "keyboard and phone choose/refine flow survives reload and launches exact course question with preserved count/order/feedback/timer and frozen history",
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
