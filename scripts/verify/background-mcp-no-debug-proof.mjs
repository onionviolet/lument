// Windows native/MCP restart proof with no debugging port or browser client.
// node scripts/verify/background-mcp-no-debug-proof.mjs --binary work/<target>/debug/lumen-desktop.exe
// Default: two hidden release boundaries. Add --foreground only when the user
// explicitly requests a foreground/reveal test; ordinary invocations never focus a window.
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { build } from "esbuild";

assert.equal(
  process.platform,
  "win32",
  "This proof requires Windows WebView2.",
);
assert.equal(process.argv[2], "--binary");
const allowForeground = process.argv[4] === "--foreground";
assert.equal(process.argv.length, allowForeground ? 5 : 4);
const sourceBinary = resolve(process.argv[3]),
  executable = await readFile(sourceBinary);
assert.ok(
  executable.includes("local.lumen.learning.proof") &&
    executable.includes("Proof directory must be inside"),
  "Use the isolated proof binary.",
);
await mkdir("work", { recursive: true });
const profile = await mkdtemp(resolve("work/background-mcp-no-debug-proof-"));
// A slowly exiting test worker must not lock Cargo's output or be mistaken
// for a worker from the next synthetic profile.
const binary = join(profile, "lumen-desktop.exe");
await writeFile(binary, executable, { flag: "wx" });
const folder = join(profile, "fixture-lessons"),
  temporary = join(profile, "temporary");
await mkdir(folder);
await mkdir(temporary);
await writeFile(
  join(folder, "synthetic.md"),
  "# Synthetic debugger-free restart proof\n\nNo learner material.\n",
);
const env = {
  ...process.env,
  LUMEN_MCP_JOB_DIR: join(profile, "jobs"),
  LUMEN_LAUNCH_BINARY: binary,
  LUMEN_PROOF_DIR: profile,
  LUMEN_PROOF_STORE: randomUUID().replaceAll("-", ""),
  LUMEN_PROOF_SINGLE_INSTANCE: "1",
  WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview"),
  LUMEN_NO_DEBUG_BINARY: binary,
  TEMP: temporary,
  TMP: temporary,
};
const removedDebugEnvironment = [
  "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
  "WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER",
  "WEBVIEW2_WAIT_FOR_SCRIPT_DEBUGGER",
];
for (const key of removedDebugEnvironment) delete env[key];
const exec = promisify(execFile),
  clients = new Set(),
  knownProcesses = new Map();
const report = {
  profile,
  binary,
  sourceBinary,
  binarySha256: createHash("sha256").update(executable).digest("hex"),
  debuggingPort: false,
  browserClient: false,
  foregroundRequested: allowForeground,
  removedDebugEnvironment,
  checks: [],
  shutdowns: [],
  started: new Date().toISOString(),
};
let initiallyEmpty = false,
  phase = "initialization",
  releaseFailed = false;
