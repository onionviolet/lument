// Windows-only native proof. Build the isolated proof binary, then run:
// node scripts/verify/background-mcp-proof.mjs --binary work/<target>/debug/lumen-desktop.exe
// Add --course-discovery for the separate configured-course source-discovery wave.
// All jobs, WebView2 storage and evidence remain under a new Git-ignored work/ folder.
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, appendFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { build } from "esbuild";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { devtoolsResponse } from "./devtools-http.mjs";

assert.equal(process.platform, "win32", "This proof requires Windows WebView2.");
assert.equal(process.argv[2], "--binary", "Pass --binary followed by the isolated proof executable.");
const courseDiscovery = process.argv[4] === "--course-discovery";
assert.equal(process.argv.length, courseDiscovery ? 5 : 4, "Expected --binary <proof executable> and optional --course-discovery.");
const binary = resolve(process.argv[3]);
const executable = await readFile(binary);
assert.ok(executable.includes("local.lumen.learning.proof") && executable.includes("Proof directory must be inside"),
  "Refusing to launch a binary without the proof identity and isolated-profile guard.");
await mkdir("work", { recursive: true });
const profile = await mkdtemp(resolve(courseDiscovery ? "work/background-course-discovery-proof-" : "work/background-mcp-proof-"));
const folder = join(profile, "fixture-lessons");
await mkdir(folder);
const temporary = join(profile, "temporary");
await mkdir(temporary);
await writeFile(join(folder, "synthetic.md"), "# Synthetic background MCP proof\n\nNo learner material.\n");
const reservation = createServer().listen(0, "127.0.0.1");
await once(reservation, "listening");
const port = reservation.address().port;
await new Promise((done) => reservation.close(done));
const endpoint = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  LUMEN_MCP_JOB_DIR: join(profile, "jobs"),
  LUMEN_LAUNCH_BINARY: binary,
  LUMEN_PROOF_DIR: profile,
  LUMEN_PROOF_STORE: randomUUID().replaceAll("-", ""),
  LUMEN_PROOF_SINGLE_INSTANCE: "1",
  WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  LUMEN_BG_PROOF_BINARY: binary,
  TEMP: temporary,
  TMP: temporary,
};
const exec = promisify(execFile);
const checks = [], pageErrors = [], ownedPids = new Set(), clients = new Set();
let browser, page, forwarding, initiallyEmpty = false;
let phase = "initialization", diagnosticsBusy = false, diagnosticsPaused = false, lastDiagnostic;
let diagnosticsFinished = Promise.resolve();
const knownWebviews = new Map();
const activeCalls = new Set();
const pass = (label) => { checks.push(label); phase = "after: " + label; console.log("PASS", label); };
const evidence = { profile, binary, courseDiscovery, checks, pageErrors, shutdowns: [], started: new Date().toISOString() };

async function nativePids() {
  const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.Equals($env:LUMEN_BG_PROOF_BINARY, [StringComparison]::OrdinalIgnoreCase) } | Select-Object -ExpandProperty ProcessId) | ConvertTo-Json -Compress"],
  { env, windowsHide: true, timeout: 15000 });
  const value = stdout.trim() ? JSON.parse(stdout.trim()) : [];
  return Array.isArray(value) ? value : [value];
}

async function profileWebviews() {
  const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "@(Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | ForEach-Object { [PSCustomObject]@{ id=$_.ProcessId; parent=$_.ParentProcessId; command=$_.CommandLine; created=$_.CreationDate.ToUniversalTime().ToString('O') } }) | ConvertTo-Json -Compress"],
  { env, windowsHide: true, timeout: 15000 });
  const value = stdout.trim() ? JSON.parse(stdout.trim()) : [];
  const records = Array.isArray(value) ? value : [value];
  const normalize = (path) => path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
  const expected = normalize(join(env.WEBVIEW2_USER_DATA_FOLDER, "EBWebView"));
  const scoped = new Set(records.filter((item) => {
    const match = item.command?.match(/(?:^|\s)--user-data-dir=(?:"([^"]+)"|(\S+))/i);
    return (match && normalize(match[1] || match[2]) === expected) || knownWebviews.get(item.id) === item.created;
  }).map((item) => item.id));
  let added;
  do {
    added = false;
    for (const item of records) if (scoped.has(item.parent) && !scoped.has(item.id)) { scoped.add(item.id); added = true; }
  } while (added);
  return records.filter((item) => scoped.has(item.id)).map((item) => {
    knownWebviews.set(item.id, item.created);
    return { id: item.id, parent: item.parent, created: item.created, type: item.command?.match(/--type=(\S+)/)?.[1] || "browser" };
  });
}

// Read-only diagnostics run while an MCP request is waiting, before attach().
// A missing receipt alone cannot distinguish native startup from request loss.
async function diagnostic() {
  if (diagnosticsPaused) return;
  if (diagnosticsBusy) return diagnosticsFinished;
  diagnosticsBusy = true;
  let finishDiagnostic;
  diagnosticsFinished = new Promise((done) => { finishDiagnostic = done; });
  const sample = { time: new Date().toISOString(), phase, calls: [...activeCalls] };
  try {
    sample.nativePids = await nativePids();
    sample.profileWebviews = await profileWebviews();
    try { sample.proofEndpoint = await readFile(join(profile, "endpoint"), "utf8"); } catch { sample.proofEndpoint = null; }
    sample.requests = [];
    for (const directory of await readdir(temporary)) {
      if (!directory.startsWith("lumen-request-")) continue;
      for (const name of await readdir(join(temporary, directory)).catch(() => [])) {
        if (!name.endsWith(".lumen-request.json")) continue;
        try {
          const request = JSON.parse(await readFile(join(temporary, directory, name), "utf8"));
          const receiptPath = join(temporary, directory, name.replace(".lumen-request.json", ".lumen-receipt.json"));
          let receipt;
          try { receipt = JSON.parse(await readFile(receiptPath, "utf8")); } catch { /* Still pending. */ }
          sample.requests.push({ id: request.id, kind: request.kind, receipt });
        } catch { /* A completed synchronous request can remove its directory. */ }
      }
    }
    try {
      const response = await devtoolsResponse(`${endpoint}/json/list`);
      if (!response.ok) throw Error(`DevTools target metadata returned HTTP ${response.status}.`);
      const targets = JSON.parse(response.body);
      sample.cdpTargets = targets.map(({ id, type, title, url }) => ({ id, type, title, url }));
      // Reuse the sole main CDP connection. Before attach, URL metadata is enough
      // to distinguish a missing renderer from about:blank; never open a second
      // diagnostic WebSocket whose unconfirmed close could retain WebView2.
      if (page && !page.isClosed()) sample.renderer = await Promise.race([
        page.evaluate(() => ({ href: location.href, readyState: document.readyState, title: document.title,
          appShell: !!document.querySelector('.app-shell'), saveBar: document.querySelector('.save-bar')?.textContent,
          desktopBridge: !!window.lumenDesktop, tauriBridge: !!window.__TAURI_INTERNALS__, body: document.body?.innerText.slice(0, 1500) })),
        delay(2000, { error: "Renderer diagnostic timed out on main CDP connection." }, { ref: false }),
      ]);
    } catch (error) { sample.cdpError = error.message; }
  } catch (error) { sample.diagnosticError = error.message; }
  finally {
    lastDiagnostic = sample;
    await appendFile(join(profile, "startup-diagnostics.jsonl"), JSON.stringify(sample) + "\n").catch(() => {});
    diagnosticsBusy = false;
    finishDiagnostic();
  }
}
const diagnosticTimer = setInterval(() => { void diagnostic(); }, 3000);
diagnosticTimer.unref();
async function until(label, read, accept = Boolean, timeout = 60000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await read();
      if (accept(last)) return last;
    } catch (error) { last = { error: error.message }; }
    await delay(150);
  }
  assert.fail(`${label}: ${JSON.stringify(last)}`);
}

