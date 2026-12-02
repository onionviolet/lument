// macOS only. Build the isolated Tauri bundle before running from the repo root.
// node scripts/verify/tauri-mcp-question-scope-proof.mjs [path/to/Lumen\ Proof.app]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { snapshotScript } from "./workspace-snapshot.mjs";

assert.equal(process.platform, "darwin", "This proof uses macOS WKWebView.");
const bundle = resolve(
  process.argv[2] || "src-tauri/target/release/bundle/macos/Lumen Proof.app",
);
const identifier = await readFile(join(bundle, "Contents/Info.plist"), "utf8");
assert.match(identifier, /<string>local\.lumen\.learning\.proof<\/string>/);
const binary = join(bundle, "Contents/MacOS/lumen-desktop");
const executable = await readFile(binary);
assert.ok(
  executable.includes("Proof directory must be inside"),
  "Refusing a binary without the proof-feature profile guard.",
);

await mkdir("work", { recursive: true });
const profile = await mkdtemp(resolve("work/tauri-mcp-question-scope-proof-"));
const lessons = join(profile, "lessons");
await mkdir(lessons);
Object.assign(process.env, {
  LUMEN_PROOF_DIR: profile,
  LUMEN_PROOF_STORE: randomUUID().replaceAll("-", ""),
  LUMEN_PROOF_SINGLE_INSTANCE: "1",
  LUMEN_MCP_JOB_DIR: join(profile, "jobs"),
  LUMEN_LAUNCH_BINARY: binary,
});
const { run } = await import("./tauri-driver.mjs");
const checks = [];
const evidence = {
  profile,
  binary,
  binarySha256: createHash("sha256").update(executable).digest("hex"),
  checks,
};
const pass = (label) => {
  checks.push(label);
  console.log("PASS", label);
};
let app;
const clients = [];

async function until(label, read, accept = Boolean) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const value = await read();
    if (accept(value)) return value;
    await delay(200);
  }
  throw Error("Timed out: " + label);
}
async function launch() {
  // Keep ownership of the cold process so teardown can target only this proof.
  await rm(join(profile, "endpoint"), { force: true });
  await rm(join(profile, "command.json"), { force: true });
  const requestId = randomUUID();
  const request = join(profile, requestId + ".lumen-request.json");
  await writeFile(
    request,
    JSON.stringify({ version: 1, id: requestId, kind: "list-sets" }),
  );
  app = spawn(binary, ["request-background", request], { stdio: "ignore" });
  await once(app, "spawn");
  await until("cold native list-sets receipt", async () => {
    if (app.exitCode !== null || app.signalCode !== null)
      throw Error(
        `Proof app exited during launch (${app.exitCode ?? app.signalCode}).`,
      );
    const file = join(profile, requestId + ".lumen-receipt.json");
    const body = await readFile(file, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    return body && JSON.parse(body).ok;
  });
  await checkHidden();
}
function snapshot() {
  return run(snapshotScript);
}
async function checkHidden() {
  assert.deepEqual(
    await run(`return await Promise.all([
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible", { label: "main" }),
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_focused", { label: "main" }),
  ]);`),
    [false, false],
  );
}
async function stop() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const ended = once(app, "exit");
  await run(
    'setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200); return true;',
    5000,
  ).catch(() => {});
  if (
    !(await Promise.race([
      ended.then(() => true),
      delay(5000, false, { ref: false }),
    ]))
  ) {
    app.kill();
    await ended;
    throw Error("The proof app required a forced exit.");
  }
}