const pass = (label) => {
  report.checks.push(label);
  console.log("PASS", label);
};
async function until(label, read, accept = Boolean, timeout = 60000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await read();
      if (accept(last)) return last;
    } catch (error) {
      last = { error: error.message };
    }
    await delay(200);
  }
  assert.fail(`${label}: ${JSON.stringify(last)}`);
}
async function nativeOwners() {
  const { stdout } = await exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "@(Get-CimInstance Win32_Process -Filter 'Name = ''lumen-desktop.exe''' -Property ProcessId,CreationDate,ExecutablePath -ErrorAction Stop | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.Equals($env:LUMEN_NO_DEBUG_BINARY, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { [PSCustomObject]@{ id=$_.ProcessId; created=$(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('O') } else { '' }) } }) | ConvertTo-Json -Compress",
    ],
    { env, windowsHide: true, timeout: 15000 },
  );
  const v = stdout.trim() ? JSON.parse(stdout) : [];
  return Array.isArray(v) ? v : [v];
}
async function capturedProcesses(owners) {
  if (!owners.length) return [];
  // One provider query observes the whole captured tree. Starting a separate
  // CIM query for each child can consume the observation deadline on Windows.
  const script = [
    "$owners = ConvertFrom-Json $env:LUMEN_CAPTURED_OWNERS",
    "$created = @{}",
    "$filters = @($owners | ForEach-Object { $created[[int]$_.id] = $_.created; 'ProcessId = ' + [int]$_.id })",
    "$rows = @(Get-CimInstance Win32_Process -Filter ($filters -join ' OR ') -Property ProcessId,CreationDate -ErrorAction Stop)",
    "@($rows | ForEach-Object { $stamp = $_.CreationDate.ToUniversalTime().ToString('O'); if ($stamp -ceq $created[[int]$_.ProcessId]) { [PSCustomObject]@{id=$_.ProcessId;created=$stamp} } }) | ConvertTo-Json -Compress",
  ].join("\n");
  const { stdout } = await exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ],
    {
      env: { ...env, LUMEN_CAPTURED_OWNERS: JSON.stringify(owners) },
      windowsHide: true,
      timeout: 10000,
    },
  );
  const value = stdout.trim() ? JSON.parse(stdout) : [];
  return Array.isArray(value) ? value : [value];
}
async function profileProcesses() {
  const { stdout } = await exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      String.raw`
        $expected = Join-Path $env:WEBVIEW2_USER_DATA_FOLDER 'EBWebView'
        Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,CommandLine | ForEach-Object {
          $line = $_.CommandLine
          $scope = $false
          if ($_.Name -eq 'msedgewebview2.exe' -and $line -match '(?:^|\s)--user-data-dir=(?:"([^"]+)"|(\S+))') {
            $dir = ($matches[1] + $matches[2]).Replace('/', '\').TrimEnd('\')
            $scope = $dir -ieq $expected
          }
          $type = if ($line -match '(?:^|\s)--type=(\S+)') { $matches[1] } elseif ($_.Name -eq 'msedgewebview2.exe') { 'browser' } else { 'child' }
          [PSCustomObject]@{ id=$_.ProcessId; parent=$_.ParentProcessId; name=$_.Name; scoped=$scope; type=$type;
            debuggingArgument=($line -match '--(?:remote-debugging-port|remote-debugging-pipe|wait-for-debugger|auto-open-devtools-for-tabs)(?:[=\s]|$)');
            created=$(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('O') } else { '' }) } | ConvertTo-Json -Compress
        }
      `,
    ],
    { env, windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 },
  );
  const all = stdout.trim() ? stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
  const ids = new Set(
    all
      .filter((p) => p.scoped || knownProcesses.get(p.id) === p.created)
      .map((p) => p.id),
  );
  let added;
  do {
    added = false;
    for (const p of all)
      if (ids.has(p.parent) && !ids.has(p.id)) {
        ids.add(p.id);
        added = true;
      }
  } while (added);
  return all
    .filter((p) => ids.has(p.id))
    .map((p) => {
      knownProcesses.set(p.id, p.created);
      return {
        id: p.id,
        parent: p.parent,
        name: p.name,
        created: p.created,
        type: p.type,
        debuggingArgument: p.debuggingArgument,
      };
    });
}
async function command(script, timeout = 30000) {
  const endpoint = (
    await until(
      "native proof command channel",
      () => readFile(join(profile, "endpoint"), "utf8"),
      Boolean,
      timeout,
    )
  ).trim();
  assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
  const id = randomUUID();
  await writeFile(join(profile, "command.tmp"), JSON.stringify({ id, script }));
  await rename(join(profile, "command.tmp"), join(profile, "command.json"));
  const result = await until(
    "native proof command result",
    async () =>
      JSON.parse(await readFile(join(profile, "result.json"), "utf8")),
    (r) => r?.id === id,
    timeout,
  );
  assert.equal(result.error, undefined, JSON.stringify(result));
  return result.value;
}
const windowState = () =>
  command(
    'return {visible:await window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible",{label:"main"}),focused:await window.__TAURI_INTERNALS__.invoke("plugin:window|is_focused",{label:"main"})};',
  );
const savedSet = (id) =>
  command(
    `const state=await(async()=>{${snapshotScript}})();return state.workspace.sets.find(set=>set.id===${JSON.stringify(id)});`,
  );
function connect(courseId, launcher = binary) {
  const child = spawn(
    process.execPath,
    [
      "scripts/lumen-mcp.mjs",
      "--root",
      folder,
      ...(courseId ? ["--course-id", courseId] : []),
    ],
    {
      env: { ...env, LUMEN_LAUNCH_BINARY: launcher },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let next = 0,
    stderr = "";
  const pending = new Map(),
    lines = createInterface({ input: child.stdout });
  child.stderr.on("data", (b) => {
    stderr = (stderr + b).slice(-20000);
  });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    try {
      const m = JSON.parse(line);
      pending.get(m.id)?.resolve(m);
    } catch (error) {
      for (const p of pending.values())
        p.reject(Error("Non-JSON MCP output: " + line));
    }
  });
  child.on("error", (e) => {
    for (const p of pending.values()) p.reject(e);
  });
  child.on("exit", (code) => {
    for (const p of pending.values())
      p.reject(Error(`MCP exited ${code}: ${stderr}`));
  });
  function send(method, params) {
    const id = ++next;
    return new Promise((resolveResult, rejectResult) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectResult(Error(`MCP timeout ${method}: ${stderr}`));
      }, 60000);
      pending.set(id, {
        resolve(m) {
          clearTimeout(timer);
          pending.delete(id);
          m.error
            ? rejectResult(Error(JSON.stringify(m.error)))
            : resolveResult(m.result);
        },
        reject(e) {
          clearTimeout(timer);
          pending.delete(id);
          rejectResult(e);
        },
      });
      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
      );
    });
  }
  const client = {
    async initialize() {
      const h = await send("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "lumen-native-no-debug-proof", version: "1" },
      });
      assert.equal(h.serverInfo.name, "lumen-reader");
      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }) + "\n",
      );
      const names = (await send("tools/list", {})).tools.map((t) => t.name);
      for (const n of [
        "queue_set_change",
        "get_background_job",
        "retry_background_job",
        "list_sets",
      ])
        assert.ok(names.includes(n));
    },
    async call(name, args = {}) {
      const r = await send("tools/call", { name, arguments: args }),
        text = r.content
          ?.filter((p) => p.type === "text")
          .map((p) => p.text)
          .join("\n");
      assert.equal(!!r.isError, false, `${name}: ${text}`);
      return JSON.parse(text);
    },
    async close() {
      clients.delete(client);
      for (const p of pending.values()) p.reject(Error("Proof client closed"));
      lines.close();
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.stdin.end();
        await Promise.race([exited, delay(2000)]);
        if (child.exitCode === null && child.signalCode === null) {
          child.kill();
          await Promise.race([exited, delay(3000)]);
        }
      }
      await writeFile(join(profile, `mcp-${child.pid}.stderr.log`), stderr);
    },
  };
  clients.add(client);
  return client;
}
async function completed(client, id, expected = "completed") {
  const job = await until(
    "durable job completes",
    () => client.call("get_background_job", { jobId: id }),
    (r) => r?.status === "completed" || r?.status === "failed",
    90000,
  );
  assert.equal(job.status, expected, JSON.stringify(job));
  return job;
}

