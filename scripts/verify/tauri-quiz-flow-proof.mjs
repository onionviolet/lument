// Full learner journey in the real WKWebView, with synthetic data and proof-only isolation.
// QUIZ_FLOW_OUT=work/quiz-parity npx vitest run src/quiz-practice.test.ts
// npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
import { spawn } from "node:child_process";
import {
  mkdir,
  readFile,
  writeFile,
  copyFile,
  cp,
  stat,
} from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { snapshotScript } from "./workspace-snapshot.mjs";
const root = resolve("work/quiz-parity/native");
await mkdir(root, { recursive: true });
process.env.LUMEN_PROOF_DIR = root;
const { run } = await import("./tauri-driver.mjs");
const appPath = resolve("work/quiz-parity/Lumen-Quiz-Proof.app");
await cp(resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app"), appPath, {
  recursive: true,
});
const expected = JSON.parse(
  await readFile("work/quiz-parity/expected.json", "utf8"),
);
await copyFile(
  "work/quiz-parity/synthetic.lumen.zip",
  root + "/electron-transfer.lumen.zip",
);
let app;
const results = [];
const pass = (name) => {
  results.push(name);
  console.log("PASS", name);
};
const helpers = `window.flow={
 assert(value,message){if(!value)throw Error(message);},
 wait:()=>new Promise(r=>setTimeout(r,50)),
 async until(fn,message){for(let i=0;i<100;i++){if(fn())return;await this.wait();}throw Error(message);},
 button(name){const b=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===name||b.textContent.trim()===name);this.assert(b,'Missing button '+name);return b;},
 async click(name){const b=this.button(name);this.assert(!b.disabled,'Disabled button '+name);b.click();await this.wait();},
 field(name){const el=[...document.querySelectorAll('input,select,textarea')].find(e=>e.getAttribute('aria-label')===name)||[...document.querySelectorAll('label')].find(l=>l.textContent.trim().startsWith(name))?.querySelector('input,select,textarea');this.assert(el,'Missing field '+name);return el;},
 async set(name,value){const e=this.field(name);const proto=e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,String(value));e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));await this.wait();},
 async saved(){await this.until(()=>document.querySelector('.save-bar')?.textContent.includes('Saved on this device'),'Save did not finish');},
 async hub(){await this.click('Practice quizzes');await this.until(()=>!!document.querySelector('[aria-label="Build a practice session"]'),'No practice picker');},
 async details(text){const el=[...document.querySelectorAll('summary')].find(s=>s.textContent.includes(text));this.assert(el,'Missing section '+text);el.parentElement.open=true;await this.wait();},
 async resume(){const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Resume SYNTHETIC full quiz flow'));this.assert(b,'No saved run');b.click();await this.wait();},
 async answer(q,wrong=false,partial=false){
 const key=wrong&&q.rows?['x=b','y=b']:q.key;
 if(q.rows){for(const mapping of (partial?key.slice(0,1):key)){const [row,col]=mapping.split('=');if(q.format==='category-sort'){const b=[...document.querySelectorAll('.category-pick')].find(b=>b.textContent===q.rows.find(r=>r.id===row).text);b.click();await this.wait();document.querySelector('[data-category-target="'+col+'"] .category-place').click();await this.wait();}else{document.querySelector('[aria-label="'+q.rows.find(r=>r.id===row).text+': '+q.options.find(o=>o.id===col).text+'"]').click();await this.wait();}}}
 else if(q.format==='ordering'||q.format==='build-list'){for(const id of key){const text=q.options.find(o=>o.id===id).text;const b=[...document.querySelectorAll('.quiz-seq ul button')].find(b=>b.textContent.trim().endsWith('Add: '+text));this.assert(b,'No add button '+text);b.click();await this.wait();}}
 else if(['numeric','fill-blank','exact-text'].includes(q.format)){await this.set('Your answer',q.format==='numeric'?q.key[0]:q.options.find(o=>o.id===q.key[0]).text);}
 else{for(const id of q.key){const input=document.querySelectorAll('.quiz-options input')[q.options.findIndex(o=>o.id===id)];input.click();await this.wait();}}
 },
};return true;`;
async function launch() {
  const after = Date.now();
  app = spawn(appPath + "/Contents/MacOS/lumen-desktop", [], {
    env: { ...process.env, LUMEN_PROOF_DIR: root },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await stat(root + "/endpoint")).mtimeMs >= after - 100) break;
    } catch {}
    await sleep(100);
  }
  let ready = false;
  for (let i = 0; i < 12 && !ready; i++) {
    try {
      await run(helpers, 1500);
      ready = await run(
        "return document.readyState==='complete' && !!window.lumenDesktop",
        1500,
      );
    } catch {}
    if (!ready) await sleep(100);
  }
  assert.ok(ready, "Native UI did not become ready");
}
async function stop() {
  if (!app || app.exitCode !== null) return;
  await new Promise((r) => {
    app.once("exit", r);
    app.kill();
  });
}
async function snapshot() {
  await run("await flow.saved();return true;");
  return run(snapshotScript);
}
async function resetIfNeeded() {
  const text = await run("return document.body.innerText");
  if (text.includes("Workspace transfer paused")) {
    await run(
      `await new Promise((ok,bad)=>{const r=indexedDB.open('lumen-learning-v2');r.onsuccess=()=>{const db=r.result,tx=db.transaction([...db.objectStoreNames],'readwrite');for(const n of db.objectStoreNames)tx.objectStore(n).clear();tx.oncomplete=()=>{db.close();ok();};tx.onerror=()=>bad(tx.error);};});setTimeout(()=>location.reload(),100);return true;`,
    );
    await sleep(500);
    await run(helpers);
  }
  await run("await flow.saved();return true;");
}
try {
  await launch();
  await resetIfNeeded();
  assert.deepEqual((await snapshot()).workspace, expected);
  pass("Synthetic questions and held items restore exactly in WKWebView");
  await run(
    `await flow.hub();await flow.set('Find questions','no such synthetic question');flow.assert(flow.button('Start practice').disabled,'Empty filter can start');await flow.set('Find questions','');await flow.set('Practice collection','flow-collection');await flow.set('Question format','category-sort');await flow.click('Start practice');return true;`,
  );
  const category = expected.questionCollections[0].items.find(
    (q) => q.format === "category-sort",
  );
  await run(
    `await flow.answer(${JSON.stringify(category)},true,true);flow.assert(flow.button('Check answer').disabled,'Partial category answer can be checked');await flow.click('Star');await flow.details('Note on this question');await flow.set('Your note','SYNTHETIC note: look for corners.');flow.field('Your note').blur();await flow.wait();return true;`,
  );
  await sleep(700);
  await run(
    `await flow.saved();await flow.click('Leave this quiz');return true;`,
  );
  const beforeRestart = await snapshot();
  await stop();
  await launch();
  await run(`await flow.saved();await flow.resume();return true;`);
  const afterRestart = await snapshot();
  assert.deepEqual(
    afterRestart.workspace.assessmentRuns,
    beforeRestart.workspace.assessmentRuns,
  );
  pass(
    "Partial category placement, star and note survive leave and full process restart",
  );
  await run(
    `await flow.answer(${JSON.stringify(category)},true);await flow.click('Check answer');flow.assert(document.querySelector('.quiz-result').textContent.includes('Not correct'),'Wrong placement not graded');flow.assert(document.querySelector('.quiz-compare').textContent.includes('Blue is correct'),'Wrong-placement rationale missing');flow.assert(document.querySelectorAll('.category-handle:not(:disabled)').length===0,'Checked answer is editable');return true;`,
  );
  await run(
    `const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Read source'));flow.assert(b,'Source return missing');b.click();await flow.wait();flow.assert(document.body.innerText.includes('SYNTHETIC widget rules'),'Wrong source opened');await flow.click('Practice quizzes');await flow.resume();flow.assert(!!document.querySelector('.quiz-result'),'Feedback lost on source return');await flow.click('Finish');await flow.click('Review answers');await flow.set('Result review filter','notes');flow.assert(document.querySelectorAll('.quiz-review').length===1,'Note review missing');await flow.set('Result review filter','starred');flow.assert(document.querySelectorAll('.quiz-review').length===1,'Star review missing');await flow.set('Result review filter','flagged');flow.assert(document.querySelectorAll('.quiz-review').length===0,'Empty flag filter wrong');return true;`,
  );
  pass(
    "Practice feedback, answer locking, exact source return and note/star result filters work",
  );
  const firstFinished = (await snapshot()).workspace.assessmentRuns[0];
  await run(
    `await flow.click('Back to quizzes');await flow.details('Past quizzes and results');await flow.click('Review results: SYNTHETIC full quiz flow');await flow.click('Practice missed (1)');return true;`,
  );
  await run(
    `await flow.answer(${JSON.stringify(category)});await flow.click('Check answer');flow.assert(document.querySelector('.quiz-result').textContent.includes('assisted'),'Retry lost exposure disclosure');await flow.click('Finish');await flow.click('Back to quizzes');return true;`,
  );
  assert.deepEqual(
    (await snapshot()).workspace.assessmentRuns.find(
      (r) => r.id === firstFinished.id,
    ),
    firstFinished,
  );
  pass(
    "Past results reopen; retry uses a new run and preserves the original result",
  );
  await run(
    `await flow.set('Question format','');await flow.set('Practice history','new');flow.assert(document.querySelector('[aria-label="Build a practice session"]').textContent.includes('8 matching'),'Untried filter wrong');await flow.set('Practice history','seen');flow.assert(document.querySelector('[aria-label="Build a practice session"]').textContent.includes('1 matching'),'Tried filter wrong');await flow.set('Practice history','any');await flow.set('Questions in session',9);await flow.set('Session feedback','test');await flow.click('Start test');flow.assert(![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Check answer'),'Test reveals practice feedback');await flow.click('Flag');return true;`,
  );
  const testRun = (await snapshot()).workspace.assessmentRuns.at(-1);
  let formats = [];
  for (let i = 0; i < testRun.items.length; i++) {
    const q = testRun.items[i];
    formats.push(q.format);
    await run(
      `await flow.answer(${JSON.stringify(q)},false,${q.format === "options-table"});flow.assert(!document.querySelector('.quiz-result'),'Feedback leaked before submission');return true;`,
    );
    if (i === 3) {
      await run("await flow.saved();return true;");
      const prior = (await snapshot()).workspace.assessmentRuns.at(-1);
      await stop();
      await launch();
      await run("await flow.saved();return true;");
      assert.deepEqual(
        (await snapshot()).workspace.assessmentRuns.at(-1),
        prior,
      );
      pass(
        "An unfinished test resumes automatically with responses and flags after restart",
      );
    }
    await run(
      `await flow.click('${i === testRun.items.length - 1 ? "Review and submit" : "Next"}');return true;`,
    );
  }
  await run(
    `flow.assert(document.body.innerText.includes('1 unanswered'),'Part-filled table counted complete');await flow.click('Submit exam');flow.assert(!!document.querySelector('[role="alertdialog"]'),'Incomplete submission not confirmed');await flow.click('Continue working');return true;`,
  );
  const table = testRun.items.find((q) => q.format === "options-table");
  await run(
    `await flow.answer(${JSON.stringify(table)});await flow.click('Review');await flow.click('Submit exam');flow.assert(document.querySelector('.quiz-summary h2').textContent==='9 of 9 correct','Nine-format test score wrong');await flow.click('Review answers');await flow.set('Result review filter','flagged');flow.assert(document.querySelectorAll('.quiz-review').length===1,'Flagged test review missing');return true;`,
  );
  pass(
    "All nine formats complete and grade in the native test; multipart confirmation and flagged review work",
  );
  await run(
    `await flow.click('Back to quizzes');await flow.set('Question format','category-sort');await flow.set('Questions in session',1);await flow.set('Session feedback','test');await flow.click('Start test');await flow.click('Review');await flow.click('Submit exam');await flow.click('Submit incomplete exam');flow.assert(document.querySelector('.quiz-summary h2').textContent==='0 of 1 correct','Explicit incomplete submission wrong');await flow.click('Back to quizzes');await flow.set('Question format','single-choice');await flow.set('Session feedback','test');await flow.set('Time limit (minutes, 0 for untimed)',0.02);await flow.click('Start test');await flow.until(()=>!!document.querySelector('.quiz-summary'),'Timer did not submit');return true;`,
  );
  pass(
    "Explicit incomplete submission and native timer expiry both settle the test",
  );
  await run(
    `await flow.click('Back to quizzes');await flow.details('Your progress by collection');window.flowCsv='';const original=window.lumenDesktop.saveDownload;window.lumenDesktop.saveDownload=async(name,blob)=>{window.flowCsv=await blob.text();return true;};await flow.click('Download collection report (CSV)');await flow.until(()=>flowCsv.length>0,'CSV not generated');window.lumenDesktop.saveDownload=original;flow.assert(flowCsv.includes('questions_seen')&&flowCsv.includes('SYNTHETIC full quiz flow'),'Report content wrong');return true;`,
  );
  pass(
    "Collection progress and CSV contain the completed native attempts (save dialog stubbed for this CSV assertion)",
  );
  const final = await snapshot();
  assert.deepEqual(
    final.workspace.questionCollections[0].items.map(({ meta, ...q }) => q),
    expected.questionCollections[0].items.map(({ meta, ...q }) => q),
  );
  assert.deepEqual(final.workspace.sources, expected.sources);
  assert.equal(
    final.workspace.assessmentRuns.filter((r) => r.submitted === undefined)
      .length,
    0,
  );
  assert.equal(
    new Set(final.workspace.questionAttempts.map((a) => a.id)).size,
    final.workspace.questionAttempts.length,
  );
  await writeFile(root + "/snapshot.json", JSON.stringify(final));
  await writeFile(
    root + "/verification.json",
    JSON.stringify(
      {
        engine: "macOS WKWebView",
        results,
        formats,
        allNativeRunsSettled: true,
        questionContentPreserved: true,
        attempts: final.workspace.questionAttempts.length,
      },
      null,
      2,
    ),
  );
  console.log("ALL NATIVE QUIZ FLOW CHECKS PASSED", results.length);
  if (process.env.LUMEN_KEEP_PROOF === "1") {
    await writeFile(root + "/pid", String(app.pid));
    app.unref();
    app = null;
  }
} catch (error) {
  try {
    await writeFile(
      root + "/failure.json",
      JSON.stringify(
        await run(
          'return {text:document.body.innerText,html:document.querySelector("main")?.innerHTML}',
        ),
      ),
    );
  } catch {}
  throw error;
} finally {
  await stop();
}
