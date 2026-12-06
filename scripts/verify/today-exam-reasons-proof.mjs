// Run after npm run build. TD1: Today's "Before your exams" says why a saved exam profile has no
// suggestion (no date, passed, started, course removed, nothing owed) and Edit profile opens its editor.
// Synthetic backup restored through the UI. Port 5248 (never 5173, 5192 or 5195).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_TD_PORT || 5248);
const origin = `http://127.0.0.1:${port}`;
const output = resolve("work/proof-output/today-exam-reasons");
await mkdir(output, { recursive: true });
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (offsetDays) => { const d = new Date(Date.now() + offsetDays * 86_400_000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "td-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { newExamProfile, saveExamProfile } from './src/exam-profile';
    import { exportBackup } from './src/backup';
    import { newItem, saveCollection } from './src/assessment';
    let w=blank();
    w.courses=[{id:'c-empty',title:'SYNTHETIC empty course',subject:'',description:'',objectives:[]}];
    w.sources=[{id:'s',title:'SYNTHETIC source',location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:'SYNTHETIC.',original:'SYNTHETIC.',name:'s.txt',created:1,modified:1}]}];
    const items=[1,2].map((i)=>({...newItem({id:'s',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC.'}),id:'pq'+i,prompt:'SYNTHETIC question '+i,options:[{id:'a',text:'Alpha',rationale:'r'},{id:'b',text:'Beta',rationale:'r'}],key:['a'],explanation:'e'}));
    w=saveCollection(w,{id:'bank',title:'SYNTHETIC bank',items,updated:1});
    const from='syllabus (synthetic)';
    const at=(id,title,start,courseId)=>saveExamProfile(w,{...newExamProfile(title,courseId,1,id),...(start?{window:{value:{start},from}}:{})});
    w=at('p-nodate','SYNTHETIC Midterm',undefined,undefined);
    w=at('p-past','SYNTHETIC Quiz 1','${ymd(-3)}',undefined);
    w=at('p-started','SYNTHETIC Final','${ymd(0)}',undefined);
    w=at('p-nothing','SYNTHETIC Quiz 2','${ymd(4)}','c-empty');
    w=at('p-orphan','SYNTHETIC Orphan','${ymd(5)}','c-gone');
    w=at('p-next','SYNTHETIC Quiz 3','${ymd(3)}',undefined);
    export default (await exportBackup(w,async()=>undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

async function scenario(viewport, tag, backup) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
  await page.goto(origin); await saved();
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();
  await openSidebarPage(page, "Study");
  const region = page.getByRole("region", { name: "Before your exams" });
  await expect(region).toContainText("SYNTHETIC Quiz 3");
  pass(`${tag}: the profile with work owed still gets its suggestion`);
  const skipped = region.getByRole("list", { name: "Saved exams without a suggestion" });
  await expect(skipped).toContainText("SYNTHETIC Midterm: no date set. Add one to get a suggestion.");
  await expect(skipped).toContainText("SYNTHETIC Quiz 1: the exam date has passed, so practice suggestions pause.");
  await expect(skipped).toContainText("SYNTHETIC Final: the exam window has started, so practice suggestions pause.");
  await expect(skipped).toContainText("SYNTHETIC Quiz 2: nothing missed or untried right now.");
  await expect(skipped).toContainText("SYNTHETIC Orphan: its course was removed. Pick another to get a suggestion.");
  await expect(skipped.getByRole("listitem")).toHaveCount(5);
  pass(`${tag}: each skipped profile says why, one line each`);
  await expect(skipped.getByRole("button", { name: "Edit profile SYNTHETIC Final" })).toHaveCount(0);
  await expect(skipped.getByRole("button", { name: "Edit profile SYNTHETIC Quiz 2" })).toHaveCount(0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no horizontal overflow");
  pass(`${tag}: edit only where it can change the outcome, no horizontal overflow`);
  await region.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(output, `today-${tag}.png`), fullPage: true });
  await skipped.getByRole("button", { name: "Edit profile SYNTHETIC Midterm" }).click();
  await expect(page.locator('select[aria-label="Exam profile"]')).toHaveValue("p-nodate");
  await expect(page.getByRole("form", { name: "Edit exam details" })).toBeVisible();
  pass(`${tag}: Edit profile opens that profile with its editor open`);
  await page.screenshot({ path: join(output, `editor-${tag}.png`), fullPage: true });
  await ctx.close();
}

try {
  const backup = join(output, "synthetic-td.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture()).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  await scenario({ width: 1280, height: 900 }, "1280x900", backup);
  await scenario({ width: 390, height: 844 }, "390x844", backup);
  assert.deepEqual(errors, []);
  console.log(`Today exam reasons proof passed ${checks.length} checks. Output: ${output}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