function connect(configuredCourseId) {
  const child = spawn(process.execPath, ["scripts/lumen-mcp.mjs", "--root", folder,
    ...(configuredCourseId ? ["--course-id", configuredCourseId] : [])], {
    env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
  });
  const output = createInterface({ input: child.stdout });
  let nextId = 0, stderr = "";
  const pending = new Map();
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-20000); });
  output.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { for (const item of pending.values()) item.reject(Error(`Non-JSON MCP output: ${line}`)); return; }
    pending.get(message.id)?.resolve(message);
  });
  child.on("exit", (code) => {
    for (const item of pending.values()) item.reject(Error(`MCP exited ${code}: ${stderr}`));
  });
  child.on("error", (error) => { for (const item of pending.values()) item.reject(error); });
  function send(method, params) {
    const id = ++nextId;
    return new Promise((done, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`MCP timeout: ${method}; ${stderr}`)); }, 60000);
      pending.set(id, {
        resolve(message) { clearTimeout(timer); pending.delete(id); if (message.error) reject(Error(JSON.stringify(message.error))); else done(message.result); },
        reject(error) { clearTimeout(timer); pending.delete(id); reject(error); },
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  const client = {
    toolNames: [],
    async initialize() {
      const hello = await send("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "lumen-background-native-proof", version: "1" } });
      assert.equal(hello.serverInfo.name, "lumen-reader");
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      const names = (await send("tools/list", {})).tools.map((tool) => tool.name);
      client.toolNames = names;
      for (const name of ["queue_set_change", "queue_question_draft", "get_background_job", "list_sets"]) assert.ok(names.includes(name), `Missing MCP tool ${name}`);
    },
    async call(name, fields = {}) {
      const label = `${child.pid}:${name}`;
      activeCalls.add(label);
      try {
        const result = await send("tools/call", { name, arguments: fields });
        const text = result.content?.filter((part) => part.type === "text").map((part) => part.text).join("\n");
        assert.equal(!!result.isError, false, `${name}: ${text}`);
        return JSON.parse(text);
      } finally { activeCalls.delete(label); }
    },
    async close() {
      clients.delete(client);
      output.close();
      for (const item of pending.values()) item.reject(Error("MCP connection closed by proof"));
      child.stdin.end();
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await writeFile(join(profile, `mcp-${child.pid || "unknown"}.stderr.log`), stderr);
    },
  };
  clients.add(client);
  return client;
}

async function completed(client, jobId, expected = "completed") {
  const job = await until(`background job ${jobId}`, () => client.call("get_background_job", { jobId }),
    (value) => value?.status === "completed" || value?.status === "failed", 90000);
  assert.equal(job.status, expected, JSON.stringify(job));
  return job;
}
async function attach() {
  let browserWebSocket;
  await until("proof endpoint and WebView2 CDP", async () => {
    await access(join(profile, "endpoint"));
    const response = await devtoolsResponse(`${endpoint}/json/version`);
    if (!response.ok) return false;
    browserWebSocket = JSON.parse(response.body).webSocketDebuggerUrl;
    return typeof browserWebSocket === "string" && new URL(browserWebSocket).host === new URL(endpoint).host;
  }, (value) => value === true);
  // Passing an HTTP URL makes Playwright perform its own global-agent HTTP
  // discovery request. Reuse our fully closed probe and connect directly to WS.
  browser = await chromium.connectOverCDP(browserWebSocket);
  const context = browser.contexts()[0];
  page = context.pages()[0] || await context.waitForEvent("page", { timeout: 20000 });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.waitForURL(/^(?:https?:\/\/tauri\.localhost|tauri:\/\/localhost)\//);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device", { timeout: 30000 });
  assert.equal(await page.evaluate(() => !!window.lumenDesktop), true);
  for (const pid of await nativePids()) ownedPids.add(pid);
}
const visible = () => page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible", { label: "main" }));
const snapshot = () => page.evaluate("(async () => {" + snapshotScript + "})()");
async function quit() {
  diagnosticsPaused = true;
  await diagnosticsFinished;
  const started = Date.now();
  const shutdown = { phase, started: new Date(started).toISOString(), initialNativePids: await nativePids(), initialWebviews: await profileWebviews() };
  evidence.shutdowns.push(shutdown);
  console.log("BARRIER", phase, "disconnecting CDP before native quit");
  try {
  // A CDP client can keep the old WebView browser alive after its native owner exits.
  // Disconnect first, then quit through the existing proof channel without CDP.
  await browser?.close().catch(() => {});
  browser = page = undefined;
  shutdown.cdpDisconnectedMs = Date.now() - started;
  if (shutdown.initialNativePids.length) {
    try {
      await access(join(profile, "endpoint"));
      const id = randomUUID();
      await writeFile(join(profile, "command.tmp"), JSON.stringify({ id, script: 'setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 100); return true;' }));
      await rename(join(profile, "command.tmp"), join(profile, "command.json"));
      shutdown.quitRequestedMs = Date.now() - started;
    } catch (error) { shutdown.quitRequestError = error.message; }
  }
  await until("isolated native process exits", nativePids, (pids) => Array.isArray(pids) && pids.length === 0, 45000);
  shutdown.nativeExitedMs = Date.now() - started;
  shutdown.lifecycle = [];
  for (const pid of shutdown.initialNativePids) {
    const release = JSON.parse(await readFile(join(profile, `shutdown-${pid}.json`), "utf8"));
    shutdown.lifecycle.push(release);
    assert.deepEqual(release, { pid, exitCode: 0, pendingBrowsers: 0, pendingWindows: 0, timedOut: false },
      "The desktop must finish its native release callbacks before exiting.");
  }
  console.log("BARRIER native exited after", shutdown.nativeExitedMs, "ms; waiting for exact-profile WebView2 processes");
  await until("all exact-profile WebView2 processes exit", async () => {
    shutdown.remainingWebviews = await profileWebviews();
    return shutdown.remainingWebviews;
  }, (processes) => Array.isArray(processes) && processes.length === 0, 60000);
  shutdown.webviewsExitedMs = Date.now() - started;
  await until("old WebView2 debug endpoint closes", async () => {
    try { return !(await devtoolsResponse(`${endpoint}/json/version`)).ok; } catch { return true; }
  }, (value) => value === true, 10000);
  await rm(join(profile, "endpoint"), { force: true });
  // A fresh proof process reads command.json on startup. Retire the consumed
  // quit command only after its worker exits so the next launch can stay open.
  await rm(join(profile, "command.json"), { force: true });
  shutdown.finishedMs = Date.now() - started;
  console.log("BARRIER profile fully released after", shutdown.finishedMs, "ms");
  diagnosticsPaused = false;
  } catch (error) {
    shutdown.failedMs = Date.now() - started;
    shutdown.error = error.message;
    throw error;
  }
}
async function foregroundLaunch() {
  forwarding = spawn(binary, [], { env, stdio: "ignore", windowsHide: true });
  const code = await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(Error("Foreground forwarding process did not exit")), 20000);
    forwarding.once("error", (error) => { clearTimeout(timer); reject(error); });
    forwarding.once("exit", (value) => { clearTimeout(timer); done(value); });
  });
  assert.equal(code, 0, "Foreground launch must forward to the existing proof instance.");
  await until("foreground launch reveals existing window", visible, (value) => value === true);
}

