// Isolated production build and synthetic desktop request transport. No shared dist/native process.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/question-draft-lookup-proof-"));
const suppliedFrontend = process.env.LUMEN_DRAFT_LOOKUP_DIST;
const frontend = suppliedFrontend ? resolve(suppliedFrontend) : join(output, "build"),
  port = 5267,
  origin = `http://127.0.0.1:${port}`;
if (!suppliedFrontend)
  assert.equal(
    spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", frontend], {
      stdio: "ignore",
      windowsHide: true,
    }).status,
    0,
  );
const bundled = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "ts",
    contents: `
  import base from './src/fixtures/old-v1-backup.json';
  import {prepareQuestionDraftImport} from './src/agent-question-drafts';
  import {exportBackup} from './src/backup';
  export default async function(){
    let w=base.workspace;
    const original=w.questionCollections[0].items[0];
    const question=(id)=>({...original,id,prompt:'SYNTHETIC receipt lookup '+id});
    w={...w,courses:[...w.courses,...['a','b'].map(course=>({
      id:'lookup-course-'+course,title:'SYNTHETIC Course '+course,subject:'Fixture',description:'',objectives:[],
      readingSchedule:[{id:'lookup-day-'+course,date:'2026-01-01',topic:'Fixture',items:[{kind:'source',target:original.source.id,title:'Shared source',scope:'All'}]}]
    }))]};
    for(const batch of ['a','b']) w=prepareQuestionDraftImport(w,{id:'receipt-batch:'+batch,title:'SYNTHETIC duplicate title',items:Array.from({length:batch==='a'?17:2},(_,i)=>question('receipt-'+batch+':'+i))},batch==='a'?10:20,'lookup-course-'+batch).workspace;
    return {blob:(await exportBackup(w,async()=>undefined)).blob, append:{id:'receipt-batch:a',title:'SYNTHETIC ignored append title',items:[question('receipt-a:extra')]}, second:question('receipt-a:extra-two')};
  }`,
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const fixture = await (
  await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))
).default();
const backup = join(output, "synthetic-lookup.lumen.zip");
await writeFile(backup, new Uint8Array(await fixture.blob.arrayBuffer()));
const report = {
  output,
  origin,
  frontend,
  buildMode: suppliedFrontend ? "provided production frontend" : "isolated production build",
  transport: "synthetic desktop requests shim; real app dispatcher and storage",
  checks: [],
  errors: [],
};
const pass = (value) => {
  report.checks.push(value);
  console.log("PASS", value);
};
let server, browser, chrome, page;
async function snapshot() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return page.evaluate("(async()=>{" + snapshotScript + "})()");
}
async function deliver(id, draft, courseId = "lookup-course-a") {
  const request = { version: 1, id, kind: "import-question-draft", draft, courseId };
  await page.evaluate((input) => window.__draftLookupPush(input), request);
  const receipt = () => page.evaluate((key) => window.__draftLookupReceipts[key], id);
  await expect.poll(receipt).toBeDefined();
  return receipt();
}
try {
  const reservation = createServer().listen(port, "127.0.0.1");
  await once(reservation, "listening");
  await new Promise((done) => reservation.close(done));
  server = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--outDir",
      frontend,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(origin)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Starting isolated preview. */
    }
    await delay(100);
  }
  assert.ok(ready);
  chrome = await chromium.launchServer({ channel: "chrome", headless: true });
  browser = await chromium.connect(chrome.wsEndpoint());
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    let queued = [],
      listener = () => {};
    window.__draftLookupReceipts = {};
    window.__draftLookupPush = (request) => {
      queued.push(request);
      listener();
    };
    window.lumenDesktop = {
      ready: async () => {},
      info: async () => ({ globalCapture: false, shortcutAvailable: false }),
      setGlobalCapture: async () => ({ globalCapture: false, shortcutAvailable: false }),
      revealData: async () => {},
      onCapture: () => () => {},
      onFile: () => () => {},
      requests: {
        take: async () => {
          const result = queued;
          queued = [];
          return result;
        },
        receipt: async (id, value) => {
          window.__draftLookupReceipts[id] = value;
        },
        onRequest: (callback) => {
          listener = callback;
          return () => {
            listener = () => {};
          };
        },
      },
    };
  });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => report.errors.push(error.message));
  await page.goto(origin);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(backup);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await openSidebarPage(page, "Question collections");
  const before = await snapshot();
  const search = page.getByRole("searchbox", { name: "Find unfinished draft", exact: true });
  await search.fill("agent-draft:receipt-batch%3Aa");
  await expect(
    page.getByRole("button", { name: "Review SYNTHETIC duplicate title", exact: true }),
  ).toHaveCount(1);
  await search.fill("receipt-batch:b");
  await expect(
    page.getByRole("button", { name: "Review SYNTHETIC duplicate title", exact: true }).locator(".."),
  ).toContainText("2 questions");
  await search.fill("receipt-a:12");
  await search.evaluate((input) => {
    input.focus();
    input.setSelectionRange(2, 8);
  });
  const searchUi = await search.evaluate((input) => ({
    value: input.value,
    start: input.selectionStart,
    end: input.selectionEnd,
    focused: document.activeElement === input,
    hash: location.hash,
  }));
  const refused = await deliver("lookup-proof-collision", fixture.append, "lookup-course-b");
  assert.equal(refused.ok, false);
  assert.match(refused.error, /new collection ID/);
  assert.doesNotMatch(JSON.stringify(refused), /SYNTHETIC duplicate title|itemCount/);
  assert.deepEqual((await snapshot()).workspace.questionDrafts, before.workspace.questionDrafts);
  pass("another course cannot append to a batch or obtain its receipt metadata even when the source is shared");
  assert.equal((await deliver("lookup-proof-append-one", fixture.append)).ok, true);
  assert.deepEqual(
    await search.evaluate((input) => ({
      value: input.value,
      start: input.selectionStart,
      end: input.selectionEnd,
      focused: document.activeElement === input,
      hash: location.hash,
    })),
    searchUi,
  );
  const hit = page.getByRole("button", {
    name: "Review SYNTHETIC duplicate title · question 13",
    exact: true,
  });
  await expect(hit).toBeVisible();
  await hit.focus();
  await hit.press("Enter");
  await expect(page.locator('[id="draft-item-receipt-a:12"]')).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Question prompt", exact: true })).toHaveCount(8);
  await expect(page.getByRole("textbox", { name: "Question prompt", exact: true }).nth(4)).toHaveValue(
    "SYNTHETIC receipt lookup receipt-a:12",
  );
  pass(
    "exact receipt draft, collection and question IDs disambiguate duplicate titles and keyboard-open the correct editor page",
  );
  const title = page.getByRole("textbox", { name: "Collection title", exact: true });
  await title.fill("SYNTHETIC learner title retained");
  await title.evaluate((input) => {
    input.focus();
    input.setSelectionRange(3, 11);
  });
  const titleUi = await title.evaluate((input) => ({
    value: input.value,
    start: input.selectionStart,
    end: input.selectionEnd,
    focused: document.activeElement === input,
    hash: location.hash,
  }));
  const second = { ...fixture.append, items: [fixture.second] };
  assert.equal((await deliver("lookup-proof-append-two", second)).ok, true);
  assert.deepEqual(
    await title.evaluate((input) => ({
      value: input.value,
      start: input.selectionStart,
      end: input.selectionEnd,
      focused: document.activeElement === input,
      hash: location.hash,
    })),
    titleUi,
  );
  const after = await snapshot();
  assert.deepEqual(after.workspace.assessmentRuns, before.workspace.assessmentRuns);
  assert.deepEqual(after.workspace.questionAttempts, before.workspace.questionAttempts);
  assert.deepEqual(after.workspace.questionCollections, before.workspace.questionCollections);
  const savedDraft = after.workspace.questionDrafts.find((draft) => draft.collectionId === "receipt-batch:a");
  assert.equal(savedDraft.agentCourseId, "lookup-course-a");
  const saved = JSON.parse(savedDraft.body);
  assert.equal(saved.title, titleUi.value);
  assert.equal(saved.items.length, 19);
  pass(
    "background requests preserve focused search and editor title selections, the requested page, draft-only status and saved quiz history",
  );
  await page.getByRole("button", { name: "Leave draft", exact: true }).click();
  await search.fill("unavailable-receipt-id");
  await expect(page.getByRole("status").filter({ hasText: "No unfinished draft matches" })).toBeVisible();
  await page.getByRole("button", { name: "Clear draft search", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Review SYNTHETIC duplicate title", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Review SYNTHETIC learner title retained", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: join(output, "draft-lookup.png"), fullPage: true });
  pass(
    "unavailable receipt IDs show a clear recovery state and clearing restores the manager with keyboard focus",
  );
  await page.reload();
  assert.deepEqual((await snapshot()).workspace.questionDrafts, after.workspace.questionDrafts);
  const replay = await deliver("lookup-proof-replay-after-reload", second);
  assert.equal(replay.ok, true);
  assert.equal(replay.repeated, true);
  assert.equal(replay.draftId, savedDraft.id);
  assert.deepEqual((await snapshot()).workspace.assessmentRuns, before.workspace.assessmentRuns);
  pass("reload preserves draft ownership, learner edits and scored history, and an identical retry does not append");
  assert.deepEqual(report.errors, []);
  report.result = "passed";
} catch (error) {
  report.result = "failed";
  report.error = { message: error.message, stack: error.stack };
  await page?.screenshot({ path: join(output, "failure.png"), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  if (browser)
    await Promise.race([
      browser.close(),
      delay(5000, undefined, { ref: false }).then(() => {
        report.browserDisconnectTimedOut = true;
      }),
    ]);
  if (chrome)
    await Promise.race([
      chrome.close(),
      delay(10000, undefined, { ref: false }).then(async () => {
        report.browserForcedCleanup = true;
        await chrome.kill();
      }),
    ]);
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Evidence retained in ${output}`);
}
