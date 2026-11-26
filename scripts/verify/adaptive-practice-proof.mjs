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

const port = Number(process.env.LUMEN_ADAPTIVE_PRACTICE_PORT || 5221);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
await access("dist/index.html");
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/adaptive-practice-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "adaptive-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { newItem, saveCollection } from './src/assessment';
    import { place } from './src/emt';
    import { reviewedObjectiveLink } from './src/emt-objectives';
    import { exportBackup } from './src/backup';
    let w=blank();
    const source={id:'synthetic',revision:'r1',title:'SYNTHETIC source',excerpt:'SYNTHETIC: A is supported.'};
    w.sources=[{id:source.id,title:source.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:source.excerpt,original:source.excerpt,name:'fixture.txt',created:1,modified:1}]}];
    const items=['alpha','beta','alpha','alpha','beta'].map((objective,i)=>{
      const q={...newItem(source),id:'q'+(i+1),prompt:'SYNTHETIC question '+(i+1),options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Unsupported'}],key:['a'],explanation:'A is supported.'};
      return {...q,meta:{objectiveLinks:[reviewedObjectiveLink(place(q,{id:'c',title:'C'}),{id:objective,kind:'knowledge',text:'Explain '+objective},'outline','outline-r1')]}};
    });
    w=saveCollection(w,{id:'adaptive',title:'SYNTHETIC objective practice',items,updated:1});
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
  await openSidebarPage(page,'Question collections');
  await page.getByRole('button',{name:/SYNTHETIC objective practice/}).last().click();
  await page.getByLabel('Shuffle questions',{exact:true}).uncheck();
  await page.getByRole('button',{name:'Start practice (5)',exact:true}).click();
  const suggestion=page.getByRole('region',{name:'Optional practice next step',exact:true});
  await expect(suggestion).toHaveCount(0);
  await page.getByRole('radio',{name:'Beta',exact:true}).check();
  await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await expect(suggestion).toContainText('same reviewed objective');await expect(suggestion).toContainText('Explain alpha');
  await expect(page.getByRole('button',{name:'Next',exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const phoneAction=suggestion.getByRole('button',{name:'Try question 3 on this objective',exact:true});
  await phoneAction.evaluate(element=>element.scrollIntoView({block:'center'}));
  assert.ok(await phoneAction.evaluate(element=>{const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}), 'Optional action must be reachable above the fixed quiz bar.');
  await page.screenshot({path:join(output,'phone-suggestion.png')});
  const checked=await snapshot();
  await suggestion.getByRole('button',{name:'Try question 3 on this objective',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:'Question 3 of 5',exact:true})).toBeVisible();
  await page.setViewportSize({width:1280,height:900});
  const jumped=await snapshot();
  assert.deepEqual(jumped.workspace.questionAttempts,checked.workspace.questionAttempts);
  assert.deepEqual(jumped.workspace.assessmentRuns[0].items,checked.workspace.assessmentRuns[0].items);
  assert.equal(jumped.workspace.assessmentRuns[0].position,2);
  await page.reload();await saved();
  await expect(page.getByRole('heading',{name:'Question 3 of 5',exact:true})).toBeVisible();
  pass('checked miss offers a reviewed-objective question with keyboard navigation; frozen order, grading and saved position survive reload');
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await expect(suggestion).toContainText('independent correct');await expect(suggestion).toContainText('Explain beta');
  await suggestion.getByRole('button',{name:'Try question 5 on this objective',exact:true}).click();
  await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await expect(suggestion).toHaveCount(0);
  await page.getByRole('button', {name:'Finish', exact:true}).click();
  await expect(page.getByRole('heading', {name:'Finish this practice session?'})).toBeFocused();
  await expect(page.getByRole('region', {name:'Practice review'})).toContainText('You checked 3 of 5');
  await page.getByRole('button', {name:'Return to first unchecked question'}).click();
  await expect(page.getByRole('heading', {name:'Question 2 of 5',exact:true})).toBeFocused();
  await page.getByRole('button', {name:'Skip for now'}).click();
  await expect(page.getByRole('heading', {name:'Question 3 of 5',exact:true})).toBeFocused();
  assert.equal((await snapshot()).workspace.questionAttempts.length,3);
  pass('skipping and reviewing unfinished practice returns to the first unchecked question without recording a new attempt');
  await page.getByText('Questions in this run', {exact:false}).click();
  for(const index of [2,4]){
    await page.getByRole('button',{name:new RegExp('^Go to question '+index+':')}).click();
    await expect(page.getByRole('heading',{name:'Question '+index+' of 5',exact:true})).toBeVisible();
    await page.getByRole('radio',{name:'Alpha',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(output,'phone-practice.png'),fullPage:true});
  await page.getByRole('button',{name:/^Go to question 5:/}).click();
  await page.getByRole('button',{name:'Finish',exact:true}).click();
  await expect(page.getByRole('heading',{name:'4 of 5 correct',exact:true})).toBeVisible();
  const final=await snapshot();
  assert.equal(final.workspace.questionAttempts.length,5);
  assert.deepEqual(final.workspace.assessmentRuns[0].items,checked.workspace.assessmentRuns[0].items);
  assert.deepEqual(errors,[]);
  pass('independent success offers another objective; skipped questions remain reachable and all five first checks retain the exact final score');
  await page.getByRole('button',{name:'Practice missed (1)',exact:true}).click();
  await page.getByRole('button',{name:'Review practice',exact:true}).click();
  await page.getByRole('button',{name:'Finish practice now',exact:true}).click();
  await expect(page.getByRole('heading',{name:'0 of 1 correct',exact:true})).toBeFocused();
  const partial = await snapshot();
  assert.deepEqual(partial.workspace.questionAttempts, final.workspace.questionAttempts);
  assert.equal(partial.workspace.assessmentRuns.length, final.workspace.assessmentRuns.length + 1);
  assert.ok(partial.workspace.assessmentRuns.at(-1).submitted);
  pass('explicitly finishing a blank practice run preserves its result, all earlier graded attempts and the original sitting');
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

