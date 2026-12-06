// Run after npm run build. XR6: an exam profile's window locks its course's guide.
// XR5: Today proposes a session for an upcoming exam and opens it.
// A synthetic backup (course, guide, profile whose date is today) is built with the
// current model and restored through the UI. Port 5223 (never 5173 or 5192).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_XR6_PORT || 5223);
const origin = `http://127.0.0.1:${port}`;
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/xr6-lock-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;
const pad = (n) => String(n).padStart(2, "0");
const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function fixture(date, later) {
  const bundled = await build({ stdin: { sourcefile: "xr6-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { readFileSync } from 'node:fs';
    import { blank } from './src/model';
    import { importGuide } from './src/guide';
    import { newExamProfile, saveExamProfile } from './src/exam-profile';
    import { exportBackup } from './src/backup';
    import { newItem, saveCollection } from './src/assessment';
    let w=blank();
    w.courses=[{id:'c-syn',title:'SYNTHETIC lock course',subject:'',description:'',objectives:[]}];
    const sheet=JSON.parse(readFileSync('studio/examples/number-theory-review.sheet.json','utf8'));
    w=importGuide(w,sheet,{courseId:'c-syn',review:{name:'number-theory-review.md',text:readFileSync('studio/examples/number-theory-review.md','utf8')}}).workspace;
    const from='syllabus (synthetic)';
    w=saveExamProfile(w,{...newExamProfile('SYNTHETIC midterm','c-syn',1,'p1'),window:{value:{start:'${date}'},from}});
    // XR5: a later exam with no course draws on every question; two are not tried yet.
    w.sources=[{id:'s',title:'SYNTHETIC source',location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:'SYNTHETIC.',original:'SYNTHETIC.',name:'s.txt',created:1,modified:1}]}];
    const items=[1,2].map((i)=>({...newItem({id:'s',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC.'}),id:'pq'+i,prompt:'SYNTHETIC planner question '+i,options:[{id:'a',text:'Alpha',rationale:'r'},{id:'b',text:'Beta',rationale:'r'}],key:['a'],explanation:'e'}));
    w=saveCollection(w,{id:'planner',title:'SYNTHETIC planner bank',items,updated:1});
    w=saveExamProfile(w,{...newExamProfile('SYNTHETIC final',undefined,1,'p2'),window:{value:{start:'${later}'},from}});
    export default (await exportBackup(w,async()=>undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const backup = join(output, "synthetic-xr6.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture(today(), today(new Date(Date.now() + 3 * 86_400_000)))).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" })).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  await page.goto(origin); await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();
  await page.goto(origin + "/#page=courses&course=c-syn"); await page.waitForTimeout(1200);
  await expect(page.getByText(/This course is locked for SYNTHETIC midterm until/)).toBeVisible();
  await expect(page.locator("#guide-item-Q1")).toHaveCount(0);
  pass("a profile window covering today locks the course's guide");
  await page.locator(".guide-policy summary").click();
  await expect(page.getByRole("list", { name: "Windows from exam profiles" })).toContainText("From exam profile SYNTHETIC midterm");
  pass("the course policy lists the profile window read-only");
  await page.screenshot({ path: join(output, "xr6-locked.png"), fullPage: true });
  // XR5: Today proposes the later exam, says why, and Rehearse opens Questions with it chosen.
  await openSidebarPage(page, "Study");
  const plans = page.getByRole("region", { name: "Before your exams" });
  await expect(plans).toContainText("Exam in 3 days. 2 questions not tried yet.");
  await expect(plans).toContainText("SYNTHETIC midterm: the exam window has started, so practice suggestions pause.");
  await expect(plans.getByRole("listitem").filter({ hasText: "Exam in" })).toHaveCount(1);
  await page.screenshot({ path: join(output, "xr5-today.png") });
  await plans.getByRole("button", { name: "Rehearse SYNTHETIC final" }).click();
  await expect(page.getByLabel("Exam profile")).toHaveValue("p2");
  pass("Today proposes the upcoming exam with its reason and Rehearse opens Questions on that profile");
  assert.deepEqual(errors, []);
  console.log(`XR6 lock proof passed ${checks.length} checks. Output: ${output}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
