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

const port = Number(process.env.LUMEN_COURSE_SETUP_PORT || 5223);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
await access("dist/index.html");
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/course-setup-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "adaptive-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { newItem, saveCollection } from './src/assessment';
    import { place } from './src/emt';
    import { saveCourseGraph } from './src/course-graph';
    import { reviewedObjectiveLink } from './src/emt-objectives';
    import { exportBackup } from './src/backup';
    let w=blank();
    const source={id:'synthetic',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC: A is supported.'};
    w.sources=[{id:source.id,title:source.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:source.excerpt,original:source.excerpt,name:'fixture.txt',created:1,modified:1}]}];
    const items=['alpha','alpha','alpha','alpha','unlinked'].map((objective,i)=>{
      const q={...newItem(source),id:'q'+(i+1),...(i<2?{case:{id:'shared-case',text:'SYNTHETIC shared case'}}:{}),prompt:'SYNTHETIC question '+(i+1),options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Unsupported'}],key:['a'],explanation:'A is supported.'};
      return {...q,meta:{objectiveLinks:i===4?[]:[reviewedObjectiveLink(place(q,{id:'c',title:'C'}),{id:objective,kind:'knowledge',text:'Explain '+objective},source.id,source.revision)]}};
    });
    const outside={...source,id:'outside',title:'SYNTHETIC outside source'};
    w.sources.push({...w.sources[0],id:outside.id,title:outside.title});
    items.push({...items[4],id:'outside-question',source:outside,prompt:'SYNTHETIC question outside both courses'});
    w=saveCollection(w,{id:'adaptive',title:'SYNTHETIC objective practice',items,updated:1});
    const course={id:'course-one',title:'SYNTHETIC setup course',subject:'Fixture',description:'',objectives:[]};
    const second={...course,id:'course-two',title:'SYNTHETIC other course'};
    w={...w,courses:[course,second]};
    for(const c of [course,second])w=saveCourseGraph(w,c,{units:[{id:'unit',title:'Synthetic unit',objectiveIds:['alpha']}],objectives:[{id:'alpha',title:'Explain alpha',sourceId:source.id,sourceRevision:source.revision}],prerequisites:{},artifacts:{}});
    export default (await exportBackup(w,async()=>undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}
async function saved() { await expect(page.locator('.save-bar')).toContainText('Saved on this device'); }
async function snapshot() { await saved(); return page.evaluate('(async()=>{' + snapshotScript + '})()'); }
try {
  const blob=await fixture(), backup=join(output,'synthetic-adaptive.lumen.zip');
  await writeFile(backup,new Uint8Array(await blob.arrayBuffer()));
  const reservation=createServer();
  await new Promise((done,reject)=>{reservation.once('error',reject);reservation.listen(port,'127.0.0.1',done)});
  await new Promise(done=>reservation.close(done));
  server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore',windowsHide:true});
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
  async function openCourse(title='SYNTHETIC setup course') {
    await openSidebarPage(page,'Courses');
    await page.locator('.course-card').filter({hasText:title}).click();
    await page.getByRole('button',{name:'Practice & questions',exact:true}).click();
  }
  await openCourse();
  const objective=page.getByRole('combobox',{name:'Course practice objective',exact:true});
  const length=page.getByRole('textbox',{name:'Course practice session size',exact:true});
  const shuffle=page.getByRole('checkbox',{name:'Shuffle question order, keeping cases together',exact:true});
  const history=page.getByRole('combobox',{name:'Which linked questions',exact:true});
  const preview=page.getByRole('status',{name:'Course practice session preview',exact:true});
  await objective.selectOption('alpha');
  await expect(length).toHaveValue('all');await expect(shuffle).not.toBeChecked();
  await expect(preview).toContainText('4 questions in this session from 4 matching reviewed links');
  await history.selectOption('new');await length.fill('1');await shuffle.check();
  await expect(preview).toContainText('2 questions in this session from 4 matching reviewed links');
  await page.reload();await saved();
  await expect(objective).toHaveValue('alpha');await expect(history).toHaveValue('new');await expect(length).toHaveValue('1');await expect(shuffle).toBeChecked();
  await page.getByRole('button',{name:'Practice reviewed questions (2)',exact:true}).click();
  const started=await snapshot(),run=started.workspace.assessmentRuns.at(-1);
  assert.deepEqual(run.items.map(q=>q.id),['q1','q2']);assert.equal(run.mode,'practice');
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await page.locator('.quiz-result').getByRole('button',{name:/^Read source.*SYNTHETIC source$/}).click();
  await expect(page.getByRole('region',{name:'Cited passage',exact:true})).toContainText('SYNTHETIC: A is supported.');
  await page.reload();await saved();
  await page.getByRole('button',{name:'Return to quiz',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await page.getByRole('button',{name:'Finish',exact:true}).click();
  await page.getByRole('button',{name:'Back to course practice',exact:true}).click();
  await expect(objective).toHaveValue('alpha');await expect(history).toHaveValue('new');await expect(length).toHaveValue('1');await expect(shuffle).toBeChecked();
  await expect(preview).toContainText(/1 questions? in this session from 2 matching reviewed links/);
  pass('course setup survives source citation return and reload; reviewed case siblings stay together and actual count matches saved practice');
  await openCourse('SYNTHETIC other course');await expect(objective).toHaveValue('');
  await objective.selectOption('alpha');await expect(length).toHaveValue('all');await expect(shuffle).not.toBeChecked();
  await openCourse();await expect(history).toHaveValue('new');await expect(length).toHaveValue('1');await expect(shuffle).toBeChecked();
  await length.fill('0');await expect(page.getByRole('alert')).toContainText('whole number');
  await expect(page.getByRole('button',{name:'Practice reviewed questions (0)',exact:true})).toBeDisabled();
  await length.fill('all');await history.selectOption('correct');
  await expect(preview).toContainText('2 questions in this session from 2 matching reviewed links');
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(output,'course-setup-phone.png'),fullPage:true});
  const beforeSecond=await snapshot();
  await page.getByRole('button',{name:'Practice reviewed questions (2)',exact:true}).click();
  const final=await snapshot(),last=final.workspace.assessmentRuns.at(-1);
  assert.deepEqual(last.items.map(q=>q.id),['q1','q2']);assert.equal(last.mode,'practice');
  assert.deepEqual(final.workspace.questionAttempts, beforeSecond.workspace.questionAttempts);
  assert.deepEqual(errors,[]);
  pass('course preferences are isolated, invalid size cannot launch, correct-history selection remains case-safe and phone layout stays usable');
  await page.getByRole('button',{name:'Leave this quiz'}).click();
  await openSidebarPage(page,'Practice quizzes');
  {const customize=page.locator('details.quiz-customize');await customize.waitFor({state:'attached'});if(!await customize.evaluate(e=>e.open))await customize.locator(":scope > summary").click();}
  const builder=page.getByRole('region',{name:'Build a practice session'});
  await builder.getByLabel('Practice course').selectOption('course-one');
  await builder.getByLabel('Practice collection').selectOption('adaptive');
  await expect(builder.getByLabel('Question format').locator('option[value="single-choice"]')).toHaveText(/\(5\)$/);
  await expect(builder.getByLabel('Question format').locator('option[value="numeric"]')).toHaveJSProperty('disabled', true);
  await builder.getByLabel('Shuffle questions before selecting the session').uncheck();
  await page.reload();
  await expect(builder.getByLabel('Practice course')).toHaveValue('course-one');
  await expect(builder.getByLabel('Shuffle questions before selecting the session')).not.toBeChecked();
  await builder.getByRole('button',{name:'Start practice',exact:true}).click();
  await expect.poll(async()=> (await snapshot()).workspace.assessmentRuns.at(-1)?.collectionId).toBe('quiz:learner-course:course-one');
  const scoped=(await snapshot()).workspace.assessmentRuns.at(-1);
  assert.deepEqual(scoped.items.map(q=>q.id),['q1','q2','q3','q4','q5']);
  assert.ok(scoped.items.every(q=>scoped.origins[q.id]==='adaptive'));
  pass('general practice filters individual questions inside a mixed collection by course, shows available format counts and starts in the restored saved order');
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

