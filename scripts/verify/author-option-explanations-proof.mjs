// Run after npm run build, or point LUMEN_AUTHOR_OPTIONS_DIST at an isolated build.
// Normal synthetic author draft/save/reopen flow, desktop and phone, port 5229.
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

const port = Number(process.env.LUMEN_AUTHOR_OPTIONS_PORT || 5229);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_AUTHOR_OPTIONS_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/author-option-explanations-proof-"));
const checks = [], errors = [];
const report = { origin, output, checks, errors, started: new Date().toISOString() };
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server, page;

async function fixture() {
  const result=await build({stdin:{sourcefile:'author-options-fixture.ts',resolveDir:process.cwd(),loader:'ts',contents:`
    import { blank } from './src/model';
    import { newItem,saveCollection,startRun,answerRun,submitRun } from './src/assessment';
    import { exportBackup } from './src/backup';
    let w=blank();
    const source={id:'source',revision:'r1',title:'SYNTHETIC author source',excerpt:'SYNTHETIC: Alpha is supported; Beta is not.'};
    w.sources=[{id:source.id,title:source.title,location:'',author:'fixture',kind:'text',current:'r1',missing:false,revisions:[{id:'r1',text:source.excerpt,original:source.excerpt,name:'fixture.txt',created:1,modified:1}]}];
    const q={...newItem(source),id:'author-question',prompt:'SYNTHETIC choose the supported option.',options:[{id:'a',text:'Alpha',rationale:'Original Alpha explanation.'},{id:'b',text:'Beta',rationale:'Original Beta explanation.'}],key:['a'],explanation:'The passage supports Alpha.'};
    const c={id:'author-options',title:'SYNTHETIC author options',items:[q],updated:1};w=saveCollection(w,c);
    w=startRun(w,c,'test',[q],0,100);const runId=w.assessmentRuns.at(-1).id;
    w=answerRun(w,runId,q.id,['a'],101);w=submitRun(w,runId,102);
    export default {blob:(await exportBackup(w,async()=>undefined)).blob,runId,source};
  `},bundle:true,platform:'node',format:'esm',write:false});
  return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).default;
}
async function saved(){await expect(page.locator('.save-bar')).toContainText('Saved on this device')}
async function snapshot(){await saved();return page.evaluate('(async()=>{'+snapshotScript+'})()')}
try {
  const data=await fixture(), blob=data.blob, backup=join(output,'synthetic-author-options.lumen.zip');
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
  await openSidebarPage(page,'Question collections');
  await page.getByRole('button',{name:/SYNTHETIC author options/}).last().click();
  await page.getByRole('button',{name:'Edit questions and keys',exact:true}).click();
  const previewSummary=page.getByText('Preview option explanations',{exact:true});
  await previewSummary.focus();await page.keyboard.press('Enter');
  const picker=page.getByRole('combobox',{name:'Option to preview',exact:true});
  await picker.selectOption('b');
  const preview=page.getByRole('region',{name:'Option explanation preview',exact:true});
  await expect(preview).toContainText('Not part of the current answer key');
  await expect(preview).toContainText('Original Beta explanation.');
  await page.getByRole('textbox',{name:'Option rationale 2',exact:true}).fill('');
  await expect(preview).toContainText('No explanation for this option yet.');
  const rationale='SYNTHETIC **Beta** contradicts the passage; $2+2=4$.';
  await page.getByRole('textbox',{name:'Option rationale 2',exact:true}).fill(rationale);
  await expect(preview.locator('strong')).toHaveText('Beta');
  await expect(preview.locator('.katex')).toHaveCount(1);
  await page.getByRole('button',{name:'Move option 2 up',exact:true}).click();
  await expect(picker).toHaveValue('b');await expect(preview).toContainText('Not part of the current answer key');
  await expect(page.getByRole('textbox',{name:'Option rationale 1',exact:true})).toHaveValue(rationale);
  await picker.selectOption('a');await expect(preview).toContainText('Part of the current answer key');await expect(preview).toContainText('Original Alpha explanation.');
  await picker.selectOption('b');await preview.screenshot({path:join(output,'author-option-desktop.png')});
  await page.getByRole('button',{name:'Leave draft',exact:true}).click();await saved();await page.reload();await saved();
  await page.getByRole('button',{name:'Review SYNTHETIC author options',exact:true}).click();
  await previewSummary.click();await picker.selectOption('b');
  await expect(preview).toContainText('Beta');await expect(preview.locator('.katex')).toHaveCount(1);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await preview.scrollIntoViewIfNeeded();await preview.screenshot({path:join(output,'author-option-phone.png')});
  await page.locator('.question-passage > summary').click();
  const excerpt=page.getByRole('textbox',{name:/^Exact source passage/});
  await excerpt.fill('SYNTHETIC passage absent from source');
  await page.getByRole('button',{name:'Save questions',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('passage must exist verbatim');
  const rejected=await snapshot();assert.deepEqual(rejected.workspace.questionAttempts,initial.workspace.questionAttempts);
  await excerpt.fill(data.source.excerpt);await page.getByRole('button',{name:'Save questions',exact:true}).click();await saved();
  const accepted=await snapshot(),current=accepted.workspace.questionCollections.find(c=>c.id==='author-options').items[0];
  assert.equal(current.options.find(o=>o.id==='b').rationale,rationale);assert.deepEqual(current.key,['a']);
  assert.deepEqual(current.source,initial.workspace.assessmentRuns[0].items[0].source);
  assert.deepEqual(accepted.workspace.assessmentRuns,initial.workspace.assessmentRuns);assert.deepEqual(accepted.workspace.questionAttempts,initial.workspace.questionAttempts);
  pass('wrong-option preview renders author explanations and missing copy; stable option IDs survive reorder, draft reload and phone layout while source validation stays enforced');
  await page.getByRole('button',{name:'Edit questions and keys',exact:true}).click();await previewSummary.click();await picker.selectOption('b');await expect(preview.locator('.katex')).toHaveCount(1);
  await page.getByRole('button',{name:'Leave draft',exact:true}).click();
  await page.getByRole('button',{name:'Start practice (1)',exact:true}).click();
  await page.getByRole('radio',{name:'Beta',exact:true}).check();await page.getByRole('button',{name:'Check answer',exact:true}).click();
  await expect(page.locator('.quiz-result')).toContainText('Beta contradicts the passage;');await expect(page.locator('.quiz-result .katex')).toHaveCount(1);
  await page.getByRole('button',{name:'Finish',exact:true}).click();await expect(page.getByRole('heading',{name:'0 of 1 correct',exact:true})).toBeVisible();
  await page.goto(origin+'/#page=quiz&run='+encodeURIComponent(data.runId)+'&question=author-question');
  await expect(page.getByRole('heading',{name:'1 of 1 correct',exact:true})).toBeVisible();
  await expect(page.locator('.quiz-review')).toContainText('Original Beta explanation.');await expect(page.locator('.quiz-review')).not.toContainText('Beta contradicts the passage;');
  const final=await snapshot();assert.deepEqual(final.workspace.assessmentRuns[0],initial.workspace.assessmentRuns[0]);assert.deepEqual(final.workspace.questionAttempts[0],initial.workspace.questionAttempts[0]);assert.deepEqual(errors,[]);
  pass('saved explanation reopens and reaches normal wrong-answer feedback; historical frozen rationale and original score remain unchanged');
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