async function connect(courseId) {
  const child = spawn(
    process.execPath,
    ["scripts/lumen-mcp.mjs", "--root", lessons, "--course-id", courseId],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  clients.push(child);
  const pending = new Map();
  let nextId = 0;
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-3000);
  });
  function fail(error) {
    for (const waiter of pending.values()) waiter.reject(error);
  }
  child.on("error", fail);
  child.on("exit", (code) =>
    fail(Error(`MCP for ${courseId} exited ${code}: ${stderr}`)),
  );
  child.stdin.on("error", fail);
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!line.trim()) return;
    try {
      const message = JSON.parse(line);
      pending.get(message.id)?.receive(message);
    } catch (error) {
      fail(error);
    }
  });
  const write = (message) =>
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  function send(method, params) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        clearTimeout(timer);
        pending.delete(id);
        callback(value);
      };
      const timer = setTimeout(
        () =>
          finish(
            reject,
            Error(`MCP timeout for ${courseId}: ${method}; ${stderr}`),
          ),
        55000,
      );
      pending.set(id, {
        reject: (error) => finish(reject, error),
        receive: (message) =>
          message.error
            ? finish(reject, Error(JSON.stringify(message.error)))
            : finish(resolve, message.result),
      });
      write({ id, method, params });
    });
  }
  const hello = await send("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "lumen-native-question-scope-proof", version: "1" },
  });
  assert.equal(hello.serverInfo.name, "lumen-reader");
  write({ method: "notifications/initialized" });
  return async (name, fields = {}) => {
    const result = await send("tools/call", { name, arguments: fields });
    const content = result.content.map((part) => part.text).join("\n");
    if (result.isError) throw Error(content);
    return JSON.parse(content);
  };
}
async function finished(call, jobId, status = "completed") {
  const result = await until(
    "MCP job " + jobId,
    () => call("get_background_job", { jobId }),
    (value) => ["completed", "failed"].includes(value.status),
  );
  assert.equal(result.status, status, JSON.stringify(result));
  return result.receipt;
}

