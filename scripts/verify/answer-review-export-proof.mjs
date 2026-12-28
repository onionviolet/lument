// Run after npm run build. Dedicated port and a fresh Chrome profile; synthetic
// quiz-only history is constructed from the current model and restored via UI.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = Number(process.env.LUMEN_ANSWER_REVIEW_PORT || 5233);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_ANSWER_REVIEW_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/answer-review-export-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

function parseCsv(text) {
  const rows = [], row = [];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += char;
    } else if (char === '"') {
      assert.equal(cell, "", "A quote inside an unquoted cell is malformed CSV.");
      quoted = true;
    } else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push([...row]); row.length = 0; cell = "";
    } else cell += char;
  }
  assert.equal(quoted, false, "CSV ends inside a quoted cell.");
  if (cell || row.length) { row.push(cell); rows.push([...row]); }
  return rows;
}
async function fixture() {
  const result=await build({stdin:{sourcefile:'answer-export-fixture.ts',resolveDir:process.cwd(),loader:'ts',contents:`
    import { blank } from './src/model';
    import { newItem,blankFor,saveCollection,startRun,answerRun,submitRun,checkPractice } from './src/assessment';
    import { place } from './src/emt';
    import { pageText } from './src/document-contract';
    import { reviewedObjectiveLink } from './src/emt-objectives';
    import { savedQuizObjectives } from './src/QuizDiagnostics';
    import { exportBackup } from './src/backup';
    let w=blank();
    const source={id:'source',revision:'old-r1',title:'SYNTHETIC "Old", source\\rline',excerpt:'SYNTHETIC exact old passage.',page:3};
    const other={id:'other',revision:'b1',title:'Other source',excerpt:'SYNTHETIC other passage.'};
    w.sources=[source,other].map(s=>{
      const pages=s.page?[{number:1,text:'Synthetic front.'},{number:2,text:'Synthetic middle.'},{number:3,text:s.excerpt}]:undefined;
      const text=pages?pageText(pages):s.excerpt;
      return {id:s.id,title:s.title,location:'',author:'fixture',kind:'text',current:s.revision,missing:false,revisions:[{id:s.revision,text,original:text,name:'fixture.txt',created:1,modified:1,...(pages?{extraction:{adapter:'pdfjs',version:'fixture',warnings:[],pages}}:{})}]};
    });
    const items=Array.from({length:15},(_,i)=>{
      let q={...newItem(i===14?other:source),id:'q'+i,prompt:'Frozen "question", '+(i+1)+'\\nsecond line',options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta, "wrong"\\nchoice',rationale:'Wrong'}],key:['a'],explanation:'Synthetic explanation'};
      if(i===3)q={...blankFor('short-answer',source),id:'q3',prompt:'Frozen written question',options:[{id:'rubric',text:'Private rubric point',rationale:''}],key:['rubric'],explanation:'Synthetic model answer'};
      if(i<13)q={...q,meta:{objectiveLinks:[reviewedObjectiveLink(place(q,{id:'c',title:'C'}),{id:'objective',kind:'knowledge',text:'Explain synthetic'},source.id,source.revision)]}};
      return q;
    });
    const c={id:'export-collection',title:'SYNTHETIC exported test',items,updated:1};w=saveCollection(w,c);
    w=startRun(w,c,'test',items,0,100);const testId=w.assessmentRuns.at(-1).id;
    for(let i=0;i<items.length;i++)if(i!==2)w=answerRun(w,testId,items[i].id,[i===1?'b':i===3?'My "written",\\nanswer':'a'],101);
    w=submitRun(w,testId,102);
    w=startRun(w,{...c,title:'SYNTHETIC unchecked practice'},'practice',items.slice(0,3),0,200);const practiceId=w.assessmentRuns.at(-1).id;
    w=answerRun(w,practiceId,'q0',['a'],201);w=checkPractice(w,practiceId,'q0',202);w=answerRun(w,practiceId,'q1',['b'],203);w=submitRun(w,practiceId,204);
    w={...w,sources:w.sources.map(s=>s.id===source.id?{...s,title:'CURRENT renamed source',current:'new-r2',revisions:[...s.revisions,{...s.revisions[0],id:'new-r2',text:source.excerpt+' New revision.',extraction:undefined}]}:s)};
    export default {blob:(await exportBackup(w,async()=>undefined)).blob,testId,practiceId,source,objectiveId:savedQuizObjectives(items[0])[0].id};
  `},bundle:true,platform:'node',format:'esm',write:false});
  return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).default;
}
async function saved(){await expect(page.locator('.save-bar')).toContainText('Saved on this device')}
async function snapshot(){await saved();return page.evaluate('(async()=>{'+snapshotScript+'})()')}
async function exportCsv(label){
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:/^Export these answers as CSV/}).click();
  const download=await pending;assert.equal(download.suggestedFilename(),'quiz-answer-review.csv');
  const path=join(output,label+'.csv');await download.saveAs(path);
  const text=await readFile(path,'utf8');return {text,rows:parseCsv(text)};
}
try {
  const data=await fixture(), blob=data.blob, backup=join(output,'synthetic-answer-review.lumen.zip');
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
  await openSidebarPage(page,'Practice quizzes');await page.getByText('Past quizzes and results',{exact:true}).click();
  await page.getByRole('button',{name:'Review results: SYNTHETIC exported test',exact:true}).click();
  const exporter=page.getByRole('button',{name:/^Export these answers as CSV/});
  await expect(exporter).toHaveCount(0);await page.getByRole('button',{name:'Review answers',exact:true}).click();
  await expect(page.getByRole('heading',{name:'12 of 14 correct so far',exact:true})).toBeVisible();
  await page.getByRole('navigation',{name:'Answer review pages',exact:true}).getByRole('button',{name:'Next questions',exact:true}).click();
  await expect(page.locator('.quiz-review')).toHaveCount(5);
  const all=await exportCsv('all-filtered-pages');assert.equal(all.rows.length,16);assert.ok(data.source.title.includes('\r'));assert.ok(all.text.includes('\r'));
  assert.deepEqual(all.rows[1],['1','Frozen "question", 1\nsecond line','Correct','Alpha',data.source.title,'old-r1','3']);
  assert.equal(all.rows[2][2],'Incorrect');assert.equal(all.rows[2][3],'Beta, "wrong"\nchoice');assert.equal(all.rows[3][2],'Blank');
  assert.equal(all.rows[4][2],'Awaiting rubric mark');assert.equal(all.rows[4][3],'My "written",\nanswer');
  assert.ok(!all.text.includes('Private rubric point'));assert.ok(!all.text.includes('CURRENT renamed source'));
  const topic=page.getByRole('combobox',{name:'Result review topic',exact:true}),filter=page.getByRole('combobox',{name:'Result review filter',exact:true});
  await topic.selectOption(data.objectiveId);const objective=await exportCsv('saved-objective');assert.equal(objective.rows.length,14);assert.equal(objective.rows.at(-1)[0],'13');
  await filter.selectOption('missed');const missed=await exportCsv('missed');assert.deepEqual(missed.rows.slice(1).map(row=>[row[0],row[2]]),[['2','Incorrect'],['3','Blank']]);
  await filter.selectOption('pending');const pending=await exportCsv('pending');assert.equal(pending.rows.length,2);assert.equal(pending.rows[1][0],'4');assert.equal(pending.rows[1][2],'Awaiting rubric mark');
  await filter.selectOption('flagged');await expect(exporter).toBeDisabled();
  await topic.selectOption('source:other:b1');await filter.selectOption('all');const other=await exportCsv('other-source');assert.equal(other.rows.length,2);assert.equal(other.rows[1][0],'15');assert.equal(other.rows[1][4],'Other source');assert.equal(other.rows[1][6],'');
  await page.setViewportSize({width:390,height:844});await exporter.scrollIntoViewIfNeeded();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:join(output,'answer-export-phone.png')});
  await page.getByRole('button',{name:'Back to quizzes',exact:true}).click();
  await page.getByRole('button',{name:'Review results: SYNTHETIC unchecked practice',exact:true}).click();await page.getByRole('button',{name:'Review answers',exact:true}).click();
  const unchecked=await exportCsv('unchecked-practice');assert.deepEqual(unchecked.rows.slice(1).map(row=>row[2]),['Correct','Unchecked','Blank']);
  const final=await snapshot();assert.deepEqual(final.workspace.assessmentRuns,initial.workspace.assessmentRuns);assert.deepEqual(final.workspace.questionAttempts,initial.workspace.questionAttempts);
  pass('real CSV downloads include every filtered page, objective/source scopes, incorrect/blank/pending/unchecked distinctions, escaped text and frozen revised-source binding without changing scores');
  await page.getByRole('button',{name:'Back to quizzes',exact:true}).click();
  await openSidebarPage(page,'Question collections');await page.locator('#main-content').getByRole('button',{name:/SYNTHETIC exported test/}).last().click();
  await page.getByRole('spinbutton',{name:'Question count',exact:true}).fill('15');
  await page.getByRole('button',{name:'Start test (15)',exact:true}).click();await expect(exporter).toHaveCount(0);assert.deepEqual(errors,[]);
  pass('CSV export exists only in expanded submitted review, disables empty matches and stays absent from an active test');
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

