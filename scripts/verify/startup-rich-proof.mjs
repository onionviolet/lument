// Isolated builds only: node scripts/verify/startup-rich-proof.mjs --baseline work/cold-entry-baseline --improved work/cold-entry-improved
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {expect} from '@playwright/test';
import {snapshotScript} from './workspace-snapshot.mjs';
import {openSidebarPage} from './sidebar-nav.mjs';
assert.equal(process.argv[2],'--baseline'); assert.equal(process.argv[4],'--improved');
const baseline=resolve(process.argv[3]),improved=resolve(process.argv[5]);
for(const dir of [baseline,improved])assert.ok(dir.startsWith(resolve('work')+(process.platform==='win32'?'\\':'/')));
const output=await mkdtemp(resolve('work/startup-rich-proof-'));
const reports=await Promise.all([baseline,improved].map(async dir=>JSON.parse(await readFile(join(dir,'entry-report.json'),'utf8'))));
const report={baseline:reports[0],improved:reports[1],checks:[],errors:[]};
const port=5220,origin=`http://127.0.0.1:${port}`;
let server,browser,page;
const pass=s=>{report.checks.push(s);console.log('PASS',s)};
async function stop(){if(server&&server.exitCode===null){const done=once(server,'exit');server.kill();await done;}server=undefined;}
async function serve(dir){server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort','--outDir',dir],{stdio:'ignore',windowsHide:true});for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Isolated preview failed');try{if((await fetch(origin)).ok)return}catch{}await delay(100)}throw Error('Isolated preview did not start');}
async function saved(p){await expect(p.locator('.save-bar')).toContainText('Saved on this device');}
async function cold(dir){await serve(dir);const context=await browser.newContext({serviceWorkers:'block'});const p=await context.newPage();p.on('pageerror',e=>report.errors.push(e.message));await p.goto(origin);await saved(p);await p.waitForLoadState('networkidle');const scripts=await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script'||/\.js$/.test(r.name)).map(r=>({url:r.name,bytes:r.decodedBodySize})));return{context,p,scripts};}
async function courseMath(p){
 await p.getByRole('button',{name:'Derivatives, from first principles',exact:true}).click();
 await p.getByRole('button',{name:'Sources & notes',exact:true}).last().click();
 await p.locator('.source-grid').getByRole('button').filter({has:p.getByRole('heading',{name:'Derivatives, from first principles',exact:true})}).click();
 await expect(p.getByRole('heading',{name:'Rate of change',exact:true})).toBeVisible();
 await expect(p.locator('.rich .katex').first()).toBeVisible();
 assert.ok(await p.locator('.rich math').count()>0,'Accessible MathML missing');
 assert.equal(await p.locator('.katex-error').count(),0);
}
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const before=await cold(baseline);report.baselineHome=before.scripts;await before.context.close();await stop();
 const after=await cold(improved);page=after.p;report.improvedHome=after.scripts;
 assert.ok(reports[1].bytes<reports[0].bytes*.6);
 assert.equal(after.scripts.some(r=>/\/ui-/.test(r.url)),false);
 pass('isolated cold home requests exclude the rich rendering chunk and reduce decoded opening entry by more than40percent');
 await courseMath(page);
 const used=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>r.name));
 assert.ok(used.some(url=>/\/ui-/.test(url)));
 pass('first legacy course source navigation loads rich rendering on use with complete Markdown, visible math and accessible MathML');
 const state=await page.evaluate('(async()=>{'+snapshotScript+'})()');
 const set=state.workspace.sets.find(s=>s.title==='Derivatives, from first principles');
 await page.goto(`${origin}/#page=set&set=${encodeURIComponent(set.id)}`);
 await page.getByRole('group',{name:'Study mode',exact:true}).getByRole('button',{name:/Flashcards/}).click();
 await page.getByRole('checkbox',{name:'Shuffle cards',exact:true}).uncheck();
 await page.getByRole('button',{name:'Start flashcards',exact:true}).click();
 await expect(page.locator('.katex').first()).toBeVisible();
 await expect(page.locator('math').first()).toBeAttached();
 pass('normal study setup and first legacy math card render synchronously after their route modules load');
 // Construct a separate source-bound historical question through the production model.
 const built=await build({stdin:{contents:`import{blank}from'./model';import{newItem,startRun,answerRun,submitRun}from'./assessment';const source={id:'startup-math-source',revision:'r',title:'SYNTHETIC item math source',excerpt:'The square of two is four.'};let w={...blank(),sources:[{id:source.id,title:source.title,kind:'text',author:'Synthetic',location:'synthetic',current:'r',missing:false,revisions:[{id:'r',text:source.excerpt,original:source.excerpt,name:'synthetic',created:1,modified:1}]}]};const q={...newItem(source),id:'startup-math-question',prompt:'Compute $x^2$ when $x=2$.',options:[{id:'a',text:'$4$',rationale:'The square is $2^2=4$.'},{id:'b',text:'$2$',rationale:'This leaves the value unchanged.'}],key:['a'],explanation:'Multiply $2\\\\times2=4$.'};const c={id:'startup-math-collection',title:'SYNTHETIC historical math',items:[q],updated:1};w={...w,questionCollections:[c]};w=startRun(w,c,'test',[q]);const runId=w.assessmentRuns[0].id;w=answerRun(w,runId,q.id,['a']);w=submitRun(w,runId);export{w,runId};`,resolveDir:resolve('src'),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
 const synthetic=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const fixture=join(output,'synthetic-math.json');await writeFile(fixture,JSON.stringify({format:'lumen-backup',version:1,workspace:synthetic.w}));
 await page.goto(origin);await saved(page);
 await openSidebarPage(page,'Settings & backup');await page.locator('input[type=file]').setInputFiles(fixture);await page.getByRole('button',{name:'Restore validated backup',exact:true}).click();await saved(page);
 await page.goto(`${origin}/#page=quiz&run=${encodeURIComponent(synthetic.runId)}&question=startup-math-question`);
 await expect(page.locator('.quiz-review .katex').first()).toBeVisible();assert.ok(await page.locator('.quiz-review math').count()>=3);assert.equal(await page.locator('.katex-error').count(),0);
 pass('saved legacy quiz stems, answer choices and explanations retain synchronous accessible math rendering');
 await after.context.close();page=undefined;
 // Run the unchanged precache generator against the isolated output only.
 const generator=(await readFile('scripts/service-worker.mjs','utf8')).replaceAll('dist/',improved.replaceAll('\\','/')+'/');
 await import('data:text/javascript;base64,'+Buffer.from(generator).toString('base64'));
 const offline=await browser.newContext();page=await offline.newPage();page.on('pageerror',e=>report.errors.push(e.message));await page.goto(origin);await saved(page);await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});
 await offline.setOffline(true);await page.reload();await saved(page);await courseMath(page);
 pass('unchanged offline precache includes split rich assets and a cold offline home can open and render a legacy math source');
 await page.screenshot({path:join(output,'offline-math.png'),fullPage:true});await offline.close();page=undefined;
 assert.deepEqual(report.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error={message:error.message,stack:error.stack};if(page&&!page.isClosed())report.page=await page.evaluate(()=>({hash:location.hash,text:document.body.innerText.slice(0,4500)})).catch(String);throw error;}
finally{await browser?.close();await stop();await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log('Evidence retained in '+output)}