async function fixture() {
  const bundled = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
      import base from './src/fixtures/old-v1-backup.json';
      import { exportBackup } from './src/backup';
      export default async function fixture() {
        const old = base.workspace;
        const original = old.questionCollections[0].items[0];
        const courses = ['scope-a','scope-b'].map(id => ({
          id, title: 'SYNTHETIC ' + id, subject: 'Fixture', description: '', objectives: [],
          readingSchedule: [{id: id + '-reading', date:'2026-01-01', topic:'Fixture',
            items:[{kind:'source', target:original.source.id, title:'Shared source', scope:'All'}]}]
        }));
        const w = {...old, courses};
        const blob = (await exportBackup(w, async () => undefined)).blob;
        const question = (id) => ({...original, id, objectiveId:undefined, prompt:'SYNTHETIC bounded scope ' + id});
        return {blob, initial: question('scope-original'), second: question('scope-second')};
      }`,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const source = Buffer.from(bundled.outputFiles[0].text).toString("base64");
  return (await import("data:text/javascript;base64," + source)).default();
}
async function restoreBackup(blob) {
  await run('location.hash="#page=settings"; return true;');
  await until("Settings file input", () =>
    run('return Boolean(document.querySelector("input[type=file]"));'),
  );
  const bytes = Buffer.from(await blob.arrayBuffer()).toString("base64");
  await run(`
    const bytes = Uint8Array.from(atob(${JSON.stringify(bytes)}), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "synthetic-scope.lumen.zip", { type: "application/zip" }));
    const input = document.querySelector("input[type=file]");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `);
  await until("validated backup button", () =>
    run(`return [...document.querySelectorAll("button")]
    .some((button) => button.textContent.trim() === "Restore validated backup");`),
  );
  await run(`[...document.querySelectorAll("button")]
    .find((button) => button.textContent.trim() === "Restore validated backup").click(); return true;`);
  await until(
    "restored synthetic courses and history",
    snapshot,
    ({ workspace }) =>
      workspace.courses?.some(({ id }) => id === "scope-a") &&
      workspace.assessmentRuns?.length > 0,
  );
  await checkHidden();
}

try {
  await launch();
  const sample = await fixture();
  await restoreBackup(sample.blob);
  const { workspace: baseline } = await snapshot();
  const scopeA = await connect("scope-a");
  const scopeB = await connect("scope-b");
  for (const call of [scopeA, scopeB]) {
    const { sources } = await call("list_course_sources");
    assert.ok(
      sources.some(
        (source) =>
          source.id === sample.initial.source.id &&
          source.currentRevision === sample.initial.source.revision,
      ),
    );
  }
  const id = "synthetic-native-scope-batch";
  const title = "SYNTHETIC private batch title";
  const first = {
    requestId: "scope-a-import",
    draft: { id, title, items: [sample.initial] },
  };
  await scopeA("queue_question_draft", first);
  const initial = await finished(scopeA, first.requestId);
  assert.equal(initial.added, 1);
  assert.equal(initial.courseId, "scope-a");
  const locator = { draftId: initial.draftId, itemId: sample.initial.id };
  const own = await scopeA("read_course_question_draft", locator);
  assert.equal(own.question.meta.status, "draft");
  assert.equal(own.question.meta.keyOrigin, "agent");
  await checkHidden();
  pass(
    "Both native MCP scopes see the shared source, and scope A imports and reads an unreviewed draft.",
  );

  const append = {
    requestId: "scope-a-append",
    draft: { id, title, items: [sample.second] },
  };
  const refusedInput = {
    ...append,
    requestId: "scope-b-append",
    draft: { ...append.draft, title: "SYNTHETIC scope B input" },
  };
  const beforeRefusal = (await snapshot()).workspace.questionDrafts;
  await scopeB("queue_question_draft", refusedInput);
  const refusal = await finished(scopeB, refusedInput.requestId, "failed");
  assert.match(refusal.error, /new collection ID/);
  assert.doesNotMatch(JSON.stringify(refusal), /private batch title|itemCount/);
  const replayByOtherScope = { ...first, requestId: "scope-b-replay" };
  await scopeB("queue_question_draft", replayByOtherScope);
  const deniedReplay = await finished(
    scopeB,
    replayByOtherScope.requestId,
    "failed",
  );
  assert.match(deniedReplay.error, /new collection ID/);
  assert.doesNotMatch(
    JSON.stringify(deniedReplay),
    /private batch title|itemCount/,
  );
  assert.deepEqual((await scopeB("list_course_question_drafts")).questions, []);
  await assert.rejects(
    () => scopeB("read_course_question_draft", locator),
    /unavailable in the configured course/,
  );
  await assert.rejects(
    () => scopeB("get_background_job", { jobId: first.requestId }),
    /unknown background job/i,
  );
  assert.deepEqual((await snapshot()).workspace.questionDrafts, beforeRefusal);
  pass(
    "Scope B cannot append, replay, list, read or retrieve scope A's job receipt, and the stored draft does not change.",
  );

  await scopeA("queue_question_draft", append);
  const appended = await finished(scopeA, append.requestId);
  assert.equal(appended.added, 1);
  assert.equal(appended.itemCount, 2);
  await scopeA("queue_question_draft", append);
  assert.deepEqual(await finished(scopeA, append.requestId), appended);
  const { workspace: beforeRestart } = await snapshot();
  const attachedDrafts = beforeRestart.questionDrafts.filter(
    (draft) => draft.id === locator.draftId,
  );
  assert.equal(attachedDrafts.length, 1);
  assert.equal(attachedDrafts[0].agentCourseId, "scope-a");
  assert.deepEqual(
    beforeRestart.questionDrafts.filter(
      (draft) => draft.id !== locator.draftId,
    ),
    baseline.questionDrafts,
  );
  assert.deepEqual(
    JSON.parse(attachedDrafts[0].body).items.map(({ id }) => id),
    [sample.initial.id, sample.second.id],
  );
  for (const field of [
    "questionCollections",
    "assessmentRuns",
    "questionAttempts",
  ])
    assert.deepEqual(beforeRestart[field], baseline[field]);
  await checkHidden();
  pass(
    "Scope A appends, retries the same request and preserves the original scored quiz records.",
  );

  await stop();
  await launch();
  const reconnected = await connect("scope-a");
  assert.deepEqual(await finished(reconnected, append.requestId), appended);
  const replay = { ...append, requestId: "scope-a-replay-after-restart" };
  await reconnected("queue_question_draft", replay);
  const repeated = await finished(reconnected, replay.requestId);
  assert.equal(repeated.repeated, true);
  assert.equal(repeated.added, 0);
  assert.equal(repeated.draftId, locator.draftId);
  const { workspace: afterRestart } = await snapshot();
  for (const field of [
    "questionDrafts",
    "questionCollections",
    "assessmentRuns",
    "questionAttempts",
  ])
    assert.deepEqual(afterRestart[field], beforeRestart[field]);
  const reopened = await reconnected("read_course_question_draft", {
    ...locator,
    itemId: sample.second.id,
  });
  assert.equal(reopened.question.id, sample.second.id);
  await checkHidden();
  pass(
    "After a cold hidden relaunch, scope A retrieves the original receipt, replays without a write and reads the appended item.",
  );
  evidence.result = "passed";
} catch (error) {
  evidence.result = "failed";
  evidence.error = error.stack;
  throw error;
} finally {
  for (const child of clients) child.kill();
  try {
    await stop();
  } catch (error) {
    evidence.result = "failed";
    evidence.cleanup = error.message;
    if (!evidence.error) throw error;
  } finally {
    await writeFile(
      join(profile, "report.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
    console.log("Evidence:", join(profile, "report.json"));
  }
}
