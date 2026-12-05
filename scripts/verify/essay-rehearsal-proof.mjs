// Run after npm run build. XR3: an essay part in a rehearsal draws reviewed short-answer
// questions, is self-marked against the rubric after submit, and counts as awaiting mark
// until then. Synthetic backup restored through the UI. Port 5232 (never 5173, 5192, 5195).
// Output: work/proof-output/essay/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_ESSAY_PORT || 5232);
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/essay");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/essay-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "essay-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { newExamProfile, saveExamProfile } from './src/exam-profile';
    import { exportBackup } from './src/backup';
    import { blankFor, newItem, saveCollection } from './src/assessment';
    let w=blank();
    const src={id:'s',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC.'};
    w.sources=[{id:'s',title:'SYNTHETIC source',location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:'SYNTHETIC.',original:'SYNTHETIC.',name:'s.txt',created:1,modified:1}]}];
    const mc={...newItem(src),id:'mc1',prompt:'SYNTHETIC choice question',options:[{id:'a',text:'Alpha',rationale:'r'},{id:'b',text:'Beta',rationale:'r'}],key:['a'],explanation:'e'};
    const essay={...blankFor('short-answer',src),id:'es1',prompt:'SYNTHETIC essay prompt: explain the idea.',options:[{id:'p1',text:'Names the first synthetic point.',rationale:''},{id:'p2',text:'Names the second synthetic point.',rationale:''}],key:['p1','p2'],explanation:'SYNTHETIC model answer.'};
    w=saveCollection(w,{id:'bank',title:'SYNTHETIC essay bank',items:[mc,essay],updated:1});
    for (const q of w.questionCollections[0].items) q.meta={...q.meta,status:'reviewed'};
    const from='syllabus (synthetic)';
    const k=(value)=>({value,from});
    const p={...newExamProfile('SYNTHETIC essay final',undefined,1,'pe'),parts:[
      {id:'mc',label:'Multiple choice',format:k('single-choice'),count:k(1),points:k(20)},
      {id:'es',label:'Essay',format:k('essay'),count:k(2),points:k(30)}]};
    w=saveExamProfile(w,p);
    export default (await exportBackup(w,async()=>undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const backup = join(tmp, "synthetic-essay.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture()).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: "block" })).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  await page.goto(origin); await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();

  await openSidebarPage(page, "Questions");
  await page.getByLabel("Exam profile").selectOption("pe");
  const rehearsal = page.getByRole("region", { name: "Exam rehearsal" });
  await expect(rehearsal.getByRole("row", { name: /Essay/ })).toContainText("1 of 2");
  await expect(rehearsal).toContainText("Essay: 1 of 2 available");
  await expect(rehearsal).not.toContainText("self-marked later");
  await rehearsal.getByRole("button", { name: "Start rehearsal (2)" }).waitFor();
  await page.screenshot({ path: join(OUT, "essay-preview.png"), fullPage: true });
  pass("an essay part with count 2 is runnable, draws 1 reviewed short answer and names the shortfall");

  await rehearsal.getByRole("button", { name: "Start rehearsal (2)" }).click();
  await expect(page.getByLabel("Go to part")).toBeVisible();
  await page.screenshot({ path: join(OUT, "essay-run-1.png"), fullPage: true });
  // Answer both questions, whichever order they appear in.
  for (let i = 0; i < 2; i++) {
    const text = page.locator("textarea:not([readonly]):visible");
    if (await text.count()) await text.first().fill("SYNTHETIC my essay answer");
    else await page.getByRole("radio").first().check();
    const next = page.getByRole("button", { name: /^Next/ });
    if (await next.count() && await next.first().isEnabled()) await next.first().click();
  }
  await page.screenshot({ path: join(OUT, "essay-run-2.png"), fullPage: true });
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.screenshot({ path: join(OUT, "essay-review.png"), fullPage: true });
  await page.getByRole("button", { name: /Submit/ }).first().click();
  const confirm = page.getByRole("button", { name: /Submit anyway|Confirm|Yes/ });
  if (await confirm.count()) await confirm.first().click();
  await expect(page.getByText("1 awaiting rubric marks")).toBeVisible();
  const byPart = page.getByRole("region", { name: "Results by part" });
  await expect(byPart.getByRole("row", { name: /Essay/ })).toContainText("Not marked yet");
  await expect(byPart.getByRole("row", { name: /Essay/ }).locator('[data-label="Awaiting mark"]')).toHaveText("1");
  await page.screenshot({ path: join(OUT, "essay-results-awaiting.png"), fullPage: true });
  pass("after submit the essay counts as awaiting mark in Results by part");

  await page.getByRole("button", { name: /Mark written answers \(1\)/ }).click();
  await page.getByLabel("Names the first synthetic point.").check();
  await page.getByLabel("Names the second synthetic point.").check();
  await page.getByRole("button", { name: "Save rubric mark" }).click();
  await page.waitForTimeout(500);
  await saved();
  await expect(page.getByRole("region", { name: "Results by part" }).getByRole("row", { name: /Essay/ }).locator('[data-label="Awaiting mark"]')).toHaveText("0");
  await page.screenshot({ path: join(OUT, "essay-results-marked.png"), fullPage: true });
  pass("marking the essay against its rubric moves it out of awaiting mark");
  assert.deepEqual(errors, []);
  console.log(`Essay rehearsal proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
