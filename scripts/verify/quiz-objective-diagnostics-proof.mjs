// Run after npm run build: node scripts/verify/quiz-objective-diagnostics-proof.mjs

// Synthetic historical data only, isolated Chrome profile and dedicated port.

import assert from "node:assert/strict";

import { spawn } from "node:child_process";

import { once } from "node:events";

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { createServer } from "node:net";

import { join, resolve } from "node:path";

import { setTimeout as delay } from "node:timers/promises";

import { build } from "esbuild";

import { chromium } from "playwright";

import { expect } from "@playwright/test";

import { openSidebarPage } from "./sidebar-nav.mjs";

import { snapshotScript } from "./workspace-snapshot.mjs";



const port = Number(process.env.LUMEN_OBJECTIVE_DIAGNOSTICS_PORT || 5219);

assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");

const origin = `http://127.0.0.1:${port}`;

await mkdir("work", { recursive: true });

const output = await mkdtemp(resolve("work/quiz-objective-diagnostics-proof-"));

const fixture = join(output, "review-pages-synthetic.json");

const runId = "review-pages-run", sourceId = "review-pages-source";

const sourceTitle = "SYNTHETIC review page source";

const passages = Array.from({ length: 25 }, (_, index) => `SYNTHETIC cited passage ${index + 1}: option A is the fixture answer.`);

const items = passages.map((excerpt, index) => ({

  id: `review-pages-${index + 1}`, revision: 1, prompt: `SYNTHETIC review question ${index + 1}: choose option A.`, format: "single-choice", rule: "exact-set-v1",

  options: [{ id: "a", text: `Synthetic A ${index + 1}`, rationale: "SYNTHETIC correct option." }, { id: "b", text: `Synthetic B ${index + 1}`, rationale: "SYNTHETIC incorrect option." }],

  key: ["a"], explanation: "SYNTHETIC explanation: option A is correct.", hints: [], source: { id: sourceId, revision: "r1", title: sourceTitle, excerpt },

}));

const assignmentId = "synthetic-course-objective";
for (const item of items.slice(1)) item.objectiveId = assignmentId;

const compiled = await build({stdin:{contents:'export { reviewedObjectiveLink } from "./emt-objectives"; export { place } from "./emt"; export { saveCourseGraph } from "./course-graph";',resolveDir:resolve("src"),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});

const { reviewedObjectiveLink, place, saveCourseGraph } = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));

function link(q, id) { return reviewedObjectiveLink(place(q,{id:"saved",title:"Saved"}),{id,kind:"knowledge",text:`SYNTHETIC objective ${id}`},sourceId,"r1"); }

items[2] = {...items[2],format:"short-answer",rule:"self-marked-rubric-v1",options:[{id:"p",text:"Mentions Alpha",rationale:"Synthetic rubric"}],key:["p"]};

items[0].meta={objectiveLinks:[link(items[0],"Alpha")]};

items[1].meta={objectiveLinks:[link(items[1],"Alpha"),link(items[1],"Beta")]};

items[2].meta={objectiveLinks:[link(items[2],"Beta")]};

items[3].meta={objectiveLinks:[link(items[3],"Alpha")]};

items[3].prompt += " Changed after its link review.";

for(let i=6;i<items.length;i++) items[i].meta={objectiveLinks:[link(items[i],"Alpha")]};
const submitted = Date.now() - 30000;

const attempts = Array.from({length:25},(_,i)=>i).filter(i=>i!==2).map(index => ({id:`objective-attempt-${index}`,runId,collectionId:"review-pages-collection",snapshot:items[index],response:index===4?[]:[index===0?"a":"b"],correct:index===0,time:submitted,assistance:"none",eventIds:[]}));

const { preferences } = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8")).workspace;

let workspace = { schema: 1, preferences, sets: [], folders: [], reviews: [], sessions: [], notes: [], courses: [], evidence: [],

  sources: [{ id: sourceId, title: sourceTitle, author: "Synthetic fixture", location: "synthetic", kind: "text", current: "r1", missing: false,

    revisions: [{ id: "r1", text: passages.join("\n\n"), original: passages.join("\n\n"), name: "synthetic.txt", created: 1, modified: 1 }] }],

  questionCollections: [{ id: "review-pages-collection", title: "SYNTHETIC objective diagnostic result", items: items.map((item, index) => index === 21 ? { ...item, meta: { status: "retired" } } : item), updated: 1 }],

  assessmentRuns: [{ id: runId, collectionId: "review-pages-collection", title: "SYNTHETIC objective diagnostic result", mode: "test", items,

    responses: {...Object.fromEntries(attempts.map((attempt) => [attempt.snapshot.id, attempt.response])),[items[2].id]:["SYNTHETIC written answer"]}, events: [], started: submitted - 60000, submitted,

    attemptIds: attempts.map((attempt) => attempt.id), score: 1, denominator: 24, flags: [] }], questionAttempts: attempts };