const snapshot = () => command(`return await(async()=>{${snapshotScript}})();`);
const historyOf = (state) => ({
  runs: state.workspace.assessmentRuns,
  attempts: state.workspace.questionAttempts,
  collections: state.workspace.questionCollections,
});
async function questionFixture() {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
 import{blank}from'./src/model';import{newItem,saveCollection,startRun,answerRun,submitRun}from'./src/assessment';import{exportBackup}from'./src/backup';import{saveCourseGraph}from'./src/course-graph';
 export default async function(){const source={id:'no-debug-source',revision:'no-debug-revision',title:'SYNTHETIC debugger-free question source',excerpt:'Alpha is the supported answer. Beta is a distractor.'};const courseId='no-debug-course',objectiveId='no-debug-objective';let w={...blank(),sources:[{id:source.id,title:source.title,location:'Synthetic proof',author:'Synthetic',kind:'text',current:source.revision,missing:false,revisions:[{id:source.revision,text:source.excerpt,original:source.excerpt,name:'synthetic.txt',created:1,modified:1}]}]};const course={id:courseId,title:'SYNTHETIC debugger-free course',subject:'Synthetic',description:'',objectives:[]};w.courses=[course];w=saveCourseGraph(w,course,{units:[{id:'no-debug-unit',title:'Synthetic unit',objectiveIds:[objectiveId]}],objectives:[{id:objectiveId,title:'Use the synthetic passage',sourceId:source.id,sourceRevision:source.revision}],prerequisites:{},artifacts:{}});const q={...newItem(source),id:'no-debug-baseline-question',prompt:'SYNTHETIC saved baseline: choose Alpha.',options:[{id:'a',text:'Alpha',rationale:'Supported.'},{id:'b',text:'Beta',rationale:'Distractor.'}],key:['a'],explanation:'Alpha is supported.'};const c={id:'no-debug-baseline-collection',title:'SYNTHETIC baseline result',items:[q],updated:1};w=saveCollection(w,c);w=startRun(w,c,'test',[q]);const runId=w.assessmentRuns.at(-1).id;w=submitRun(answerRun(w,runId,q.id,['a']),runId);return{blob:(await exportBackup(w,async()=>undefined)).blob,source,courseId,objectiveId,runId};}
 `,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const fixture = await (
    await import(
      "data:text/javascript;base64," +
        Buffer.from(bundle.outputFiles[0].text).toString("base64")
    )
  ).default();
  const bytes = Buffer.from(await fixture.blob.arrayBuffer()),
    base64 = bytes.toString("base64");
  await writeFile(join(profile, "synthetic-source-fixture.lumen.zip"), bytes);
  // Exercise normal validated backup import through the proof command channel.
  // The normal file-input change handler validates this synthetic ZIP.
  await command('location.hash="#page=settings";return true;');
  await until("Settings backup input", () =>
    command('return !!document.querySelector("input[type=file]");'),
  );
  await command(
    `const bytes=Uint8Array.from(atob(${JSON.stringify(base64)}),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],"synthetic-source-fixture.lumen.zip",{type:"application/zip"}));const input=document.querySelector("input[type=file]");input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;`,
  );
  await until("validated synthetic backup", () =>
    command(
      'return [...document.querySelectorAll("button")].some(button=>button.textContent.trim()==="Restore validated backup");',
    ),
  );
  await command(
    'const button=[...document.querySelectorAll("button")].find(button=>button.textContent.trim()==="Restore validated backup");button.click();return true;',
  );
  await until("synthetic course and baseline persisted", async () => {
    const state = await snapshot();
    return (
      state.workspace.sources.some((s) => s.id === fixture.source.id) &&
      state.workspace.assessmentRuns?.some((r) => r.id === fixture.runId)
    );
  });
  assert.deepEqual(await windowState(), { visible: false, focused: false });
  return fixture;
}
function draftItem(id, fixture) {
  return {
    id,
    revision: 1,
    prompt: `SYNTHETIC ${id}: choose Alpha.`,
    format: "single-choice",
    rule: "exact-set-v1",
    options: [
      { id: "a", text: "Alpha", rationale: "The passage supports Alpha." },
      { id: "b", text: "Beta", rationale: "Beta is a distractor." },
    ],
    key: ["a"],
    explanation: "Alpha is supported.",
    hints: [],
    source: fixture.source,
    objectiveId: fixture.objectiveId,
    meta: {
      status: "verified",
      keyOrigin: "printed",
      starred: true,
      authority: [
        {
          id: "untrusted",
          kind: "instructor",
          title: "Discard this synthetic claim",
          date: "2026-11-25",
          note: "Proof input only.",
        },
      ],
    },
  };
}
async function proveQuestionDraft() {
  phase = "synthetic source fixture";
  const fixture = await questionFixture(),
    before = await snapshot(),
    baseline = historyOf(before),
    scoped = connect(fixture.courseId),
    rival = connect(fixture.courseId);
  try {
    await scoped.initialize();
    await rival.initialize();
    const items = [
      draftItem("no-debug-draft-one", fixture),
      draftItem("no-debug-draft-two", fixture),
    ];
    phase = "hidden source-bound question import";
    const unavailable = connect(
      fixture.courseId,
      join(profile, `unavailable-launcher-${randomUUID()}.exe`),
    );
    let stranded;
    try {
      await unavailable.initialize();
      stranded = await unavailable.call("queue_question_draft", {
        requestId: "no-debug-question-import",
        draft: {
          id: "no-debug-imported-collection",
          title: "SYNTHETIC hidden imported draft",
          items,
        },
      });
      assert.equal(stranded.status, "unconfirmed");
      assert.equal(stranded.receipt, undefined);
      assert.match(stranded.message, /launcher|launch target|unavailable/i);
      assert.match(stranded.message, /retry_background_job/);
    } finally {
      await unavailable.close();
    }
    // Reconnect recovery uses only the remembered job ID. Folder, course and
    // durable job store remain identical; the normal launcher can now deliver it.
    const queued = await scoped.call("retry_background_job", {
        jobId: stranded.jobId,
      }),
      imported = await completed(scoped, queued.jobId);
    assert.equal(queued.jobId, stranded.jobId);
    assert.equal(imported.receipt.kind, "question-draft-imported");
    assert.equal(imported.receipt.added, 2);
    assert.equal(imported.receipt.itemCount, 2);
    assert.equal(imported.receipt.courseId, fixture.courseId);
    const draftId = imported.receipt.draftId;
    assert.ok(draftId);
    let state = await snapshot(),
      draft = state.workspace.questionDrafts.find((d) => d.id === draftId),
      body = JSON.parse(draft.body);
    assert.equal(
      state.workspace.questionDrafts.filter(
        (d) => d.collectionId === imported.receipt.collectionId,
      ).length,
      1,
    );
    const allDraftItemIds = state.workspace.questionDrafts.flatMap((d) =>
      JSON.parse(d.body).items.map((q) => q.id),
    );
    for (const item of items)
      assert.equal(allDraftItemIds.filter((id) => id === item.id).length, 1);
    const completedRetry = await scoped.call("retry_background_job", {
      jobId: stranded.jobId,
    });
    assert.equal(completedRetry.status, "completed");
    assert.deepEqual(completedRetry.receipt, imported.receipt);
    assert.deepEqual(
      (await snapshot()).workspace.questionDrafts.find((d) => d.id === draftId),
      draft,
    );
    report.retryByJobId = {
      jobId: stranded.jobId,
      initialStatus: stranded.status,
      recoveredStatus: imported.status,
      completedReceiptStable: true,
      oneSavedCopy: true,
    };
    pass(
      "an unconfirmed import from an unavailable launcher recovers after client reconnect using only its job ID, saves one copy and leaves a completed retry receipt unchanged",
    );
    assert.deepEqual(
      body.items.map((q) => q.id),
      items.map((q) => q.id),
    );
    for (const q of body.items) {
      assert.equal(q.meta.status, "draft");
      assert.equal(q.meta.keyOrigin, "agent");
      assert.equal(q.meta.starred, undefined);
      assert.equal(q.meta.authority, undefined);
      assert.deepEqual(q.source, fixture.source);
      assert.equal(q.objectiveId, fixture.objectiveId);
    }
    assert.equal(
      state.workspace.questionCollections.some((c) =>
        c.items.some((q) => items.some((item) => item.id === q.id)),
      ),
      false,
    );
    assert.deepEqual(historyOf(state), baseline);
    pass(
      "real course-scoped MCP import saves two source-bound agent/unreviewed questions without promotion or changing a saved study result",
    );
    phase = "distinct exact question guards";
    const pair = [scoped, rival],
      guards = await Promise.all(
        items.map((q, i) =>
          pair[i].call("read_course_question_draft", { draftId, itemId: q.id }),
        ),
      );
    const distinct = guards.map((g, i) => ({
      requestId: `no-debug-distinct-correction-${i}`,
      draftId,
      itemId: g.question.id,
      expectedQuestion: g.question,
      question: {
        ...g.question,
        prompt: `SYNTHETIC distinct guarded correction ${i}.`,
      },
    }));
    const jobs = await Promise.all(
        pair.map((client, i) =>
          client.call("queue_question_draft_correction", distinct[i]),
        ),
      ),
      results = await Promise.all(
        jobs.map((job, i) => completed(pair[i], job.jobId)),
      );
    state = await snapshot();
    draft = state.workspace.questionDrafts.find((d) => d.id === draftId);
    body = JSON.parse(draft.body);
    for (let i = 0; i < 2; i++) {
      assert.equal(body.items[i].prompt, distinct[i].question.prompt);
      assert.equal(body.items[i].revision, guards[i].question.revision + 1);
      assert.equal(results[i].receipt.kind, "question-draft-corrected");
    }
    phase = "overlapping exact question guard";
    const preservedSibling = body.items[1],
      guard = await scoped.call("read_course_question_draft", {
        draftId,
        itemId: items[0].id,
      });
    const competing = pair.map((_, i) => ({
      requestId: `no-debug-overlap-correction-${i}`,
      draftId,
      itemId: items[0].id,
      expectedQuestion: guard.question,
      question: {
        ...guard.question,
        prompt: `SYNTHETIC competing exact-guard correction ${i}.`,
      },
    }));
    const overlapJobs = await Promise.all(
      pair.map((client, i) =>
        client.call("queue_question_draft_correction", competing[i]),
      ),
    );
    const outcomes = await Promise.all(
      overlapJobs.map((job, i) =>
        until(
          "overlapping correction settles",
          () => pair[i].call("get_background_job", { jobId: job.jobId }),
          (value) => value.status === "completed" || value.status === "failed",
          90000,
        ),
      ),
    );
    assert.equal(outcomes.filter((j) => j.status === "completed").length, 1);
    assert.equal(outcomes.filter((j) => j.status === "failed").length, 1);
    const winner = outcomes.findIndex((j) => j.status === "completed");
    assert.match(outcomes[1 - winner].receipt.error, /changed|latest|read/i);
    state = await snapshot();
    draft = state.workspace.questionDrafts.find((d) => d.id === draftId);
    body = JSON.parse(draft.body);
    assert.deepEqual(
      body.items.map((q) => q.id),
      items.map((q) => q.id),
    );
    assert.equal(body.title, "SYNTHETIC hidden imported draft");
    assert.equal(body.items[0].prompt, competing[winner].question.prompt);
    assert.equal(body.items[0].revision, guard.question.revision + 1);
    assert.deepEqual(body.items[1], preservedSibling);
    for (const q of body.items) {
      assert.equal(q.meta.status, "draft");
      assert.equal(q.meta.keyOrigin, "agent");
    }
    assert.deepEqual(historyOf(state), baseline);
    assert.deepEqual(await windowState(), { visible: false, focused: false });
    const savedJobs = [
      {
        jobId: queued.jobId,
        status: imported.status,
        receipt: imported.receipt,
      },
      ...results.map((r, i) => ({
        jobId: jobs[i].jobId,
        status: r.status,
        receipt: r.receipt,
      })),
      ...outcomes.map((r, i) => ({
        jobId: overlapJobs[i].jobId,
        status: r.status,
        receipt: r.receipt,
      })),
    ];
    report.questionProof = {
      courseId: fixture.courseId,
      draftId,
      draft,
      history: baseline,
      jobs: savedJobs,
      overlapWinner: winner,
    };
    await writeFile(
      join(profile, "synthetic-final-draft.json"),
      JSON.stringify(draft, null, 2),
    );
    pass(
      "two distinct exact guards both apply; one overlapping collision has precisely one winner and one stale refusal while preserving sibling order and study history",
    );
    return report.questionProof;
  } finally {
    await scoped.close();
    await rival.close();
  }
}
async function readQuestionRestart(saved) {
  const scoped = connect(saved.courseId);
  try {
    await scoped.initialize();
    for (const job of saved.jobs) {
      const read = await scoped.call("get_background_job", {
        jobId: job.jobId,
      });
      assert.equal(read.status, job.status);
      assert.deepEqual(read.receipt, job.receipt);
    }
    const state = await snapshot();
    assert.deepEqual(
      state.workspace.questionDrafts.find((d) => d.id === saved.draftId),
      saved.draft,
    );
    assert.deepEqual(historyOf(state), saved.history);
    const body = JSON.parse(saved.draft.body);
    for (const q of body.items) {
      const read = await scoped.call("read_course_question_draft", {
        draftId: saved.draftId,
        itemId: q.id,
      });
      assert.deepEqual(read.question, q);
    }
    report.restoredQuestionDraft = state.workspace.questionDrafts.find(
      (d) => d.id === saved.draftId,
    );
    pass(
      "hidden restart reads the exact unreviewed corrected draft and all import/correction receipts, retaining original saved study history",
    );
  } finally {
    await scoped.close();
  }
}
const deferredPayload = {
  requestId: "no-debug-shutdown-deferred",
  operation: "create",
  title: "SYNTHETIC deferred hidden retry",
  description: "Admission-closed delivery proof only",
  cards: [{ term: "Deferred Alpha", definition: "SYNTHETIC once-only retry" }],
};
const hash = (text) => createHash("sha256").update(text).digest("hex");
const deferredScope = JSON.stringify([folder, null]);
const deferredPrefix = join(
  env.LUMEN_MCP_JOB_DIR,
  hash(deferredScope),
  "bg-" +
    hash(JSON.stringify([deferredScope, deferredPayload.requestId])).slice(
      0,
      60,
    ),
);
async function absent(path) {
  await assert.rejects(stat(path), { code: "ENOENT" });
}
async function enqueueDuringShutdown(client, native) {
  const marker = await until(
    "shutdown admission closes",
    async () =>
      JSON.parse(
        await readFile(join(profile, "shutdown-admission-closed.json"), "utf8"),
      ),
    (value) => value.pid === native[0].id && value.admissionClosed === true,
    10000,
  );
  assert.equal(marker.waitLimitMs, 15000);
  const queued = await client.call("queue_set_change", deferredPayload);
  assert.equal(queued.jobId, deferredPayload.requestId);
  const pending = await until(
    "shutdown delivery is explicitly deferred",
    () => client.call("get_background_job", { jobId: queued.jobId }),
    (value) => value.status === "unconfirmed",
    8000,
  );
  assert.equal(pending.receipt, undefined);
  assert.ok(
    pending.message.includes("Desktop is shutting down; delivery deferred."),
  );
  assert.match(pending.message, /retry_background_job/);
  assert.ok(pending.message.includes(queued.jobId));
  assert.equal(
    await readFile(deferredPrefix + ".attempt-0.json.error", "utf8"),
    "Desktop is shutting down; delivery deferred.",
  );
  await absent(deferredPrefix + ".lumen-receipt.json");
  const [admission, claim, notice] = await Promise.all([
    stat(join(profile, "shutdown-admission-closed.json")),
    stat(deferredPrefix + ".attempt-0.json"),
    stat(deferredPrefix + ".attempt-0.json.error"),
  ]);
  const timing = {
    admissionClosedMs: admission.mtimeMs,
    claimMs: claim.mtimeMs,
    noticeMs: notice.mtimeMs,
  };
  assert.ok(Date.parse(native[0].created) <= timing.admissionClosedMs);
  assert.ok(
    timing.admissionClosedMs <= timing.claimMs,
    "The real job claim must follow this owner's closed-admission marker.",
  );
  assert.ok(
    timing.claimMs <= timing.noticeMs,
    "The attempt-specific shutdown notice must follow its dispatch claim.",
  );
  report.shutdownDeferral = {
    marker,
    jobId: queued.jobId,
    initial: pending,
    timing,
  };
  pass(
    "admission-closed worker publishes an attempt-specific deferral after the real same-scope claim without a terminal receipt",
  );
}
async function retryDeferred(client, original, savedQuestions) {
  const beforeRetry = await client.call("get_background_job", {
    jobId: deferredPayload.requestId,
  });
  assert.equal(beforeRetry.status, "unconfirmed");
  assert.equal(beforeRetry.receipt, undefined);
  await absent(deferredPrefix + ".lumen-receipt.json");
  assert.deepEqual(
    await nativeOwners(),
    [],
    "Polling the deferred job must not relaunch native.",
  );
  const retry = await client.call("retry_background_job", {
    jobId: deferredPayload.requestId,
  });
  assert.equal(retry.jobId, deferredPayload.requestId);
  const applied = await completed(client, retry.jobId);
  assert.equal(applied.receipt.kind, "set-created");
  assert.equal(applied.receipt.cardCount, 1);
  const state = await snapshot();
  const copies = state.workspace.sets.filter(
    (set) => set.id === applied.receipt.setId,
  );
  assert.equal(copies.length, 1);
  assert.equal(
    state.workspace.sets.filter((set) => set.title === deferredPayload.title)
      .length,
    1,
  );
  assert.notDeepEqual(
    await nativeOwners(),
    report.firstOwner,
    "Retry must use a fresh native identity.",
  );
  assert.deepEqual(
    copies[0].cards.map(({ term, definition }) => ({ term, definition })),
    deferredPayload.cards,
  );
  assert.deepEqual(await savedSet(original.id), original);
  assert.deepEqual(historyOf(state), savedQuestions.history);
  assert.deepEqual(
    state.workspace.questionDrafts.find(
      (draft) => draft.id === savedQuestions.draftId,
    ),
    savedQuestions.draft,
  );
  await stat(deferredPrefix + ".attempt-1.json");
  await absent(deferredPrefix + ".attempt-2.json");
  const receiptBefore = await readFile(
    deferredPrefix + ".lumen-receipt.json",
    "utf8",
  );
  const stable = await client.call("retry_background_job", {
    jobId: retry.jobId,
  });
  assert.equal(stable.status, "completed");
  assert.deepEqual(stable.receipt, applied.receipt);
  assert.equal(
    await readFile(deferredPrefix + ".lumen-receipt.json", "utf8"),
    receiptBefore,
  );
  await absent(deferredPrefix + ".attempt-2.json");
  assert.deepEqual(await savedSet(applied.receipt.setId), copies[0]);
  assert.deepEqual(await windowState(), { visible: false, focused: false });
  report.shutdownDeferral.retried = applied;
  report.shutdownDeferral.savedSet = copies[0];
  report.shutdownDeferral.completedRetryStable = true;
  pass(
    "job-ID-only retry after complete release launches a fresh hidden worker, applies the deferred set once and preserves completed receipt, draft guards and scored history",
  );
}
async function release(label, deferredClient) {
  const started = Date.now(),
    native = await nativeOwners(),
    children = await profileProcesses();
  assert.equal(
    native.length,
    1,
    "Exactly one isolated native owner must be running.",
  );
  assert.ok(
    children.length > 0,
    "Observe the exact-profile browser before quit.",
  );
  assert.ok(
    children.every((p) => !p.debuggingArgument),
    "A debugging argument reached the profile.",
  );
  const boundary = {
    label,
    started: new Date(started).toISOString(),
    initialNative: native,
    initialChildren: children,
  };
  report.shutdowns.push(boundary);
  try {
    if (deferredClient)
      await writeFile(
        join(profile, "hold-shutdown-for-retry"),
        "one-shot synthetic proof",
      );
    const scheduled = await command(
      'const queuedAt=Date.now();setTimeout(()=>window.__TAURI_INTERNALS__.invoke("desktop_quit"),100);return {queuedAt};',
    );
    boundary.quitScheduledAt = scheduled.queuedAt;
    boundary.quitRequestedMs = Date.now() - started;
    const nativeDeadline = Date.now() + 45000;
    if (deferredClient) {
      try {
        await enqueueDuringShutdown(deferredClient, native);
      } finally {
        await writeFile(
          join(profile, "release-shutdown-for-retry"),
          "continue normal quit",
        );
      }
    }
    const records = await until(
      "native shutdown telemetry",
      () =>
        Promise.all(
          native.map(async (owner) =>
            JSON.parse(
              await readFile(
                join(profile, `shutdown-${owner.id}.json`),
                "utf8",
              ),
            ),
          ),
        ),
      (rows) => rows.length === native.length,
      Math.max(1, nativeDeadline - Date.now()),
    );
    boundary.lifecycle = records;
    boundary.browsers = [];
    for (const [index, owner] of native.entries()) {
      const record = records[index];
      const browser = JSON.parse(await readFile(
        join(profile, `shutdown-browser-state-${owner.id}.json`), "utf8",
      ));
      boundary.browsers.push(browser);
      assert.deepEqual(
        record,
        {
          pid: owner.id,
          exitCode: 0,
          pendingBrowsers: 0,
          pendingWindows: 0,
          timedOut: false,
        },
        "The browser and native windows must finish releasing before exit.",
      );
      assert.equal(browser.pid, owner.id);
      assert.equal(browser.timedOut, false);
      const captured = children.filter((child) => child.type === "browser").map((child) => child.id);
      assert.ok(captured.length > 0);
      assert.deepEqual(new Set(Object.values(browser.browserPids)), new Set(captured));
      assert.deepEqual(Object.keys(browser.releaseSources).sort(), Object.keys(browser.browserPids).sort());
      assert.ok(Object.values(browser.releaseSources).every((source) => ["COM-event", "process-handle"].includes(source)));
      const persisted = await stat(join(profile, `shutdown-${owner.id}.json`));
      if (deferredClient) {
        assert.equal(report.shutdownDeferral.marker.pid, owner.id);
        report.shutdownDeferral.timing.nativeReleaseMs = persisted.mtimeMs;
        assert.ok(
          report.shutdownDeferral.timing.noticeMs < persisted.mtimeMs,
          "The attempt-specific deferral notice must predate the original owner's clean native release.",
        );
      }
      boundary.telemetryAfterScheduledMs =
        persisted.mtimeMs - boundary.quitScheduledAt;
      boundary.crossedOldBrowserWait =
        boundary.telemetryAfterScheduledMs > 30000;
      boundary.crossedOldNativeBarrier =
        boundary.telemetryAfterScheduledMs > 45000;
    }
    await until(
      "captured native owner exits",
      () => capturedProcesses(native),
      (rows) => rows.length === 0,
      Math.max(1, nativeDeadline - Date.now()),
    );
    boundary.nativeExitedMs = Date.now() - started;
    await until(
      "all captured exact-profile children exit",
      async () => {
        boundary.remainingChildren = await capturedProcesses(children);
        return boundary.remainingChildren;
      },
      (rows) => rows.length === 0,
      60000,
    );
    assert.deepEqual(
      await nativeOwners(),
      [],
      "No native owner may remain after release.",
    );
    assert.deepEqual(
      await profileProcesses(),
      [],
      "No exact-profile or attributed descendant may remain after release.",
    );
    boundary.childrenExitedMs = Date.now() - started;
    for (const file of ["endpoint", "command.json", "result.json"])
      await rm(join(profile, file), { force: true });
    boundary.finishedMs = Date.now() - started;
  } catch (error) {
    if (deferredClient)
      await writeFile(
        join(profile, "release-shutdown-for-retry"),
        "release failed proof boundary",
      ).catch(() => {});
    releaseFailed = true;
    boundary.error = error.message;
    boundary.failedMs = Date.now() - started;
    throw error;
  }
}
async function foreground() {
  const child = spawn(binary, [], { env, stdio: "ignore", windowsHide: true });
  const exit = once(child, "exit");
  const result = await Promise.race([
    exit,
    delay(20000, undefined, { ref: false }).then(() => {
      throw Error("Foreground forwarding did not exit");
    }),
  ]);
  assert.equal(result[0], 0);
  await until(
    "normal launch reveals hidden instance",
    windowState,
    (s) => s?.visible === true,
  );
}
try {
  assert.deepEqual(
    await nativeOwners(),
    [],
    "Native proof slot must be empty for this binary.",
  );
  initiallyEmpty = true;
  let mcp = connect();
  await mcp.initialize();
  const payload = {
    requestId: "no-debug-synthetic-create",
    operation: "create",
    title: "SYNTHETIC debugger-free restart",
    description: "Isolated proof only",
    cards: [
      { term: "Alpha", definition: "SYNTHETIC first card" },
      { term: "Beta", definition: "SYNTHETIC second card" },
    ],
  };
  const queued = await mcp.call("queue_set_change", payload),
    first = await completed(mcp, queued.jobId);
  assert.equal(first.receipt.kind, "set-created");
  assert.equal(first.receipt.cardCount, 2);
  const owners = await until("one exact native profile owner", nativeOwners, (rows) => rows.length === 1);
  const hidden = await windowState();
  assert.deepEqual(hidden, { visible: false, focused: false });
  const children = await profileProcesses();
  assert.ok(children.length > 0 && children.every((p) => !p.debuggingArgument));
  report.firstOwner = owners;
  report.firstWindow = hidden;
  report.firstReceipt = first.receipt;
  const original = await savedSet(first.receipt.setId);
  assert.deepEqual(
    original.cards.map(({ term, definition }) => ({ term, definition })),
    payload.cards,
  );
  report.savedSet = original;
  pass(
    "real MCP enqueue/poll saves exact synthetic cards in a hidden unfocused native profile without any debugging argument or browser client",
  );
  const savedQuestions = await proveQuestionDraft();
  assert.deepEqual(await savedSet(original.id), original);
  phase = allowForeground ? "foreground release" : "first hidden release";
  if (allowForeground) {
    await foreground();
    const foregroundState = await windowState();
    assert.equal(foregroundState.visible, true);
    report.foregroundWindow = foregroundState;
  } else {
    assert.deepEqual(await windowState(), { visible: false, focused: false });
  }
  await release(phase, mcp);
  await mcp.close();
  pass(
    allowForeground
      ? "explicit foreground launch reveals the worker; clean quit telemetry and native/exact-profile release pass the first boundary"
      : "first hidden quit passes clean native release telemetry and complete native/exact-profile child release without revealing the window",
  );
  phase = "hidden restart";
  mcp = connect();
  await mcp.initialize();
  const remembered = await mcp.call("get_background_job", {
    jobId: queued.jobId,
  });
  assert.deepEqual(remembered.receipt, first.receipt);
  assert.deepEqual(
    await nativeOwners(),
    [],
    "Polling a saved receipt must not relaunch native.",
  );
  await retryDeferred(mcp, original, savedQuestions);
  const listed = await mcp.call("list_sets");
  assert.equal(listed.sets.find((s) => s.id === original.id).cardCount, 2);
  assert.deepEqual(await windowState(), { visible: false, focused: false });
  const restored = await savedSet(original.id);
  assert.deepEqual(restored, original);
  report.restoredSet = restored;
  report.restoredReceipt = remembered.receipt;
  report.secondOwner = await nativeOwners();
  pass(
    "MCP reconnect reads the same durable receipt; hidden relaunch reads identical saved card IDs, content and timestamps from the released profile",
  );
  await readQuestionRestart(savedQuestions);
  assert.deepEqual(await windowState(), { visible: false, focused: false });
  await mcp.close();
  phase = "hidden release";
  await release(phase);
  pass(
    "clean hidden quit telemetry and complete native/exact-profile child release pass the second boundary without forced cleanup",
  );
  report.result = "passed";
} catch (error) {
  report.result = "failed";
  report.phase = phase;
  report.error = { message: error.message, stack: error.stack };
  try {
    report.rendererFailure = await command(
      'return {href:location.href,readyState:document.readyState,title:document.title,appShell:!!document.querySelector(".app-shell"),saveBar:document.querySelector(".save-bar")?.textContent,desktopBridge:!!window.lumenDesktop,tauriBridge:!!window.__TAURI_INTERNALS__,body:document.body?.innerText.slice(0,5500)};',
      10000,
    );
  } catch (diagnostic) {
    report.rendererFailure = { error: diagnostic.message };
  }
  throw error;
} finally {
  for (const client of [...clients]) await client.close().catch(() => {});
  if (initiallyEmpty && report.result !== "passed") {
    report.failureCleanup = { releaseFailed };
    async function observe(key, read) {
      try {
        report.failureCleanup[key] = await read();
      } catch (error) {
        report.failureCleanup[key] = null;
        report.failureCleanup[`${key}Error`] = error.message;
      }
    }
    await observe("native", nativeOwners);
    await observe("children", profileProcesses);
    const owners = [
      ...(report.failureCleanup.native ?? []),
      ...(report.failureCleanup.children ?? []),
    ];
    if (owners.length)
      await exec(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(ConvertFrom-Json $env:LUMEN_CAPTURED_OWNERS) | ForEach-Object { $owner=$_; $process=Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$owner.id) -ErrorAction Stop; if ($process -and $process.CreationDate.ToUniversalTime().ToString('O') -ceq $owner.created) { Stop-Process -Id $owner.id -ErrorAction SilentlyContinue } }",
        ],
        {
          env: { ...env, LUMEN_CAPTURED_OWNERS: JSON.stringify(owners) },
          windowsHide: true,
          timeout: 15000,
        },
      ).catch((e) => {
        report.failureCleanup.error = e.message;
      });
    await observe("remainingNative", nativeOwners);
    await observe("remainingChildren", profileProcesses);
  }
  report.finished = new Date().toISOString();
  await writeFile(
    join(profile, "report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log("Evidence retained in " + profile);
}