async function installQuestionFixture() {
  const before = await snapshot();
  // Build the fixture from the current model rather than writing IndexedDB
  // behind the renderer. Restoring it uses the real validated-backup action.
  const bundled = await build({ stdin: { sourcefile: "background-question-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { blank } from './src/model';
    import { newItem, saveCollection, startRun, answerRun, submitRun } from './src/assessment';
    import { exportBackup } from './src/backup';
    import { saveCourseGraph } from './src/course-graph';
    export default async function fixture(includeCourseDiscovery=false) {
      const source={id:'background-question-source',revision:'background-question-revision',title:'SYNTHETIC background question source',excerpt:'SYNTHETIC intake passage. Alpha is the supported answer. Beta is a distractor.'};
      const sourceText=source.excerpt+(includeCourseDiscovery?' '+('SYNTHETIC bounded source text. '.repeat(1200)): '');
      let w={...blank(),sources:[{id:source.id,title:source.title,location:'Isolated background MCP proof',author:'Original synthetic fixture',kind:'text',current:source.revision,missing:false,
        revisions:[{id:source.revision,text:sourceText,original:sourceText,name:'synthetic-question-source.txt',created:1,modified:1}]}]};
      const courseId='background-discovery-course', unrelatedCourseId='background-unrelated-course';
      const unrelatedSource={id:'background-unrelated-source',revision:'background-unrelated-revision',title:'SYNTHETIC unrelated course source',excerpt:'SYNTHETIC unrelated course material must remain inaccessible.'};
      if(includeCourseDiscovery){
        const course=(id,title,citation)=>({id,title,subject:'Synthetic proof',description:'Isolated course source scope',objectives:[{id:id+'-objective',title:'Use the synthetic passage',sourceId:citation.id,setId:'',introduced:false,studied:false,
          activity:{id:id+'-activity',kind:'number',title:'Synthetic source activity',prompt:'Enter one.',answer:'1',tolerance:0,explanation:'Synthetic fixture only.',hint:'Use one.',sourceId:citation.id}}]});
        w={...w,sources:[...w.sources,{id:unrelatedSource.id,title:unrelatedSource.title,location:'Isolated unrelated course fixture',author:'Original synthetic fixture',kind:'text',current:unrelatedSource.revision,missing:false,
          revisions:[{id:unrelatedSource.revision,text:unrelatedSource.excerpt,original:unrelatedSource.excerpt,name:'unrelated-source.txt',created:1,modified:1}]}],
          courses:[...w.courses,course(courseId,'SYNTHETIC configured course',source),course(unrelatedCourseId,'SYNTHETIC unrelated course',unrelatedSource)]};
        const configured=w.courses.find(c=>c.id===courseId);
        w=saveCourseGraph(w,configured,{units:[{id:'synthetic-discovery-unit',title:'SYNTHETIC discovery unit',objectiveIds:[courseId+'-objective',courseId+'-graph-objective']}],
          objectives:[{id:courseId+'-graph-objective',title:'SYNTHETIC graph-only objective',sourceId:source.id,sourceRevision:source.revision}],prerequisites:{},artifacts:{}});
      }
      const item={...newItem(source),id:'background-reviewed-snapshot',prompt:'SYNTHETIC saved baseline question: choose Alpha.',
        options:[{id:'a',text:'Alpha',rationale:'The synthetic passage supports Alpha.'},{id:'b',text:'Beta',rationale:'Beta is a distractor.'}],key:['a'],explanation:'The synthetic passage supports Alpha.'};
      const collection={id:'background-baseline-collection',title:'SYNTHETIC saved baseline quiz',items:[item],updated:1};
      w=saveCollection(w,collection);
      const time=Date.now()-10000;
      w=startRun(w,collection,'test',[item],0,time);
      const runId=w.assessmentRuns.at(-1).id;
      w=submitRun(answerRun(w,runId,item.id,['a'],time+1),runId,time+2);
      const exported=await exportBackup(w,async()=>undefined);
      return {blob:exported.blob,source,runId,collectionId:collection.id,courseId,unrelatedCourseId,unrelatedSource,sourceText};
    }
  ` }, bundle: true, platform: "node", format: "esm", write: false });
  const createFixture = (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
  const fixture = await createFixture(courseDiscovery);
  assert.equal(before.workspace.sources.some((source) => source.id === fixture.source.id), false, "Synthetic source IDs must be disjoint from existing workspace records.");
  const file = join(profile, "synthetic-question-baseline.lumen.zip");
  await writeFile(file, new Uint8Array(await fixture.blob.arrayBuffer()));
  await page.evaluate(() => { location.hash = "#page=settings"; });
  await page.locator("input[type=file]").setInputFiles(file);
  const restore = page.getByRole("button", { name: "Restore validated backup", exact: true });
  await restore.waitFor({ state: "attached" });
  // Native visibility stays hidden. DOM click avoids requiring a foreground
  // animation frame just to prepare this isolated synthetic fixture.
  await restore.evaluate((button) => button.click());
  await until("synthetic question source and saved baseline quiz reach disk", async () => {
    const state = await snapshot();
    return state.workspace.sources.some((source) => source.id === fixture.source.id) &&
      state.workspace.assessmentRuns.some((run) => run.id === fixture.runId);
  }, (value) => value === true);
  assert.equal(await visible(), false, "Preparing a source fixture must not reveal the background window.");
  return fixture;
}
function draftQuestion(id, source, label) {
  return { id, revision: 1, prompt: `SYNTHETIC ${label}: choose Alpha.`, format: "single-choice", rule: "exact-set-v1",
    options: [{ id: "a", text: "Alpha", rationale: "The cited synthetic source supports Alpha." }, { id: "b", text: "Beta", rationale: "The source identifies Beta as a distractor." }],
    key: ["a"], explanation: "The source supports Alpha.", hints: [], source,
    meta: { status: "verified", keyOrigin: "printed", starred: true,
      authority: [{ id: "untrusted-authority", kind: "instructor", title: "Agent claim to discard", date: "2026-11-25", note: "Synthetic untrusted claim." }] } };
}
function importedDraft(state, receipt, expectedItems) {
  assert.equal(receipt.ok, true);
  assert.equal(receipt.kind, "question-draft-imported");
  const stored = state.workspace.questionDrafts.find((draft) => draft.id === receipt.draftId);
  assert.ok(stored, "Receipt must identify a draft read back from IndexedDB.");
  assert.equal(stored.collectionId, receipt.collectionId);
  const collection = JSON.parse(stored.body);
  assert.equal(collection.items.length, receipt.itemCount);
  assert.equal(collection.title, receipt.title);
  for (const incoming of expectedItems) {
    const item = collection.items.find((entry) => entry.id === incoming.id);
    assert.ok(item, `Imported question ${incoming.id} missing from saved authoring draft.`);
    assert.equal(item.meta.status, "draft");
    assert.equal(item.meta.keyOrigin, "agent");
    assert.equal(item.meta.starred, undefined);
    assert.equal(item.meta.authority, undefined);
    assert.deepEqual(item.source, incoming.source);
    assert.deepEqual(item.key, incoming.key);
    assert.equal(item.prompt, incoming.prompt);
    if (incoming.objectiveId !== undefined) assert.equal(item.objectiveId, incoming.objectiveId);
    assert.equal(state.workspace.questionCollections.some((live) => live.items.some((entry) => entry.id === incoming.id)), false, "Imported draft must not become runnable live content.");
  }
  return stored;
}
function questionHistory(state) {
  const { assessmentRuns, questionAttempts, questionMarks, questionCollections } = state.workspace;
  return { assessmentRuns, questionAttempts, questionMarks, questionCollections };
}

async function assertDraftDiscovery(drafts) {
  const manager = page.locator("details", { hasText: "Manage unfinished drafts" });
  await expect(manager).toHaveAttribute("open", "");
  const ordered = [...drafts].sort((a, b) => b.updated - a.updated);
  await expect(manager.getByRole("button", { name: /^Review / })).toHaveText(ordered.map((draft) => "Review " + JSON.parse(draft.body).title));
  for (const draft of ordered) {
    const body = JSON.parse(draft.body);
    const button = manager.getByRole("button", { name: "Review " + body.title, exact: true });
    await expect(button).toBeVisible();
    const row = button.locator("..");
    await expect(row).toContainText(`${body.items.length} ${body.items.length === 1 ? "question" : "questions"}`);
    if (body.id === draft.collectionId && draft.id === "agent-draft:" + encodeURIComponent(draft.collectionId))
      await expect(row).toContainText("Imported in background");
    else await expect(row).not.toContainText("Imported in background");
  }
}

async function proveCourseDiscovery(fixture, unconfigured, ui, expectedUi, originalHistory) {
  const scoped = connect(fixture.courseId);
  try {
    await scoped.initialize();
    for (const name of ["list_course_sources", "list_course_objectives", "read_source_revision"]) {
      assert.ok(scoped.toolNames.includes(name), `Configured course is missing ${name}.`);
      assert.equal(unconfigured.toolNames.includes(name), false, `${name} must not expose the workspace through an unconfigured MCP client.`);
    }
    const listed = await scoped.call("list_course_sources", { offset: 0, limit: 1 });
    assert.equal(listed.ok, true);
    assert.equal(listed.kind, "course-sources");
    assert.equal(listed.courseId, fixture.courseId);
    assert.equal(listed.total, 1);
    assert.equal(listed.offset, 0);
    assert.equal(listed.limit, 1);
    assert.equal(listed.nextOffset, null);
    assert.deepEqual(listed.sources.map((source) => source.id), [fixture.source.id]);
    assert.equal(listed.sources[0].currentRevision, fixture.source.revision);
    assert.equal(listed.sources[0].revisionCount, 1);
    assert.equal(JSON.stringify(listed).includes(fixture.unrelatedSource.title), false);

    const legacyPage = await scoped.call("list_course_objectives", { offset: 0, limit: 1 });
    assert.equal(legacyPage.kind, "course-objectives");
    assert.equal(legacyPage.total, 2);
    assert.equal(legacyPage.nextOffset, 1);
    assert.deepEqual(legacyPage.objectives.map((objective) => objective.id), [fixture.courseId + "-objective"]);
    assert.equal(legacyPage.objectives[0].kind, "legacy");
    const graphPage = await scoped.call("list_course_objectives", { offset: legacyPage.nextOffset, limit: 1 });
    assert.equal(graphPage.nextOffset, null);
    const discoveredObjective = graphPage.objectives[0];
    assert.equal(discoveredObjective.id, fixture.courseId + "-graph-objective");
    assert.equal(discoveredObjective.kind, "graph");
    assert.equal(discoveredObjective.sourceId, fixture.source.id);
    assert.equal(discoveredObjective.sourceRevision, fixture.source.revision);
    assert.equal(discoveredObjective.state, "current");
    assert.deepEqual(discoveredObjective.units, [{ id: "synthetic-discovery-unit", title: "SYNTHETIC discovery unit" }]);
    assert.equal(JSON.stringify([legacyPage, graphPage]).includes(fixture.unrelatedCourseId), false);
    for (const objective of [...legacyPage.objectives, ...graphPage.objectives]) {
      assert.equal(Object.hasOwn(objective, "activity"), false);
      assert.equal(Object.hasOwn(objective, "reviewed"), false);
    }
    await assert.rejects(() => scoped.call("list_course_objectives", { courseId: fixture.unrelatedCourseId }), /courseId|unrecognized|unexpected|unsupported|not allowed/i);
    await assert.rejects(() => scoped.call("list_course_objectives", { limit: 51 }), /limit|50|too big|maximum/i);
    pass("configured objective discovery paginates only legacy and graph IDs, proven source revisions and stored unit memberships without answer or review claims");

    const read = await scoped.call("read_source_revision", { sourceId: listed.sources[0].id,
      revisionId: listed.sources[0].currentRevision, offset: 0, limit: 256 });
    assert.equal(read.ok, true);
    assert.equal(read.kind, "source-revision");
    assert.equal(read.courseId, fixture.courseId);
    assert.equal(read.sourceId, fixture.source.id);
    assert.equal(read.revisionId, fixture.source.revision);
    assert.equal(read.sourceTitle, fixture.source.title);
    assert.equal(read.text, fixture.sourceText.slice(0, 256));
    assert.equal(read.text.length, 256);
    assert.equal(read.total, fixture.sourceText.length);
    assert.equal(read.offset, 0);
    assert.equal(read.endOffset, 256);
    assert.equal(read.nextOffset, 256);
    assert.ok(read.revisions.some((revision) => revision.id === fixture.source.revision));
    assert.equal(Object.hasOwn(read, "original"), false);
    const next = await scoped.call("read_source_revision", { sourceId: read.sourceId, revisionId: read.revisionId, offset: read.nextOffset, limit: 256 });
    assert.equal(next.text, fixture.sourceText.slice(256, 512));
    assert.equal(next.offset, 256);
    assert.equal(next.endOffset, 512);
    assert.deepEqual(await ui(), expectedUi);
    pass("configured source discovery exposes only linked metadata and returns bounded exact revision slices without navigating the foreground app");

    const source = { id: read.sourceId, revision: read.revisionId, title: read.sourceTitle, excerpt: read.text };
    const item = { ...draftQuestion("background-discovered-question", source, "discovered course question"), objectiveId: discoveredObjective.id };
    const request = { requestId: "background-proof-course-question", draft: {
      id: "background-course-discovered-draft", title: "SYNTHETIC discovered course draft", items: [item],
    } };
    const queued = await scoped.call("queue_question_draft", request);
    const completedDraft = await completed(scoped, queued.jobId);
    assert.equal(completedDraft.receipt.added, 1);
    assert.equal(completedDraft.receipt.skipped, 0);
    assert.equal(completedDraft.receipt.courseId, fixture.courseId);
    const afterImport = await snapshot();
    const stored = importedDraft(afterImport, completedDraft.receipt, request.draft.items);
    assert.deepEqual(questionHistory(afterImport), originalHistory);
    assert.deepEqual(await ui(), expectedUi);
    pass("a draft queued from the discovered source locator stays unreviewed, preserves its objective and leaves the saved run and editing focus intact");

    await assert.rejects(() => scoped.call("list_course_sources", { courseId: fixture.unrelatedCourseId }), /courseId|unrecognized|unexpected|unsupported|not allowed/i);
    await assert.rejects(() => scoped.call("read_source_revision", { sourceId: fixture.unrelatedSource.id, revisionId: fixture.unrelatedSource.revision }), /course|source|linked|scope|unavailable/i);
    await assert.rejects(() => scoped.call("read_source_revision", { sourceId: source.id, revisionId: "missing-course-revision" }), /revision|source|unknown|unavailable|not found/i);
    await assert.rejects(() => scoped.call("read_source_revision", { sourceId: source.id, limit: 16001 }), /limit|16000|too big|maximum/i);
    await assert.rejects(() => scoped.call("queue_question_draft", { ...request, courseId: fixture.unrelatedCourseId }), /courseId|unrecognized|unexpected|unsupported|not allowed/i);
    const forbidden = await scoped.call("queue_question_draft", { requestId: "background-proof-unrelated-course-write", draft: {
      id: "background-unrelated-course-draft", title: "SYNTHETIC unrelated write must fail",
      items: [{ ...draftQuestion("background-forbidden-course-question", fixture.unrelatedSource, "unrelated course"), objectiveId: fixture.unrelatedCourseId + "-objective" }],
    } });
    const failed = await completed(scoped, forbidden.jobId, "failed");
    assert.equal(failed.receipt.ok, false);
    assert.match(failed.receipt.error, /course|source|linked|scope/i);
    const afterRefusal = await snapshot();
    assert.deepEqual(afterRefusal.workspace.questionDrafts, afterImport.workspace.questionDrafts);
    assert.deepEqual(questionHistory(afterRefusal), originalHistory);
    assert.deepEqual(await ui(), expectedUi);
    assert.deepEqual(await page.evaluate(() => ({ focus: window.__backgroundProofFocus, hash: window.__backgroundProofHash })), { focus: [], hash: [] });
    pass("configured clients cannot override course scope, read an unrelated source/revision or write an unrelated course draft");

    // Exercise the real authoring component rather than changing its state through
    // IndexedDB: a background append must not leave its next edit with stale items.
    await openSidebarPage(page, "Question collections");
    await assertDraftDiscovery(afterRefusal.workspace.questionDrafts);
    const receiptSearch = page.getByRole("searchbox", { name: "Find unfinished draft", exact: true });
    await receiptSearch.fill(completedDraft.receipt.draftId);
    await expect(page.getByRole("button", { name: /^Review / }).filter({ hasText: request.draft.title })).toHaveCount(1);
    await receiptSearch.fill(item.id);
    const exactQuestion = page.getByRole("button", { name: "Review " + request.draft.title + " · question 1", exact: true });
    await exactQuestion.focus();
    await exactQuestion.press("Enter");
    await expect(page.locator(`[id="draft-item-${item.id}"]`)).toBeFocused();
    const linkedObjective = page.getByRole("combobox", { name: "Linked objective (optional)", exact: true }).first();
    await expect(linkedObjective).toHaveValue(discoveredObjective.id);
    await expect(linkedObjective.locator("option:checked")).toContainText("SYNTHETIC configured course · SYNTHETIC graph-only objective");
    const title = page.getByRole("textbox", { name: "Collection title", exact: true });
    const learnerTitle = "SYNTHETIC learner draft title stays intact";
    await title.fill(learnerTitle);
    await until("learner draft title saved before background append",
      async () => JSON.parse((await snapshot()).workspace.questionDrafts.find(d => d.id === stored.id).body).title === learnerTitle);
    await title.evaluate(input => { input.focus(); input.setSelectionRange(10, 17); });
    const editorUi = () => title.evaluate(input => ({ hash: location.hash, value: input.value,
      start: input.selectionStart, end: input.selectionEnd, focused: document.activeElement === input }));
    const beforeAppendUi = await editorUi();
    const events = () => page.evaluate(() => ({ focus: [...window.__backgroundProofFocus], hash: [...window.__backgroundProofHash] }));
    const beforeAppendEvents = await events();
    const appended = { ...draftQuestion("background-discovered-appended-question", source, "live editor appended question"),
      objectiveId: fixture.courseId + "-objective" };
    const appendJob = await scoped.call("queue_question_draft", { requestId: "background-proof-course-live-editor-append",
      draft: { id: request.draft.id, title: learnerTitle, items: [appended] } });
    const appendResult = await completed(scoped, appendJob.jobId);
    assert.equal(appendResult.receipt.added, 1);
    assert.equal(appendResult.receipt.skipped, 0);
    assert.equal(appendResult.receipt.draftId, stored.id);
    assert.equal(appendResult.receipt.itemCount, 2);
    await expect(page.getByRole("textbox", { name: "Question prompt", exact: true })).toHaveCount(2);
    const afterAppend = await snapshot();
    const appendedDraft = importedDraft(afterAppend, appendResult.receipt, [item, appended]);
    assert.deepEqual(JSON.parse(appendedDraft.body).items.map(q => q.id), [item.id, appended.id]);
    assert.equal(JSON.parse(appendedDraft.body).title, learnerTitle);
    assert.deepEqual(await editorUi(), beforeAppendUi);
    assert.deepEqual(await events(), beforeAppendEvents);
    await title.pressSequentially("continued");
    const continuedTitle = learnerTitle.slice(0, 10) + "continued" + learnerTitle.slice(17);
    await expect(title).toHaveValue(continuedTitle);
    await until("continued frontend edit saved after background append",
      async () => JSON.parse((await snapshot()).workspace.questionDrafts.find(d => d.id === stored.id).body).title === continuedTitle);
    const afterTyping = await snapshot();
    let finalDraft = afterTyping.workspace.questionDrafts.find(d => d.id === stored.id);
    assert.deepEqual(JSON.parse(finalDraft.body).items, JSON.parse(appendedDraft.body).items);
    assert.deepEqual(questionHistory(afterTyping), originalHistory);
    assert.equal(await title.evaluate(input => document.activeElement === input), true);
    assert.equal((await editorUi()).hash, beforeAppendUi.hash);
    evidence.courseDraftEditor = { beforeAppendUi, afterTypingUi: await editorUi(),
      itemIds: JSON.parse(finalDraft.body).items.map(q => q.id), appendReceipt: appendResult.receipt };
    pass("an open question draft retains title selection, focus and route during background append; continued typing preserves both question IDs, order and saved quiz history");

    const availableDrafts = await scoped.call("list_course_question_drafts", { offset: 0, limit: 50 });
    assert.ok(availableDrafts.questions.some((entry) => entry.draftId === stored.id && entry.itemId === item.id));
    const exact = await scoped.call("read_course_question_draft", { draftId: stored.id, itemId: item.id });
    assert.equal(exact.guardKind, "exact-question-v1");
    assert.deepEqual(exact.question, JSON.parse(finalDraft.body).items[0]);
    const correctedTitle = continuedTitle + " latest title";
    await title.fill(correctedTitle);
    await until("concurrent title edit saved before correction", async () =>
      JSON.parse((await snapshot()).workspace.questionDrafts.find((entry) => entry.id === stored.id).body).title === correctedTitle);
    await title.evaluate((input) => { input.focus(); input.setSelectionRange(4, 12); });
    const correctionUi = await editorUi();
    const correction = { requestId: "background-proof-course-correction", draftId: stored.id, itemId: item.id,
      expectedQuestion: exact.question, question: { ...exact.question, prompt: "SYNTHETIC corrected course question: choose Alpha." } };
    const correctionQueued = await scoped.call("queue_question_draft_correction", correction);
    const correctionResult = await completed(scoped, correctionQueued.jobId);
    assert.equal(correctionResult.receipt.kind, "question-draft-corrected");
    assert.equal(correctionResult.receipt.revision, exact.question.revision + 1);
    const correctedState = await snapshot();
    finalDraft = correctedState.workspace.questionDrafts.find((entry) => entry.id === stored.id);
    const correctedBody = JSON.parse(finalDraft.body);
    assert.equal(correctedBody.title, correctedTitle);
    assert.deepEqual(correctedBody.items.map((question) => question.id), [item.id, appended.id]);
    assert.equal(correctedBody.items[0].prompt, correction.question.prompt);
    assert.equal(correctedBody.items[0].meta.status, "draft");
    assert.equal(correctedBody.items[0].meta.keyOrigin, "agent");
    assert.deepEqual(correctedBody.items[1], JSON.parse(appendedDraft.body).items[1]);
    assert.deepEqual(questionHistory(correctedState), originalHistory);
    assert.deepEqual(await editorUi(), correctionUi);
    const replayCorrection = await scoped.call("queue_question_draft_correction", correction);
    assert.deepEqual((await completed(scoped, replayCorrection.jobId)).receipt, correctionResult.receipt);
    const staleCorrection = await scoped.call("queue_question_draft_correction", { ...correction, requestId: "background-proof-stale-correction",
      question: { ...correction.question, prompt: "SYNTHETIC stale correction must fail" } });
    assert.match((await completed(scoped, staleCorrection.jobId, "failed")).receipt.error, /changed|latest|read/i);
    await assert.rejects(() => scoped.call("queue_question_draft_correction", { ...correction,
      question: { ...correction.question, prompt: "SYNTHETIC changed retry must fail" } }), /conflict|different|request|payload/i);
    assert.deepEqual((await snapshot()).workspace.questionDrafts.find((entry) => entry.id === stored.id), finalDraft);
    assert.deepEqual(await editorUi(), correctionUi);
    evidence.courseCorrection = { jobId: correctionQueued.jobId, receipt: correctionResult.receipt, itemId: item.id, prompt: correctedBody.items[0].prompt };
    pass("an exact guarded correction replaces only one unreviewed question, preserves title selection, siblings and saved history, and refuses stale or changed retries");

    const rival = connect(fixture.courseId);
    const concurrencyReceipts = [];
    try {
      await rival.initialize();
      const guard = await scoped.call("read_course_question_draft", { draftId: stored.id, itemId: item.id });
      const concurrentTitle = correctedTitle + " concurrency retained";
      await title.fill(concurrentTitle);
      await until("learner title saved after concurrent guards were read", async () =>
        JSON.parse((await snapshot()).workspace.questionDrafts.find((entry) => entry.id === stored.id).body).title === concurrentTitle);
      await title.evaluate((input) => { input.focus(); input.setSelectionRange(6, 15); });
      const concurrencyUi = await editorUi();
      const clients = [scoped, rival];
      const competing = clients.map((_client, index) => ({ requestId: `background-proof-competing-correction-${index}`, draftId: stored.id, itemId: item.id,
        expectedQuestion: guard.question, question: { ...guard.question, prompt: `SYNTHETIC competing correction ${index}.` } }));
      // Both real MCP clients submit the identical guard before either job is polled.
      const competingJobs = await Promise.all(clients.map((client, index) => client.call("queue_question_draft_correction", competing[index])));
      const outcomes = await Promise.all(competingJobs.map((job, index) => until(`competing correction ${index}`, () => clients[index].call("get_background_job", { jobId: job.jobId }),
        (value) => value?.status === "completed" || value?.status === "failed", 90000)));
      assert.equal(outcomes.filter((job) => job.status === "completed").length, 1);
      assert.equal(outcomes.filter((job) => job.status === "failed").length, 1);
      const winner = outcomes.findIndex((job) => job.status === "completed");
      assert.match(outcomes[1 - winner].receipt.error, /changed|latest|read/i);
      const afterRace = await snapshot();
      const raced = JSON.parse(afterRace.workspace.questionDrafts.find((entry) => entry.id === stored.id).body);
      assert.equal(raced.items[0].prompt, competing[winner].question.prompt);
      assert.equal(raced.items[0].revision, guard.question.revision + 1);
      assert.deepEqual(raced.items[1], correctedBody.items[1]);
      assert.equal(raced.title, concurrentTitle);
      assert.deepEqual(await editorUi(), concurrencyUi);
      assert.deepEqual(questionHistory(afterRace), originalHistory);
      concurrencyReceipts.push(...outcomes.map((job) => ({ jobId: job.jobId, status: job.status, receipt: job.receipt })));
      pass("two real MCP clients using one exact question guard apply precisely one competing correction and refuse the loser as stale without losing learner title or focus");

      const separateGuards = await Promise.all([item.id, appended.id].map((itemId, index) => clients[index].call("read_course_question_draft", { draftId: stored.id, itemId })));
      const separate = separateGuards.map((read, index) => ({ requestId: `background-proof-distinct-correction-${index}`, draftId: stored.id, itemId: read.question.id,
        expectedQuestion: read.question, question: { ...read.question, prompt: `SYNTHETIC distinct concurrent correction ${index}.` } }));
      const separateJobs = await Promise.all(clients.map((client, index) => client.call("queue_question_draft_correction", separate[index])));
      const separateResults = await Promise.all(separateJobs.map((job, index) => completed(clients[index], job.jobId)));
      const afterDistinct = await snapshot();
      finalDraft = afterDistinct.workspace.questionDrafts.find((entry) => entry.id === stored.id);
      const distinctBody = JSON.parse(finalDraft.body);
      assert.deepEqual(distinctBody.items.map((question) => question.id), [item.id, appended.id]);
      for (let index = 0; index < 2; index++) {
        assert.equal(distinctBody.items[index].prompt, separate[index].question.prompt);
        assert.equal(distinctBody.items[index].revision, separateGuards[index].question.revision + 1);
        assert.equal(distinctBody.items[index].meta.status, "draft");
      }
      assert.equal(distinctBody.title, concurrentTitle);
      assert.deepEqual(await editorUi(), concurrencyUi);
      assert.deepEqual(questionHistory(afterDistinct), originalHistory);
      concurrencyReceipts.push(...separateResults.map((job) => ({ jobId: job.jobId, status: job.status, receipt: job.receipt })));
      evidence.concurrentCorrections = { winner, jobs: concurrencyReceipts, itemIds: distinctBody.items.map((question) => question.id),
        revisions: distinctBody.items.map((question) => question.revision), learnerUi: concurrencyUi };
      pass("concurrent corrections to distinct questions both survive with original item order, learner title selection and immutable scored history");
    } finally { await rival.close(); }

    // Restore the surrounding card-editor test's deliberate focus baseline.
    await page.evaluate(hash => { location.hash = hash; }, expectedUi.hash);
    const cardTitle = page.locator("input.title-input");
    await expect(cardTitle).toHaveValue(expectedUi.value);
    await cardTitle.evaluate((input, selection) => { input.focus(); input.setSelectionRange(selection.start, selection.end); }, expectedUi);
    assert.deepEqual(await ui(), expectedUi);
    await page.evaluate(() => { window.__backgroundProofFocus = []; window.__backgroundProofHash = []; });
    return { courseId: fixture.courseId, jobId: queued.jobId, receipt: completedDraft.receipt, storedDraft: finalDraft,
      correctionJobId: correctionQueued.jobId, correctionReceipt: correctionResult.receipt, concurrencyReceipts };
  } finally { await scoped.close(); }
}

try {
  assert.deepEqual(await nativePids(), [], "Another copy of this proof executable is already running; stop it before this isolated run.");
  initiallyEmpty = true;
  let mcp = connect();
  await mcp.initialize();
  pass("MCP exposes set changes, question drafts, durable job polling and synchronous set listing");
  const create = { requestId: "background-proof-create", operation: "create", title: "Synthetic background set A", description: "Isolated fixture only", cards: [{ term: "Alpha", definition: "Synthetic first value" }, { term: "Beta", definition: "Synthetic second value" }] };
  const queued = await mcp.call("queue_set_change", create);
  assert.ok(typeof queued.jobId === "string" && queued.jobId.length > 0);
  assert.ok(["queued", "completed"].includes(queued.status), JSON.stringify(queued));
  await mcp.close();
  mcp = connect();
  await mcp.initialize();
  const cold = await completed(mcp, queued.jobId);
  assert.equal(cold.receipt.ok, true);
  assert.equal(cold.receipt.kind, "set-created");
  assert.equal(cold.receipt.cardCount, 2);
  await attach();
  assert.equal(await visible(), false, "Cold background request must leave the native window hidden.");
  const first = (await snapshot()).workspace.sets.find((set) => set.id === cold.receipt.setId);
  assert.deepEqual(first.cards.map(({ term, definition }) => ({ term, definition })), create.cards);
  pass("cold queued creation commits both cards in an isolated hidden WebView2");

  phase = "questions:installing-synthetic-source-and-saved-run";
  const questionFixture = await installQuestionFixture();
  const baselineQuestions = await snapshot();
  assert.equal(baselineQuestions.workspace.assessmentRuns.filter((run) => run.id === questionFixture.runId).length, 1);
  assert.ok(baselineQuestions.workspace.questionAttempts.some((attempt) => attempt.runId === questionFixture.runId), "Fixture must include a genuinely scored saved run.");
  const originalHistory = questionHistory(baselineQuestions);
  const hiddenDraftRequest = { requestId: "background-proof-hidden-question-draft", draft: {
    id: "background-hidden-question-draft", title: "SYNTHETIC hidden question draft",
    items: [draftQuestion("background-hidden-question", questionFixture.source, "hidden draft question")],
  } };
  phase = "questions:waiting-for-hidden-draft-receipt";
  const hiddenDraftQueued = await mcp.call("queue_question_draft", hiddenDraftRequest);
  const hiddenDraftJob = await completed(mcp, hiddenDraftQueued.jobId);
  assert.equal(hiddenDraftJob.receipt.added, 1);
  assert.equal(hiddenDraftJob.receipt.skipped, 0);
  const afterHiddenDraft = await snapshot();
  const savedHiddenDraft = importedDraft(afterHiddenDraft, hiddenDraftJob.receipt, hiddenDraftRequest.draft.items);
  assert.deepEqual(questionHistory(afterHiddenDraft), originalHistory);
  assert.equal(await visible(), false);
  pass("hidden question intake returns a durable draft-only receipt, drops authority claims and preserves the scored run");

  const hiddenReplay = await mcp.call("queue_question_draft", hiddenDraftRequest);
  assert.equal(hiddenReplay.jobId, hiddenDraftQueued.jobId);
  assert.deepEqual((await completed(mcp, hiddenReplay.jobId)).receipt, hiddenDraftJob.receipt);
  await assert.rejects(() => mcp.call("queue_question_draft", { ...hiddenDraftRequest,
    draft: { ...hiddenDraftRequest.draft, items: [{ ...hiddenDraftRequest.draft.items[0], prompt: "SYNTHETIC conflicting payload must not save." }] },
  }), /different content|conflict|already belongs/i);
  const conflictingQuestion = await mcp.call("queue_question_draft", { ...hiddenDraftRequest,
    requestId: "background-proof-question-id-conflict",
    draft: { ...hiddenDraftRequest.draft, items: [{ ...hiddenDraftRequest.draft.items[0], prompt: "SYNTHETIC existing question ID has different content." }] },
  });
  const conflictingReceipt = await completed(mcp, conflictingQuestion.jobId, "failed");
  assert.match(conflictingReceipt.receipt.error, /different|conflict|existing|already/i);
  assert.deepEqual((await snapshot()).workspace.questionDrafts, afterHiddenDraft.workspace.questionDrafts);
  pass("identical question-draft replay is stable and both job-payload and saved-question ID conflicts save nothing");

  for (const [label, patch] of [
    ["source", { id: "missing-synthetic-source" }],
    ["revision", { revision: "missing-synthetic-revision" }],
    ["excerpt", { excerpt: "This invented excerpt is absent from the synthetic source." }],
  ]) {
    const item = draftQuestion(`background-invalid-${label}`, { ...questionFixture.source, ...patch }, `invalid ${label}`);
    const queued = await mcp.call("queue_question_draft", { requestId: `background-proof-invalid-${label}`,
      draft: { id: `background-invalid-${label}-draft`, title: `SYNTHETIC invalid ${label}`, items: [item] } });
    const failed = await completed(mcp, queued.jobId, "failed");
    assert.equal(failed.receipt.ok, false);
    assert.match(failed.receipt.error, /source|revision|excerpt|passage/i);
  }
  const afterInvalidDrafts = await snapshot();
  assert.deepEqual(afterInvalidDrafts.workspace.questionDrafts, afterHiddenDraft.workspace.questionDrafts);
  assert.deepEqual(questionHistory(afterInvalidDrafts), originalHistory);
  assert.equal(await visible(), false);
  pass("unknown source, unknown revision and invented excerpt fail durably without promotion, history edits or window reveal");

  await mcp.close();
  mcp = connect();
  await mcp.initialize();
  const recent = await mcp.call("list_background_jobs", { limit: 2 });
  let pageOfJobs = recent;
  const discoveredJobs = [];
  for (;;) {
    for (const job of pageOfJobs.jobs) {
      assert.deepEqual(Object.keys(job).sort(), ["jobId", "operation", "recordedAt", "status"]);
      discoveredJobs.push(job);
    }
    if (!pageOfJobs.nextCursor) break;
    pageOfJobs = await mcp.call("list_background_jobs", { limit: 2, cursor: pageOfJobs.nextCursor });
  }
  assert.equal(discoveredJobs.find(job => job.jobId === hiddenDraftQueued.jobId)?.status, "completed");
  assert.equal(discoveredJobs.find(job => job.jobId === conflictingQuestion.jobId)?.status, "failed");
  assert.equal(new Set(discoveredJobs.map(job => job.jobId)).size, discoveredJobs.length);
  assert.ok(recent.nextCursor);
  pass("a reconnected MCP client discovers saved and refused jobs across bounded pages without revealing their question text or receipts");
  const reconnected = await mcp.call("get_background_job", { jobId: queued.jobId });
  assert.equal(reconnected.status, "completed");
  assert.equal(reconnected.receipt.setId, first.id);
  const replay = await mcp.call("queue_set_change", create);
  assert.equal(replay.jobId, queued.jobId);
  assert.equal((await completed(mcp, replay.jobId)).receipt.setId, first.id);
  let listed = (await mcp.call("list_sets")).sets;
  assert.equal(listed.filter((set) => set.id === first.id).length, 1);
  assert.equal((await snapshot()).workspace.sets.filter((set) => set.title === create.title).length, 1);
  pass("MCP reconnect retrieves the durable receipt and stable request replay makes no duplicate set");

  const beforeUpdate = listed.find((set) => set.id === first.id);
  const update = { requestId: "background-proof-update", operation: "update", setId: first.id, expectedUpdated: beforeUpdate.updated, description: "Synthetic updated description", cards: [{ term: "Gamma", definition: "Synthetic appended value" }] };
  const updateQueued = await mcp.call("queue_set_change", update);
  const updated = await completed(mcp, updateQueued.jobId);
  assert.deepEqual({ kind: updated.receipt.kind, setId: updated.receipt.setId, title: updated.receipt.title, cardCount: updated.receipt.cardCount, addedCardCount: updated.receipt.addedCardCount },
    { kind: "set-updated", setId: first.id, title: create.title, cardCount: 3, addedCardCount: 1 });
  assert.ok(Number.isFinite(Date.parse(updated.receipt.updated)));
  const updateReplay = await mcp.call("queue_set_change", update);
  assert.equal(updateReplay.jobId, updateQueued.jobId);
  await completed(mcp, updateReplay.jobId);
  let stored = (await snapshot()).workspace.sets.find((set) => set.id === first.id);
  assert.equal(stored.cards.filter((card) => card.term === "Gamma").length, 1);
  assert.equal(stored.cards.length, 3);
  pass("guarded append returns the full update receipt and stable replay appends only once");

  const beforeConflict = structuredClone(stored);
  const conflict = await mcp.call("queue_set_change", { ...update, requestId: "background-proof-stale", cards: [{ term: "Must not save", definition: "Stale guard refusal" }] });
  const refused = await completed(mcp, conflict.jobId, "failed");
  assert.equal(refused.receipt.ok, false);
  assert.match(refused.receipt.error, /changed|latest|updated|conflict/i);
  stored = (await snapshot()).workspace.sets.find((set) => set.id === first.id);
  assert.deepEqual(stored, beforeConflict);
  assert.equal(await visible(), false);
  pass("stale expectedUpdated fails durably, saves nothing and does not reveal the window");

  const secondJob = await mcp.call("queue_set_change", { requestId: "background-proof-second-set", operation: "create", title: "Synthetic background set B", cards: [{ term: "One", definition: "Synthetic warm fixture" }] });
  const second = (await completed(mcp, secondJob.jobId)).receipt;
  assert.equal(await visible(), false);
  await foregroundLaunch();
  pass("normal foreground launch reveals the existing hidden proof instance");
  await page.evaluate((id) => { location.hash = "#page=editor&set=" + encodeURIComponent(id); }, first.id);
  const titleInput = page.locator("input.title-input");
  await titleInput.fill("Synthetic typing stays under learner control");
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await titleInput.evaluate((input) => { input.focus(); input.setSelectionRange(5, 14); });
  const ui = () => page.evaluate(() => {
    const input = document.querySelector("input.title-input");
    return { hash: location.hash, value: input?.value, start: input?.selectionStart, end: input?.selectionEnd, focused: document.activeElement === input };
  });
  const beforeUi = await ui();
  assert.equal(beforeUi.focused, true);
  await page.evaluate(() => {
    window.__backgroundProofFocus = [];
    window.__backgroundProofHash = [];
    document.addEventListener("focusin", (event) => window.__backgroundProofFocus.push(event.target?.tagName));
    window.addEventListener("hashchange", () => window.__backgroundProofHash.push(location.hash));
  });
  const foregroundDraftRequest = { requestId: "background-proof-foreground-question-draft", draft: {
    id: questionFixture.collectionId, title: "SYNTHETIC foreground question draft",
    items: [draftQuestion("background-foreground-question", questionFixture.source, "foreground draft question")],
  } };
  phase = "questions:waiting-for-foreground-draft-receipt";
  const foregroundDraftQueued = await mcp.call("queue_question_draft", foregroundDraftRequest);
  const foregroundDraftJob = await completed(mcp, foregroundDraftQueued.jobId);
  assert.equal(foregroundDraftJob.receipt.added, 1);
  assert.equal(foregroundDraftJob.receipt.skipped, 0);
  assert.equal(foregroundDraftJob.receipt.collectionId, questionFixture.collectionId + ":import", "A live collection ID must be remapped to a separate authoring draft.");
  const afterForegroundDraft = await snapshot();
  importedDraft(afterForegroundDraft, foregroundDraftJob.receipt, foregroundDraftRequest.draft.items);
  assert.deepEqual(questionHistory(afterForegroundDraft), originalHistory);
  assert.deepEqual(await ui(), beforeUi);
  assert.deepEqual(await page.evaluate(() => ({ focus: window.__backgroundProofFocus, hash: window.__backgroundProofHash })), { focus: [], hash: [] });
  assert.equal(await visible(), true);
  pass("foreground question intake preserves the learner's route, title value, selected text and focus without touching saved runs");
  const discovered = courseDiscovery ? await proveCourseDiscovery(questionFixture, mcp, ui, beforeUi, originalHistory) : undefined;
  listed = (await mcp.call("list_sets")).sets;
  const secondSummary = listed.find((set) => set.id === second.setId);
  const warmJob = await mcp.call("queue_set_change", { requestId: "background-proof-warm-update", operation: "update", setId: second.setId, expectedUpdated: secondSummary.updated, cards: [{ term: "Two", definition: "Synthetic warm append" }] });
  const warm = await completed(mcp, warmJob.jobId);
  assert.equal(warm.receipt.addedCardCount, 1);
  assert.equal(warm.receipt.cardCount, 2);
  assert.deepEqual(await ui(), beforeUi);
  assert.deepEqual(await page.evaluate(() => ({ focus: window.__backgroundProofFocus, hash: window.__backgroundProofHash })), { focus: [], hash: [] });
  assert.equal(await visible(), true);
  const ownRevision = (await mcp.call("list_sets")).sets.find((set) => set.id === first.id).updated;
  const sameSet = await mcp.call("queue_set_change", {
    requestId: "background-proof-same-set", operation: "update", setId: first.id, expectedUpdated: ownRevision,
    cards: [{ term: "Delta", definition: "Appended while editing this set" }],
  });
  assert.equal((await completed(mcp, sameSet.jobId)).receipt.cardCount, 4);
  assert.deepEqual(await ui(), beforeUi);
  const activeTitle = page.locator("input.title-input");
  await activeTitle.press("End");
  await activeTitle.pressSequentially(" retained");
  await expect(activeTitle).toHaveValue(beforeUi.value + " retained");
  await until("learner title and same-set append both reach storage", async () => {
    const set = (await snapshot()).workspace.sets.find((item) => item.id === first.id);
    return set.title === beforeUi.value + " retained" && set.cards.length === 4 && set.cards.at(-1).term === "Delta";
  }, (value) => value === true);
  const final = await snapshot();
  assert.equal(final.workspace.sets.find((set) => set.id === second.setId).cards.length, 2);
  assert.equal(final.workspace.sets.find((set) => set.id === first.id).title, beforeUi.value + " retained");
  await writeFile(join(profile, "synthetic-final-workspace.json"), JSON.stringify(final, null, 2));
  pass("warm background append preserves the active route, title input, selection and typing while saving the other set");
  pass("appending to the open set preserves the selection and survives subsequent learner edits");
  const fixtureIds = new Set([first.id, second.setId]);
  const diskBefore = final.workspace.sets.filter((set) => fixtureIds.has(set.id));
  const questionDraftsBeforeRestart = final.workspace.questionDrafts;
  assert.deepEqual(questionHistory(final), originalHistory);
  await openSidebarPage(page, "Question collections");
  await assertDraftDiscovery(final.workspace.questionDrafts);
  assert.deepEqual((await snapshot()).workspace.questionDrafts, final.workspace.questionDrafts);
  pass("incoming question drafts are visible without expanding the manager, newest first, with counts and stored background provenance");
  phase = "restart:quitting-active-foreground-worker";
  await quit();
  await mcp.close();
  mcp = connect();
  await mcp.initialize();
  const receiptAfterRestart = await mcp.call("get_background_job", { jobId: updateQueued.jobId });
  assert.equal(receiptAfterRestart.status, "completed");
  assert.equal(receiptAfterRestart.receipt.updated, updated.receipt.updated);
  const hiddenReceiptAfterRestart = await mcp.call("get_background_job", { jobId: hiddenDraftQueued.jobId });
  const foregroundReceiptAfterRestart = await mcp.call("get_background_job", { jobId: foregroundDraftQueued.jobId });
  assert.deepEqual(hiddenReceiptAfterRestart.receipt, hiddenDraftJob.receipt);
  assert.deepEqual(foregroundReceiptAfterRestart.receipt, foregroundDraftJob.receipt);
  if (discovered) {
    const scoped = connect(discovered.courseId);
    try {
      await scoped.initialize();
      assert.deepEqual((await scoped.call("get_background_job", { jobId: discovered.jobId })).receipt, discovered.receipt);
      assert.deepEqual((await scoped.call("get_background_job", { jobId: discovered.correctionJobId })).receipt, discovered.correctionReceipt);
      for (const job of discovered.concurrencyReceipts) {
        const reopened = await scoped.call("get_background_job", { jobId: job.jobId });
        assert.equal(reopened.status, job.status);
        assert.deepEqual(reopened.receipt, job.receipt);
      }
    } finally { await scoped.close(); }
  }
  phase = "restart:waiting-for-cold-question-intake";
  // A new job forces native cold dispatch while reusing identical stored items.
  // Exact skipping must preserve the original draft body and all timestamps.
  const coldQuestionQueued = await mcp.call("queue_question_draft", { ...hiddenDraftRequest, requestId: "background-proof-cold-question-replay" });
  const coldQuestion = await completed(mcp, coldQuestionQueued.jobId);
  assert.equal(coldQuestion.receipt.added, 0);
  assert.equal(coldQuestion.receipt.skipped, 1);
  assert.equal(coldQuestion.receipt.draftId, savedHiddenDraft.id);
  phase = "restart:waiting-for-list_sets";
  listed = (await mcp.call("list_sets")).sets;
  for (const set of diskBefore) assert.equal(listed.find((item) => item.id === set.id).cardCount, set.cards.length);
  await attach();
  phase = "restart:renderer-attached";
  assert.equal(await visible(), false, "Cold question intake and synchronous list_sets must remain hidden.");
  const reloaded = await snapshot();
  assert.deepEqual(reloaded.workspace.sets.filter((set) => fixtureIds.has(set.id)), diskBefore);
  assert.deepEqual(reloaded.workspace.questionDrafts, questionDraftsBeforeRestart);
  assert.deepEqual(questionHistory(reloaded), originalHistory);
  importedDraft(reloaded, coldQuestion.receipt, hiddenDraftRequest.draft.items);
  if (discovered) {
    assert.deepEqual(reloaded.workspace.questionDrafts.find((draft) => draft.id === discovered.storedDraft.id), discovered.storedDraft);
    pass("course-scoped discovery receipt and exact authoring draft survive shutdown and MCP reconnect");
  }
  await writeFile(join(profile, "synthetic-reloaded-workspace.json"), JSON.stringify(reloaded, null, 2));
  pass("graceful foreground shutdown releases every profile process; hidden relaunch reads identical disk-persisted sets and durable receipt");
  pass("cold question replay finds the exact disk-persisted draft and both durable receipts after restart, with no duplicate or history mutation");
  phase = "quitting-hidden-worker";
  await quit();
  pass("quitting the hidden worker releases the isolated WebView2 profile without forced cleanup");
  assert.deepEqual(pageErrors, []);
  evidence.result = "passed";
} catch (error) {
  await diagnostic();
  evidence.result = "failed";
  evidence.error = { message: error.message, stack: error.stack };
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(profile, "failure.png"), fullPage: true }).catch(() => {});
    evidence.page = await page.evaluate(() => ({ hash: location.hash, text: document.body.innerText.slice(0, 4000) })).catch(String);
  }
  throw error;
} finally {
  clearInterval(diagnosticTimer);
  evidence.lastDiagnostic = lastDiagnostic;
  for (const client of [...clients]) await client.close().catch(() => {});
  // Include a worker that started but failed before its CDP endpoint became ready.
  if (initiallyEmpty) for (const pid of await nativePids().catch(() => [])) ownedPids.add(pid);
  if (evidence.result !== "passed") await (evidence.shutdowns.at(-1)?.error ? Promise.reject(Error("A previous shutdown barrier already failed.")) : quit()).catch(async (error) => {
    evidence.failureCleanup = { reason: error.message, started: new Date().toISOString() };
    // Only PIDs observed in this proof's initially-empty executable path may be stopped.
    const current = await nativePids().catch(() => []);
    const ids = current.filter((pid) => ownedPids.has(pid));
    evidence.failureCleanup.nativePids = ids;
    if (ids.length) await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "($env:LUMEN_BG_PROOF_PIDS -split ',') | ForEach-Object { Stop-Process -Id ([int]$_) -ErrorAction SilentlyContinue }"],
      { env: { ...env, LUMEN_BG_PROOF_PIDS: ids.join(",") }, windowsHide: true }).catch(() => {});
    const webviews = await profileWebviews().catch(() => []);
    evidence.failureCleanup.webviews = webviews;
    if (webviews.length) await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "($env:LUMEN_BG_PROOF_PIDS -split ',') | ForEach-Object { Stop-Process -Id ([int]$_) -ErrorAction SilentlyContinue }"],
      { env: { ...env, LUMEN_BG_PROOF_PIDS: webviews.map((item) => item.id).join(",") }, windowsHide: true }).catch(() => {});
    try {
      await until("failure cleanup releases exact-profile WebView2 processes", async () => {
        evidence.failureCleanup.remainingWebviews = await profileWebviews();
        return evidence.failureCleanup.remainingWebviews;
      }, (processes) => Array.isArray(processes) && processes.length === 0, 10000);
    } catch (cleanupError) { evidence.failureCleanup.error = cleanupError.message; }
    evidence.failureCleanup.finished = new Date().toISOString();
  });
  if (forwarding?.exitCode === null && forwarding.signalCode === null) forwarding.kill();
  await browser?.close().catch(() => {});
  evidence.finished = new Date().toISOString();
  await writeFile(join(profile, "report.json"), JSON.stringify(evidence, null, 2));
  console.log(`Evidence retained in ${profile}`);
}
