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

const port = Number(process.env.LUMEN_ANNOTATION_SEARCH_PORT || 5227);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_ANNOTATION_SEARCH_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/quiz-annotation-search-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

async function fixture() {
  const result=await build({stdin:{sourcefile:'annotation-search-fixture.ts',resolveDir:process.cwd(),loader:'ts',contents:`
    import { blank } from './src/model';
    import { newItem,saveCollection,startRun,answerRun,submitRun,setRunNote } from './src/assessment';
    import { exportBackup } from './src/backup';
    let w=blank();
    const source={id:'source',revision:'r1',title:'SYNTHETIC archived source',excerpt:'SYNTHETIC exact archived passage.'};
    w.sources=[{id:source.id,title:source.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:source.excerpt,original:source.excerpt,name:'old.txt',created:1,modified:1}]}];
    const items=Array.from({length:25},(_,i)=>({...newItem(source),id:'q'+i,prompt:'SYNTHETIC frozen question '+(i+1)+' retained pulse',options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Invisible answer-key needle',rationale:'Wrong'}],key:['a'],explanation:'Synthetic explanation'}));
    const c={id:'archive',title:'SYNTHETIC archived quiz',items,updated:1};w=saveCollection(w,c);
    w=startRun(w,c,'test',items,0,100);const runId=w.assessmentRuns.at(-1).id;
    for(const q of items)w=answerRun(w,runId,q.id,['a'],101);w=submitRun(w,runId,102);
    for(const [i,q]of items.entries())w=setRunNote(w,runId,q.id,{note:'SYNTHETIC archive note '+(i+1)});
    w=setRunNote(w,runId,'q23',{note:'Seed note',highlights:['retained pulse'],underlines:['question 24']});
    w=startRun(w,c,'practice',[items[0]],0,200);w=setRunNote(w,w.assessmentRuns.at(-1).id,'q0',{note:'unfinished-only needle'});
    for (let i = 1; i <= 9; i++) {
      w=startRun(w,{...c,title:'SYNTHETIC unfinished '+i},'practice',[items[1],items[2]],0,200+i);
      w.assessmentRuns.at(-1).position=1;
    }
    w={...w,questionCollections:[{...c,items:items.filter(q=>q.id!=='q23')}],sources:w.sources.map(s=>({...s,current:'r2',revisions:[...s.revisions,{...s.revisions[0],id:'r2',text:source.excerpt+' Updated source.',name:'new.txt'}]}))};
    export default {blob:(await exportBackup(w,async()=>undefined)).blob,runId};
  `},bundle:true,platform:'node',format:'esm',write:false});
  return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).default;
}
async function saved(){await expect(page.locator('.save-bar')).toContainText('Saved on this device')}
async function snapshot(){await saved();return page.evaluate('(async()=>{'+snapshotScript+'})()')}
try {
  const data=await fixture(), blob=data.blob, backup=join(output,'synthetic-annotation-search.lumen.zip');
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
  const initial=await snapshot();
  await openSidebarPage(page,'Practice quizzes');
  const resume = page.getByRole('region',{name:'Resume',exact:true});
  await expect(resume.getByRole('button',{name:/^Resume /})).toHaveCount(5);
  await expect(resume.getByRole('button',{name:/^Resume /}).first()).toContainText('SYNTHETIC unfinished 9');
  await resume.getByRole('button',{name:'Next quizzes'}).click();
  await expect(resume.getByRole('status')).toContainText('6 to 10 of 10');
  await resume.getByRole('searchbox').fill('unfinished 3');
  await expect(resume.getByRole('button',{name:/^Resume /})).toHaveCount(1);
  await resume.getByRole('button',{name:/^Resume /}).click();
  await expect(page.getByRole('heading',{name:'Question 2 of 2'})).toBeFocused();
  await page.getByRole('button',{name:'Leave this quiz'}).click();
  pass('unfinished quizzes show five at a time, search older starts and resume at the exact saved question');
  async function openFinder(){
    const past=page.getByText('Past quizzes and results',{exact:true});
    if(!await past.locator('..').getAttribute('open').then(value=>value!==null))await past.click();
    const finder=page.getByText('Find saved question notes and passages',{exact:true});
    if(!await finder.locator('..').getAttribute('open').then(value=>value!==null))await finder.click();
  }
  await openFinder();
  const region=page.getByRole('region',{name:'Saved question annotations',exact:true});
  const search=page.getByRole('searchbox',{name:'Find saved annotations',exact:true});
  await expect(region.getByRole('status')).toHaveText('1 to 20 of 25 annotated questions');
  await expect(region.getByRole('button',{name:/^Open saved question/})).toHaveCount(20);
  await region.getByRole('button',{name:'Next questions',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(region.getByRole('status')).toHaveText('21 to 25 of 25 annotated questions');
  await region.getByRole('button',{name:'Open saved question 24: SYNTHETIC archived quiz',exact:true}).focus();await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/question=q23/);
  await expect(page.locator('.quiz-review')).toHaveCount(5);
  const card=page.locator('.quiz-review').filter({has:page.getByRole('heading',{name:/^Question 24 /})});
  await expect(card).toContainText('SYNTHETIC frozen question 24 retained pulse');
  await expect(card).toContainText('retained pulse');await expect(card).toContainText('question 24');
  await expect(page.getByRole('heading',{name:'25 of 25 correct',exact:true})).toBeVisible();
  await card.getByRole('textbox',{name:'Your note',exact:true}).fill('UI-added nebula note');
  await card.getByRole('button',{name:/^Read source/}).click();
  await expect(page.getByRole('region',{name:'Cited passage',exact:true})).toContainText('revision r1');
  await page.reload();await saved();await page.getByRole('button',{name:'Return to quiz',exact:true}).click();
  await expect(card).toContainText('SYNTHETIC frozen question 24 retained pulse');
  await expect(card.getByRole('textbox',{name:'Your note',exact:true})).toHaveValue('UI-added nebula note');
  await page.getByRole('button',{name:'Back to quizzes',exact:true}).click();
  await openFinder();await search.fill('nebula');
  await expect(region.getByRole('status')).toHaveText('1 to 1 of 1 annotated questions');
  await expect(region).toContainText('UI-added nebula note');
  await page.getByRole('searchbox',{name:'Find past quizzes',exact:true}).fill('ordinary title missing');
  await expect(page.getByText('No completed quizzes match this search.',{exact:true})).toBeVisible();
  await expect(region.getByRole('button',{name:/^Open saved question 24/})).toBeVisible();
  for(const query of ['unfinished-only','Invisible answer-key','SYNTHETIC frozen question']){
    await search.fill(query);await expect(region.getByRole('button',{name:/^Open saved question/})).toHaveCount(0);
  }
  await search.fill('retained pulse');await expect(region).toContainText('Highlight:');
  await search.fill('question 24');await expect(region).toContainText('Underline:');
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await region.scrollIntoViewIfNeeded();await page.screenshot({path:join(output,'annotation-search-phone.png'),fullPage:true});
  pass('bounded annotation pages reach the exact frozen later question; edited notes, highlights and underlines are independently searchable without keys or unfinished-run text');
  const copied=await page.context().newPage();
  await copied.goto(origin+'/#page=quiz&run='+encodeURIComponent(data.runId)+'&question=q23');
  await expect(copied.locator('.quiz-review').filter({has:copied.getByRole('heading',{name:/^Question 24 /})})).toContainText('SYNTHETIC frozen question 24 retained pulse');
  await copied.getByRole('button',{name:'Back to quizzes',exact:true}).click();
  await expect(copied.getByRole('heading',{name:'Practice quizzes',exact:true})).toBeVisible();
  await copied.goto(origin+'/#page=quiz&from=stats&run='+encodeURIComponent(data.runId)+'&question=q23');
  await expect(copied.locator('.quiz-review').filter({has:copied.getByRole('heading',{name:/^Question 24 /})})).toBeVisible();
  await copied.getByRole('button',{name:'Back to Progress',exact:true}).click();
  await expect(copied.getByRole('heading',{name:'Progress',exact:true})).toBeVisible();await copied.close();
  const final=await snapshot();assert.deepEqual(final.workspace.questionAttempts,initial.workspace.questionAttempts);
  for(let i=0;i<initial.workspace.assessmentRuns.length;i++)for(const field of ['items','responses','attemptIds','submitted','mode'])assert.deepEqual(final.workspace.assessmentRuns[i][field],initial.workspace.assessmentRuns[i][field]);
  assert.deepEqual(errors,[]);
  pass('source revision return, copied exact-question URL and normal quiz exit retain context; annotation navigation preserves all scoring records');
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

