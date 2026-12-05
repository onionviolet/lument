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

const port = Number(process.env.LUMEN_LEARNER_RECOVERY_PORT || 5231);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_LEARNER_RECOVERY_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/learner-recovery-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

async function fixture() {
  const result=await build({stdin:{sourcefile:'learner-recovery-fixture.ts',resolveDir:process.cwd(),loader:'ts',contents:`
    import { blank } from './src/model';
    import { newItem,saveCollection } from './src/assessment';
    import { saveCourseGraph } from './src/course-graph';
    import { exportBackup } from './src/backup';
    let w=blank();
    const binding=id=>({id,revision:'r1',title:'SYNTHETIC '+id,excerpt:'SYNTHETIC '+id+' passage.'});
    for(const id of ['source-a','source-b']){const s=binding(id);w.sources.push({id,title:s.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:s.excerpt,original:s.excerpt,name:'fixture.txt',created:1,modified:1}]})}
    const q=(id,source)=>({...newItem(binding(source)),id,prompt:'SYNTHETIC recovery '+id,options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Wrong'}],key:['a'],explanation:'Alpha is supported.'});
    w=saveCollection(w,{id:'collection-a',title:'SYNTHETIC collection A',items:[q('a1','source-a'),q('a2','source-a')],updated:1});
    w=saveCollection(w,{id:'collection-b',title:'SYNTHETIC collection B',items:[q('b1','source-b')],updated:1});
    w.courses=[{id:'course-a',title:'SYNTHETIC recovery course',subject:'Fixture',description:'',objectives:[]},{id:'course-b',title:'SYNTHETIC other course',subject:'Fixture',description:'',objectives:[]},{id:'course-empty',title:'SYNTHETIC empty course',subject:'Fixture',description:'',objectives:[]}];
    for(const [index,source]of ['source-a','source-b'].entries())w=saveCourseGraph(w,w.courses[index],{units:[{id:'u',title:'Synthetic unit',objectiveIds:['o']}],objectives:[{id:'o',title:'Synthetic objective',sourceId:source,sourceRevision:'r1'}],prerequisites:{},artifacts:{}});
    export default (await exportBackup(w,async()=>undefined)).blob;
  `},bundle:true,platform:'node',format:'esm',write:false});
  return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).default;
}
async function saved(){await expect(page.locator('.save-bar')).toContainText('Saved on this device')}
// The save bar can still show the previous "Saved" state right after an action, so
// poll the stored snapshot until the awaited condition holds instead of trusting one read.
async function snapshot(ready=()=>true){
  let last;
  for(let i=0;i<50;i++){
    await saved();
    last=await page.evaluate('(async()=>{'+snapshotScript+'})()');
    if(ready(last.workspace))return last;
    await delay(200);
  }
  return last;
}
try {
  const blob=await fixture(), backup=join(output,'synthetic-learner-recovery.lumen.zip');
  await writeFile(backup,new Uint8Array(await blob.arrayBuffer()));
  const reservation=createServer();
  await new Promise((done,reject)=>{reservation.once('error',reject);reservation.listen(port,'127.0.0.1',done)});
  await new Promise(done=>reservation.close(done));
  server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort','--outDir',dist],{stdio:'ignore',windowsHide:true});
  let ready=false;
  for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Preview exited');try{if((await fetch(origin)).ok){ready=true;break}}catch{}await delay(100)}
  assert.ok(ready);
  browser=await chromium.launch({channel:'chrome',headless:true});
  page=await (await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'})).newPage();
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await saved();
  await openSidebarPage(page,'Settings & backup');
  await page.locator('input[type=file]').setInputFiles(backup);
  await page.getByRole('button',{name:'Restore validated backup',exact:true}).click();await saved();
  await openSidebarPage(page,'Practice quizzes');
  {const customize=page.locator('details.quiz-customize');await customize.waitFor({state:'attached'});if(!await customize.evaluate(e=>e.open))await customize.locator(":scope > summary").click();}
  const builder=page.getByRole('region',{name:'Build a practice session',exact:true});
  const course=builder.getByRole('combobox',{name:'Practice course',exact:true});
  const count=builder.getByRole('spinbutton',{name:'Questions in session',exact:true});
  const feedback=builder.getByRole('combobox',{name:'Session feedback',exact:true});
  const timer=builder.getByRole('spinbutton',{name:'Time limit (minutes, 0 for untimed)',exact:true});
  const shuffle=builder.getByRole('checkbox',{name:'Shuffle questions before selecting the session',exact:true});
  const preview=builder.getByRole('status',{name:'Session question preview',exact:true});
  await course.selectOption('course-a');
  await builder.getByRole('combobox',{name:'Practice collection',exact:true}).selectOption('collection-a');
  await builder.getByRole('combobox',{name:'Question format',exact:true}).selectOption('single-choice');
  await builder.getByRole('searchbox',{name:'Find questions',exact:true}).fill('nothing matches');
  await builder.getByRole('combobox',{name:'Practice history',exact:true}).selectOption('missed');
  await builder.getByRole('checkbox',{name:'Starred questions only',exact:true}).check();
  await count.fill('2');await feedback.selectOption('test');await timer.fill('7');await shuffle.uncheck();
  await expect(preview).toContainText('0 matching reviewed questions');await expect(builder.getByRole('button',{name:'Start test',exact:true})).toBeDisabled();
  await page.setViewportSize({width:390,height:844});await page.reload();await saved();
  await expect(course).toHaveValue('course-a');await expect(count).toHaveValue('2');await expect(timer).toHaveValue('7');await expect(shuffle).not.toBeChecked();
  const reset=builder.getByRole('button',{name:'Reset question filters',exact:true});
  await reset.scrollIntoViewIfNeeded();await page.screenshot({path:join(output,'zero-match-phone.png')});
  await reset.focus();await page.keyboard.press('Enter');
  await expect(preview).toContainText('2 matching reviewed questions');await expect(preview).toBeFocused();
  await expect(course).toHaveValue('course-a');await expect(count).toHaveValue('2');await expect(feedback).toHaveValue('test');await expect(timer).toHaveValue('7');await expect(shuffle).not.toBeChecked();
  await expect(builder.getByRole('combobox',{name:'Practice collection',exact:true})).toHaveValue('');
  await expect(builder.getByRole('searchbox',{name:'Find questions',exact:true})).toHaveValue('');
  await expect(builder.getByRole('combobox',{name:'Question format',exact:true})).toHaveValue('');
  await expect(builder.getByRole('combobox',{name:'Practice history',exact:true})).toHaveValue('any');
  await expect(builder.getByRole('checkbox',{name:'Starred questions only',exact:true})).not.toBeChecked();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.reload();await saved();await expect(course).toHaveValue('course-a');await expect(preview).toContainText('2 matching reviewed questions');
  await builder.getByRole('button',{name:'Start test',exact:true}).click();
  const started=await snapshot(w=>w.assessmentRuns?.length>0),run=started.workspace.assessmentRuns.at(-1);
  assert.equal(run.mode,'test');assert.equal(run.deadline-run.started,7*60000);assert.equal(run.collectionId,'quiz:learner-course:course-a');assert.deepEqual(run.items.map(q=>q.id),['a1','a2']);
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Review and submit',exact:true}).click();await page.getByRole('button',{name:'Submit exam',exact:true}).click();
  await expect(page.getByRole('heading',{name:'2 of 2 correct',exact:true})).toBeVisible();await page.getByRole('button',{name:'Back to quizzes',exact:true}).click();
  const completed=await snapshot(w=>w.assessmentRuns?.at(-1)?.submitted!==undefined);assert.ok(completed.workspace.assessmentRuns.at(-1).submitted!==undefined);
  await expect(page).not.toHaveURL(/[&#]run=/);
  pass('phone no-match recovery after reload clears narrowing filters, focuses updated preview and launches the exact course/order/count/timer without changing session preferences');
  await course.selectOption('course-empty');await expect(preview).toContainText('0 matching reviewed questions');
  await expect(reset).toHaveCount(0);await expect(builder.getByRole('button',{name:'Use all courses',exact:true})).toBeVisible();
  await page.reload();await saved();await expect(course).toHaveValue('course-empty');
  await builder.getByRole('button',{name:'Use all courses',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(preview).toBeFocused();await expect(course).toHaveValue('');await expect(preview).toContainText('3 matching reviewed questions');
  await expect(count).toHaveValue('2');await expect(feedback).toHaveValue('test');await expect(timer).toHaveValue('7');await expect(shuffle).not.toBeChecked();
  await builder.getByRole('button',{name:'Start test',exact:true}).click();
  const final=await snapshot(w=>w.assessmentRuns?.length>1),last=final.workspace.assessmentRuns.at(-1);
  assert.equal(last.collectionId,'quiz:learner');assert.equal(last.items.length,2);assert.equal(last.deadline-last.started,7*60000);assert.equal(last.mode,'test');assert.deepEqual(errors,[]);
  pass('an empty course widens only after explicit All courses action, surviving reload and preserving length/order/mode/timer in a real launch');
  report.status='passed';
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

