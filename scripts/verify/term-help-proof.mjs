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

const port = Number(process.env.LUMEN_TERM_HELP_PORT || 5225);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5173, "Use an isolated preview port, never 5173.");
const origin = `http://127.0.0.1:${port}`;
const dist = resolve(process.env.LUMEN_TERM_HELP_DIST || "dist");
await access(join(dist, "index.html"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/term-help-proof-"));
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
    const items=['one','two','three','four'].map((objective,i)=>{
      const q={...newItem(source),id:'q'+(i+1),prompt:'SYNTHETIC cyanosis question '+(i+1),options:[{id:'a',text:'Alpha',rationale:'Supported'},{id:'b',text:'Beta',rationale:'Unsupported'}],key:['a'],explanation:'A is supported.'};
      return {...q,meta:{objectiveLinks:[reviewedObjectiveLink(place(q,{id:'c',title:'C'}),{id:objective,kind:'knowledge',text:'Explain '+objective},'outline','outline-r1')]}};
    });
    w=saveCollection(w,{id:'adaptive',title:'SYNTHETIC term-help practice',items,updated:1});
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
  await openSidebarPage(page,'Question collections');
  await page.getByRole('button',{name:/SYNTHETIC term-help practice/}).last().click();
  await page.getByLabel('Shuffle questions',{exact:true}).uncheck();
  await page.getByRole('button',{name:'Start practice (4)',exact:true}).click();
  const help=page.getByRole('complementary',{name:'Term help',exact:true});
  const summary=help.getByText('Term help (definitions count as assistance)',{exact:true});
  const term=help.getByRole('button',{name:'cyanosis',exact:true,includeHidden:true});
  async function checkAndNext(index) {
    await page.getByRole('radio',{name:'Alpha',exact:true}).check();
    await page.getByRole('button',{name:'Check answer',exact:true}).click();
    await page.getByRole('button',{name:index===4?'Finish':'Next',exact:true}).click();
  }
  await expect(term).not.toBeVisible();await summary.hover();await summary.focus();
  await page.keyboard.press('Tab');
  assert.equal(await term.evaluate(element=>element===document.activeElement),false);
  assert.equal((await snapshot()).workspace.assessmentRuns.at(-1).events.filter(e=>e.text?.startsWith('Definition opened:')).length,0);
  await checkAndNext(1);
  await expect(term).not.toBeVisible();
  await summary.focus();await page.keyboard.press('Space');
  await expect(help.locator('details')).toHaveAttribute('open','');
  assert.equal((await snapshot()).workspace.assessmentRuns.at(-1).events.filter(e=>e.text?.startsWith('Definition opened:')).length,0);
  await page.keyboard.press('Escape');await expect(summary).toBeFocused();await expect(term).not.toBeVisible();
  await checkAndNext(2);
  pass('closed-group hover and normal Tab navigation stay independent; opening and closing only the disclosure records no assistance');
  await summary.focus();await page.keyboard.press('Space');await page.keyboard.press('Tab');
  await expect(term).toBeFocused();await expect(help.locator('.medical-definition')).toBeVisible();
  await expect(help.getByRole('link',{name:'Source: MedlinePlus',exact:true})).toHaveAttribute('href','https://medlineplus.gov/ency/article/003215.htm');
  await page.keyboard.press('Escape');await expect(term).toBeFocused();await expect(help.locator('.medical-definition')).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(summary).toBeFocused();await expect(term).not.toBeVisible();
  await checkAndNext(3);
  await summary.click();await term.hover();await expect(help.locator('.medical-definition')).toBeVisible();
  await term.click();await expect(help.locator('.medical-definition')).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await term.evaluate(element=>element.scrollIntoView({block:'center'}));
  await page.screenshot({path:join(output,'term-help-phone.png')});
  await help.getByRole('button',{name:'Close cyanosis definition',exact:true}).focus();await page.keyboard.press('Escape');
  await expect(term).toBeFocused();await expect(help.locator('.medical-definition')).toHaveCount(0);
  await checkAndNext(4);
  await expect(page.getByRole('heading',{name:'4 of 4 correct',exact:true})).toBeVisible();
  const result=await snapshot(),run=result.workspace.assessmentRuns.at(-1);
  const attempts=result.workspace.questionAttempts.filter(a=>a.runId===run.id);
  assert.deepEqual(attempts.map(a=>a.assistance),['none','none','assisted','assisted']);
  assert.equal(run.events.filter(e=>e.text?.startsWith('Definition opened:')).length,2);
  await page.reload();await saved();
  const reloaded=await snapshot();assert.deepEqual(reloaded.workspace.questionAttempts,result.workspace.questionAttempts);
  pass('opted-in focus, hover and tap retain definitions, original sources and Escape; only opened definitions mark attempts assisted, surviving reload');
  await page.getByRole('button',{name:'Back to question collections',exact:true}).click();
  await page.getByRole('button',{name:'Start test (4)',exact:true}).click();
  await expect(help).toHaveCount(0);await expect(page.locator('.medical-definition')).toHaveCount(0);
  for(let i=0;i<3;i++)await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Review and submit',exact:true}).click();
  await expect(help).toHaveCount(0);assert.deepEqual(errors,[]);
  pass('active test and pre-submit review expose no term help or definitions');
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