const course = { id: "proof-course", title: "Synthetic science", subject: "Science", description: "", objectives: [] };
workspace.courses.push(course);
workspace = saveCourseGraph(workspace, course, {
  units: [{ id: "unit", title: "Synthetic unit", objectiveIds: [assignmentId] }],
  objectives: [{ id: assignmentId, title: "Read evidence", sourceId, sourceRevision: "r1" }],
  prerequisites: {}, artifacts: {},
});
const independentRunId = runId + "-independent";
const independentAttempts = attempts.map(a => ({...a,id:a.id+"-independent",runId:independentRunId}));
workspace.assessmentRuns.push({...workspace.assessmentRuns[0],id:independentRunId,title:"SYNTHETIC independent result",attemptIds:independentAttempts.map(a=>a.id)});
workspace.questionAttempts.push(...independentAttempts);
await writeFile(fixture, JSON.stringify({ format: "lumen-backup", version: 1, exported: new Date().toISOString(), workspace }));



const checks = [], errors = [];

const report = { origin, output, fixture, checks, errors, started: new Date().toISOString() };

let browser, server, page;

const pass = (label) => { checks.push(label); console.log("PASS", label); };

async function saved() { await expect(page.locator(".save-bar")).toContainText("Saved on this device"); }

async function snapshot() { await saved(); return page.evaluate("(async()=>{" + snapshotScript + "})()"); }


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

  await expect(page.getByRole("heading", {name:"1 of 24 correct so far",exact:true})).toBeVisible();

  const before=await snapshot();

  const mode=page.getByRole("combobox",{name:"Diagnostic grouping",exact:true});

  await expect(mode).toHaveValue("topic");

  await mode.selectOption("assignment");
  const assigned = page.getByRole("region", {name:"Results by assigned course objective"});
  const assignedRow = assigned.getByRole("row").filter({has:page.getByRole("rowheader",{name:"Synthetic science · Read evidence",exact:true})});
  await expect(assigned.getByRole("rowheader",{name:"No assigned course objective"})).toBeVisible();
  const assignedCounts = assignedRow.locator("td");
  await expect(assignedCounts.nth(0)).toHaveText("0");
  await expect(assignedCounts.nth(1)).toContainText("23");
  await expect(assignedCounts.nth(2)).toHaveText("1");
  await expect(assignedCounts.nth(3)).toHaveText("24");

  await assignedRow.getByRole("button",{name:/Review missed answers/}).click();
  await expect(page.getByRole("combobox",{name:"Result review topic"})).toHaveValue("assignment:id:" + assignmentId);
  const csvDownload = page.waitForEvent("download");
  await page.getByRole("button", {name:"Export these answers as CSV (23)",exact:true}).click();
  const downloadedCsv = await csvDownload;
  assert.equal(downloadedCsv.suggestedFilename(), "quiz-answer-review.csv");
  const csvText = await readFile(await downloadedCsv.path(), "utf8");
  // Fixture values contain no commas/quotes/newlines, so this directly checks
  // actual downloaded row membership rather than only the filename or button.
  const csvLines = csvText.trimEnd().split(/\r?\n/);
  assert.equal(csvLines[0], "question_number,question_text,result,submitted_answer,source_title,source_revision,source_page");
  const csvRows = csvLines.slice(1).map(line => line.split(","));
  const expectedAssignedNumbers = Array.from({length:24},(_,i)=>i+2).filter(n=>n!==3);
  assert.deepEqual(csvRows.map(row=>Number(row[0])),expectedAssignedNumbers);
  assert.equal(csvRows.find(row=>row[0]==="5")[2],"Blank");
  assert.equal(csvRows.find(row=>row[0]==="2")[3],"Synthetic B 2");
  assert.ok(csvRows.every(row=>row[4]===sourceTitle && row[5]==="r1"));
  await writeFile(join(output,"assigned-misses.csv"),csvText);
  pass("assigned-objective CSV exports all23filtered historical misses across pages with original numbering, exact answers/revision and separate blank/pending handling");
  const assignedCard = page.locator(".quiz-review").first();
  const assignedHeading = await assignedCard.getByRole("heading").first().innerText();
  await assignedCard.getByRole("button",{name:`Read source · ${sourceTitle}`,exact:true}).click();
  await page.reload();
  await page.getByRole("button",{name:"Return to quiz",exact:true}).click();
  await expect(mode).toHaveValue("assignment");
  await expect(page.getByRole("heading",{name:assignedHeading,exact:true})).toBeFocused();
  pass("a course assignment opens missed answers and survives a source reload with exact question focus");
  await mode.selectOption("topic");
  // ArrowDown opens the native popup on macOS instead of changing the value, so select explicitly.
  await mode.selectOption("objective");
  await expect(mode).toHaveValue("objective");

  const region=page.getByRole("region",{name:"Results by saved learning objective",exact:true});

  const alpha=region.getByRole("row").filter({has:page.getByRole("rowheader",{name:"SYNTHETIC objective Alpha · saved revision r1",exact:true})});

  const beta=region.getByRole("row").filter({has:page.getByRole("rowheader",{name:"SYNTHETIC objective Beta · saved revision r1",exact:true})});

  assert.deepEqual(await alpha.locator("td").allTextContents(),["1","20","0","21","All answersMissed (20)"]);

  assert.deepEqual(await beta.locator("td").allTextContents(),["0","1","1","2","All answersMissed (1)"]);

  await expect(region.getByRole("rowheader",{name:"No saved objective link",exact:true})).toBeVisible();

  await expect(region.getByRole("rowheader",{name:"Stale saved objective links",exact:true})).toBeVisible();

  pass("optional objective grouping keeps default topic view and reports frozen overlapping objectives with separate pending, stale and unlinked counts");

  await alpha.getByRole("button",{name:/Review missed answers/}).click();
  await expect(page.locator(".quiz-review")).toHaveCount(10);
  await page.getByRole("navigation",{name:"Answer review pages",exact:true}).getByRole("button",{name:"Next questions",exact:true}).click();
  const selected=await page.getByRole("combobox",{name:"Result review topic",exact:true}).inputValue();
  assert.ok(selected.startsWith("objective:"));
  const card=page.locator(".quiz-review").filter({has:page.getByRole("heading",{name:"Question 24 · Missed",exact:true})});
  await card.getByRole("button",{name:`Read source · ${sourceTitle}`,exact:true}).click();
  await expect(page.getByRole("region",{name:"Cited passage",exact:true})).toContainText(passages[23]);
  const handoff=await page.evaluate(()=>sessionStorage.getItem("lumen.quiz-citation-view.v1"));
  assert.ok(handoff && !handoff.includes("objective Alpha") && !handoff.includes("cited passage"));
  await page.reload();
  await expect(page.getByRole("region",{name:"Cited passage",exact:true})).toContainText(passages[23]);
  await page.getByRole("button",{name:"Return to quiz",exact:true}).click();
  await expect(page.getByRole("combobox",{name:"Result review topic",exact:true})).toHaveValue(selected);
  await expect(page.getByRole("combobox",{name:"Result review filter",exact:true})).toHaveValue("missed");
  await expect(mode).toHaveValue("objective");
  await expect(page.getByRole("heading",{name:"Question 24 · Missed",exact:true})).toBeFocused();
  await expect(page.locator(".quiz-review")).toHaveCount(10);
  const returnedUrl=page.url();
  pass("later-page objective missed review survives source-page reload, preserving opaque scope, filter, grouping and original question focus");
  await page.reload();
  await expect(page.getByRole("combobox",{name:"Result review topic",exact:true})).toHaveValue(selected);
  await expect(page.getByRole("combobox",{name:"Result review filter",exact:true})).toHaveValue("missed");
  await expect(mode).toHaveValue("objective");
  await expect(page.getByRole("heading",{name:"Question 24 · Missed",exact:true})).toBeFocused();
  await expect(page.locator(".quiz-review")).toHaveCount(10);
  assert.equal(page.url(),returnedUrl);
  pass("reloading the returned saved result retains the exact scoped page, grouping, filter and cited question in the same tab");
  await page.goto(`${origin}/#page=quiz&run=${encodeURIComponent(independentRunId)}`);
  await page.getByRole("button",{name:"Review answers",exact:true}).click();
  await expect(page.getByRole("combobox",{name:"Result review topic",exact:true})).toHaveValue("all");
  await expect(page.getByRole("combobox",{name:"Result review filter",exact:true})).toHaveValue("all");
  await expect(mode).toHaveValue("topic");
  await expect(page.getByRole("heading",{name:"Question 1 · Correct",exact:true})).toBeVisible();
  await page.goto(returnedUrl);
  await expect(page.getByRole("combobox",{name:"Result review topic",exact:true})).toHaveValue(selected);
  await expect(page.getByRole("heading",{name:"Question 24 · Missed",exact:true})).toBeFocused();
  pass("the next independent saved result starts with ordinary defaults without corrupting the exact citation-return view");

  await page.getByRole("combobox",{name:"Result review filter",exact:true}).selectOption("pending");

  await page.getByRole("combobox",{name:"Result review topic",exact:true}).selectOption({label:"SYNTHETIC objective Beta · saved revision r1"});

  await expect(page.locator(".quiz-review h3")).toHaveText("Question 3 · Awaiting mark");

  await page.getByRole("combobox",{name:"Result review filter",exact:true}).selectOption("all");

  await page.getByRole("combobox",{name:"Result review topic",exact:true}).selectOption({label:"Stale saved objective links"});

  await expect(page.locator(".quiz-review h3")).toHaveText("Question 4 · Missed");

  await page.getByRole("combobox",{name:"Result review topic",exact:true}).selectOption({label:"No saved objective link"});

  await expect(page.getByRole("heading",{name:"Question 5 · Missed · Unanswered",exact:true})).toBeVisible();
  await expect(page.locator(".quiz-review")).toHaveCount(2);

  await page.setViewportSize({width:320,height:800});

  await expect(mode).toBeVisible();

  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Objective view overflows phone width");

  await page.screenshot({path:join(output,"objective-phone.png"),fullPage:true});

  const independent=await browser.newContext({viewport:{width:1280,height:900}});
  const direct=await independent.newPage();
  await direct.goto(origin);
  await expect(direct.locator(".save-bar")).toContainText("Saved on this device");
  await openSidebarPage(direct,"Settings & backup");
  await direct.locator("input[type=file]").setInputFiles(fixture);
  await direct.getByRole("button",{name:"Restore validated backup",exact:true}).click();
  await expect(direct.locator(".save-bar")).toContainText("Saved on this device");
  await direct.goto(returnedUrl);
  await expect(direct.getByRole("combobox",{name:"Result review topic",exact:true})).toHaveValue("all");
  await expect(direct.getByRole("combobox",{name:"Result review filter",exact:true})).toHaveValue("all");
  await expect(direct.getByRole("combobox",{name:"Diagnostic grouping",exact:true})).toHaveValue("topic");
  await expect(direct.getByRole("heading",{name:"Question 24 · Missed",exact:true})).toBeFocused();
  await independent.close();
  pass("a copied return URL in an independent context opens the correct original question with ordinary default filters");
  assert.deepEqual((await snapshot()).workspace,before.workspace);

  assert.deepEqual(errors,[]);

  pass("pending, stale and unlinked review filters preserve frozen history and score; 320px controls remain reachable without page overflow");

  await page.getByRole("combobox",{name:"Result review topic",exact:true}).selectOption("assignment:id:"+assignmentId);
  await page.getByRole("combobox",{name:"Result review filter",exact:true}).selectOption("missed");
  await expect(page.getByRole("button",{name:"Practice these questions (22)",exact:true})).toBeEnabled();
  const beforeFollowup = await snapshot();
  await page.getByRole("button",{name:"Practice these questions (22)",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Question 1 of 22",exact:true})).toBeVisible();
  const afterFollowup = await snapshot();
  const followup = afterFollowup.workspace.assessmentRuns.at(-1);
  const expectedPracticeIds = items.filter((item,index)=>index>0 && index!==2 && index!==21).map(item=>item.id);
  assert.equal(followup.mode,"practice");
  assert.deepEqual(followup.items.map(item=>item.id).sort(),expectedPracticeIds.sort());
  assert.ok(followup.items.every(item=>item.objectiveId===assignmentId));
  assert.deepEqual(followup.responses,{});
  assert.deepEqual(afterFollowup.workspace.questionAttempts,beforeFollowup.workspace.questionAttempts);
  for(const original of beforeFollowup.workspace.assessmentRuns)
    assert.deepEqual(afterFollowup.workspace.assessmentRuns.find(run=>run.id===original.id),original);
  await expect(page.locator(".quiz-rationale, .quiz-result")).toHaveCount(0);
  assert.deepEqual(errors,[]);
  pass("assigned-objective follow-up launches exactly22current reviewed questions from the same assignment, skipping pending/retired items without changing original scores or attempt history");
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

