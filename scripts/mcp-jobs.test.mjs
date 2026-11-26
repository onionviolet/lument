import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute } from "node:path";
import { backgroundJobs, RECENT_BACKGROUND_JOBS } from "./mcp-jobs.mjs";

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), "lumen-mcp-jobs-test-"));
  const relativePath = relative(tmpdir(), directory);
  assert.ok(!isAbsolute(relativePath) && !relativePath.startsWith(".."));
  t.onTestFinished(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const payload = { title: "Synthetic", cards: [{ term: "A", definition: "B" }] };

test("discovers guarded correction receipts after reconnect without exposing question payloads or applying a changed retry", { timeout: 30_000 }, async (t) => {
  const directory = await workspace(t);
  let launches = 0;
  const launch = async (_action, file) => {
    launches++;
    const request = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file.replace(".lumen-request.json", ".lumen-receipt.json"), JSON.stringify({ id: request.id, ok: true, kind: "question-draft-corrected", itemId: "synthetic-item", revision: 2 }));
  };
  const fields = { courseId: "synthetic-course", draftId: "synthetic-draft", itemId: "synthetic-item", expectedQuestion: { prompt: "PRIVATE OLD" }, question: { prompt: "PRIVATE NEW" } };
  const first = backgroundJobs("synthetic-correction-scope", launch, directory);
  assert.equal((await first.enqueue("correct-one", "correct-question-draft", fields)).status, "completed");
  const reopened = backgroundJobs("synthetic-correction-scope", launch, directory);
  assert.equal((await reopened.enqueue("correct-one", "correct-question-draft", fields)).receipt.revision, 2);
  await assert.rejects(() => reopened.enqueue("correct-one", "correct-question-draft", { ...fields, question: { prompt: "DIFFERENT" } }), /different content/);
  const listed = await reopened.list();
  assert.equal(listed.jobs[0].operation, "correct-question-draft");
  assert.equal(JSON.stringify(listed).includes("PRIVATE"), false);
  assert.equal(launches, 1);
});
async function receipt(path, ok) {
  const request = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path.replace(".lumen-request.json", ".lumen-receipt.json"), JSON.stringify({ id: request.id, ok, ...(ok ? { kind: "set-created", setId: "synthetic" } : { error: "Synthetic refusal" }) }));
}

test("queues a stable request that survives MCP reconnect and canonical key ordering", async (t) => {
  const directory = await workspace(t);
  const launches = [];
  const launch = async (action, path) => { launches.push({ action, path }); };
  const first = backgroundJobs("course-a", launch, directory);
  assert.deepEqual(await first.enqueue("job-a", "create-set", { set: payload }), { jobId: "job-a", status: "queued" });
  const request = JSON.parse(await readFile(launches[0].path, "utf8"));
  assert.match(request.id, /^bg-[a-f0-9]{60}$/);
  assert.equal(launches[0].action, "request-background");
  const reconnected = backgroundJobs("course-a", launch, directory);
  assert.equal((await reconnected.status("job-a")).status, "queued");
  const reordered = { set: { cards: [{ definition: "B", term: "A" }], title: "Synthetic" } };
  assert.equal((await reconnected.enqueue("job-a", "create-set", reordered)).status, "queued");
  assert.equal(launches.length, 1);
  await assert.rejects(reconnected.enqueue("job-a", "create-set", { set: { ...payload, title: "Different" } }), /different content/);
});

test("initial concurrent clients publish one complete payload and one dispatch", async (t) => {
  const directory = await workspace(t), launches = [];
  const launch = async (_action, path) => { launches.push(JSON.parse(await readFile(path, "utf8"))); };
  const clients = Array.from({ length: 20 }, () => backgroundJobs("shared", launch, directory));
  const results = await Promise.all(clients.map((jobs) => jobs.enqueue("concurrent", "create-set", { set: payload })));
  assert.ok(results.every((result) => result.status === "queued"));
  assert.equal(launches.length, 1);
  assert.deepEqual(launches[0].set, payload);
  const [scope] = await readdir(directory);
  assert.ok((await readdir(join(directory, scope))).every((name) => !name.endsWith(".tmp")));
});

test("concurrent receipt-aware retries claim one next dispatch with the same request ID", async (t) => {
  const directory = await workspace(t), paths = [];
  let failing = true;
  const launch = async (_action, path) => { paths.push(path); if (failing) throw Error("Synthetic launcher unavailable"); };
  const jobs = backgroundJobs("retry", launch, directory);
  const failedLaunch = await jobs.enqueue("retry-job", "update-set", { setId: "synthetic", cards: payload.cards });
  assert.equal(failedLaunch.status, "unconfirmed");
  assert.match(failedLaunch.message, /launcher unavailable/);
  assert.match(failedLaunch.message, /retry_background_job/);
  assert.ok(failedLaunch.message.includes(JSON.stringify({ jobId: "retry-job" })));
  failing = false;
  const reconnected = Array.from({ length: 20 }, () => backgroundJobs("retry", launch, directory));
  const results = await Promise.all(reconnected.map((client) => client.enqueue("retry-job", "update-set", { cards: payload.cards, setId: "synthetic" })));
  assert.equal(paths.length, 2);
  assert.equal(paths[0], paths[1]);
  assert.ok(results.every((result) => result.status === "queued"));
  await receipt(paths[1], true);
  const settled = await jobs.enqueue("retry-job", "update-set", { setId: "synthetic", cards: payload.cards });
  assert.equal(settled.status, "completed");
  assert.equal(paths.length, 2);
});

test("completion and refusal receipts survive reconnect and prevent re-dispatch", async (t) => {
  const directory = await workspace(t);
  for (const ok of [true, false]) {
    let dispatched = 0;
    const launch = async (_action, path) => { dispatched++; await receipt(path, ok); };
    const jobs = backgroundJobs(`receipt-${ok}`, launch, directory, 0);
    const first = await jobs.enqueue("settled", "create-set", { set: payload });
    assert.equal(first.status, ok ? "completed" : "failed");
    const next = backgroundJobs(`receipt-${ok}`, launch, directory, 0);
    assert.deepEqual(await next.status("settled"), first);
    assert.deepEqual(await next.enqueue("settled", "create-set", { set: payload }), first);
    assert.deepEqual(await next.retry("settled"), first);
    assert.equal(dispatched, 1);
  }
});

test("retry-by-ID reconnect reuses the original request and competing retries claim exactly one dispatch", async (t) => {
  const directory = await workspace(t), dispatched = [];
  let unavailable = true;
  const launch = async (_action, file) => { dispatched.push({ file, body: await readFile(file, "utf8") }); if (unavailable) throw Error("Synthetic unavailable launcher"); };
  const first = backgroundJobs("retry-known-id", launch, directory);
  assert.equal((await first.enqueue("remembered-id", "update-set", { setId: "synthetic", cards: payload.cards })).status, "unconfirmed");
  unavailable = false;
  const peers = Array.from({ length: 20 }, () => backgroundJobs("retry-known-id", launch, directory));
  const results = await Promise.all(peers.map((queue) => queue.retry("remembered-id")));
  assert.ok(results.every((result) => result.status === "queued"));
  assert.equal(dispatched.length, 2);
  assert.deepEqual(dispatched[1], dispatched[0]);
  // Explicit retries of a fresh claim, status and list have no dispatch effect.
  await peers[0].retry("remembered-id");
  await peers[0].status("remembered-id");
  await peers[0].list();
  assert.equal(dispatched.length, 2);
  await receipt(dispatched[1].file, true);
  assert.equal((await peers[0].retry("remembered-id")).status, "completed");
  assert.equal(dispatched.length, 2);
});

test("retry-by-ID dispatches an expired claim but refuses unknown, transplanted, mismatched-course and unsupported stored requests", async (t) => {
  const directory = await workspace(t), paths = [];
  const scope = JSON.stringify(["synthetic-root", "course-a"]);
  const first = backgroundJobs(scope, async (_action, file) => paths.push(file), directory, 0);
  await first.enqueue("expired-id", "import-question-draft", { courseId: "course-a", draft: { id: "PRIVATE payload" } });
  const reopened = backgroundJobs(scope, async (_action, file) => paths.push(file), directory);
  // waitMs=0 proves the old claim expired; reconnect's normal grace protects the new claim.
  const expired = backgroundJobs(scope, async (_action, file) => paths.push(file), directory, 0);
  await expired.retry("expired-id");
  assert.equal(paths.length, 2);
  const original = JSON.parse(await readFile(paths[0], "utf8"));
  await assert.rejects(reopened.retry("missing-id"), /Unknown background job/);
  const other = backgroundJobs(JSON.stringify(["synthetic-root", "course-b"]), async () => { throw Error("Must not dispatch"); }, directory);
  await assert.rejects(other.retry("expired-id"), /Unknown background job/);
  for (const patch of [{ id: "bg-other-scope" }, { version: 2 }, { kind: "delete-everything" }, { courseId: "course-b" }]) {
    await writeFile(paths[0], JSON.stringify({ ...original, ...patch }));
    await assert.rejects(expired.retry("expired-id"), /identity|operation|scope/);
  }
  assert.equal(paths.length, 2);
});

test("scopes cannot inspect or collide with one another's stable job names", async (t) => {
  const directory = await workspace(t), ids = [];
  const launch = async (_action, path) => { ids.push(JSON.parse(await readFile(path, "utf8")).id); };
  const a = backgroundJobs("root-a/course-a", launch, directory);
  const b = backgroundJobs("root-a/course-b", launch, directory);
  await a.enqueue("same-name", "create-set", { set: payload });
  await assert.rejects(b.status("same-name"), /Unknown background job/);
  await b.enqueue("same-name", "create-set", { set: { ...payload, title: "Other course" } });
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  await assert.rejects(a.enqueue("../escape", "create-set", { set: payload }), /job ID/);
  await assert.rejects(a.enqueue("override", "create-set", { id: "overwrite", set: payload }), /envelope/);
  await assert.rejects(a.enqueue("oversized", "create-set", { text: "x".repeat(16 * 1024 * 1024) }), /16 MiB/);
});

test("an absent receipt becomes unconfirmed and retry keeps the request identity", async (t) => {
  const directory = await workspace(t), requests = [];
  const jobs = backgroundJobs("timeout", async (_action, path) => { requests.push(await readFile(path, "utf8")); }, directory, 0);
  assert.equal((await jobs.enqueue("timeout", "create-set", { set: payload })).status, "unconfirmed");
  assert.equal((await jobs.enqueue("timeout", "create-set", { set: payload })).status, "unconfirmed");
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
});

test("discovery summaries omit payloads and errors, refresh statuses, and preserve cursor pages across arrivals", async (t) => {
  const directory = await workspace(t), paths = new Map();
  const jobs = backgroundJobs("discover", async (_action, path) => { paths.set(JSON.parse(await readFile(path, "utf8")).set.title, path); }, directory);
  for (const id of ["one", "two", "three"]) await jobs.enqueue(id, "create-set", { set: { ...payload, title: id, description: "PRIVATE PAYLOAD" } });
  const first = await jobs.list({ limit: 1 });
  assert.equal(first.jobs.length, 1); assert.ok(first.nextCursor);
  await jobs.enqueue("arrival", "create-set", { set: { ...payload, title: "arrival" } });
  await receipt(paths.get("one"), true);
  await receipt(paths.get("two"), false);
  const remaining = await backgroundJobs("discover", async () => {}, directory).list({ cursor: first.nextCursor, limit: 50 });
  assert.deepEqual(new Set([...first.jobs, ...remaining.jobs].map(j => j.jobId)), new Set(["one", "two", "three"]));
  const all = await jobs.list();
  assert.equal(all.jobs.find(j => j.jobId === "one").status, "completed");
  assert.equal(all.jobs.find(j => j.jobId === "two").status, "failed");
  for (const row of all.jobs) assert.deepEqual(Object.keys(row).sort(), ["jobId", "operation", "recordedAt", "status"]);
  const privateFailure = backgroundJobs("private-error", async () => { throw Error("PRIVATE launcher details"); }, directory);
  await privateFailure.enqueue("failed-dispatch", "create-set", { set: payload });
  assert.equal((await privateFailure.list()).jobs[0].status, "unconfirmed");
  assert.ok(!JSON.stringify(await privateFailure.list()).includes("PRIVATE"));
  assert.ok(!JSON.stringify(all).includes("PRIVATE")); assert.ok(!JSON.stringify(all).includes("Synthetic refusal"));
  await assert.rejects(backgroundJobs("other", async () => {}, directory).list({ cursor: first.nextCursor }), /Invalid.*cursor/);
  assert.deepEqual((await backgroundJobs("other", async () => {}, directory).list()).jobs, []);
  for (const limit of [0, 51, 1.5]) await assert.rejects(jobs.list({ limit }), /limit/);
  await assert.rejects(jobs.list({ cursor: "garbage" }), /cursor/);
});

test("discovery is bounded and legacy/evicted jobs remain retrievable and reindexable without dispatch", { timeout: 30_000 }, async (t) => {
  const directory = await workspace(t);
  let launches = 0, representativePath;
  const jobs = backgroundJobs("bounded", async (_action, path) => { launches++; representativePath ??= path; await receipt(path, true); }, directory);
  await jobs.enqueue("legacy", "create-set", { set: payload });
  const [scope] = await readdir(directory);
  const scopedDirectory = join(directory, scope), recent = join(scopedDirectory, "recent-v1");
  const representativeRequest = JSON.parse(await readFile(representativePath, "utf8"));
  const representativeReceipt = JSON.parse(await readFile(representativePath.replace(".lumen-request.json", ".lumen-receipt.json"), "utf8"));
  const [recentName] = await readdir(recent);
  const representativeRecent = JSON.parse(await readFile(join(recent, recentName), "utf8"));
  const requestId = (jobId) => "bg-" + createHash("sha256").update(JSON.stringify(["bounded", jobId])).digest("hex").slice(0, 60);
  assert.equal(requestId("legacy"), representativeRequest.id);
  await rm(recent, { recursive: true });
  assert.deepEqual((await jobs.list()).jobs, []);
  assert.equal((await jobs.status("legacy")).status, "completed");
  await jobs.enqueue("legacy", "create-set", { set: payload });
  assert.equal(launches, 1); assert.equal((await jobs.list()).jobs[0].jobId, "legacy");
  assert.equal((await jobs.list({ limit: 1 })).nextCursor, undefined);
  // Seed the already-persisted interior from real API-produced shapes. Only the
  // retention boundary needs atomic publish/fsync/dispatch lifecycles here.
  await rm(recent, { recursive: true });
  await mkdir(recent);
  const recordedAt = Date.now() - 10000;
  await writeFile(join(recent, `${recordedAt - 1}-${representativeRequest.id}.json`), JSON.stringify({ ...representativeRecent, recordedAt: recordedAt - 1 }));
  const seededIds = Array.from({ length: RECENT_BACKGROUND_JOBS - 1 }, (_, index) => `bounded-${index}`);
  await Promise.all(seededIds.map(async (jobId, index) => {
    const id = requestId(jobId), prefix = join(scopedDirectory, id);
    await Promise.all([
      writeFile(prefix + ".lumen-request.json", JSON.stringify({ ...representativeRequest, id })),
      writeFile(prefix + ".lumen-receipt.json", JSON.stringify({ ...representativeReceipt, id })),
      writeFile(join(recent, `${recordedAt + index}-${id}.json`), JSON.stringify({ ...representativeRecent, jobId, recordedAt: recordedAt + index })),
    ]);
  }));
  assert.equal((await readdir(recent)).length, RECENT_BACKGROUND_JOBS);
  await jobs.enqueue("overflow", "create-set", { set: payload });
  assert.equal(launches, 2);
  const boundary = await jobs.list({ limit: 50 });
  assert.ok(boundary.jobs.some((job) => job.jobId === "overflow"));
  assert.ok(!boundary.jobs.some((job) => job.jobId === "legacy"));
  let page = await jobs.list({ limit: 1 }), ids = page.jobs.map(j => j.jobId);
  const firstCursor = page.nextCursor;
  await jobs.enqueue("later", "create-set", { set: payload });
  while (page.nextCursor) { page = await jobs.list({ limit: 50, cursor: page.nextCursor }); ids.push(...page.jobs.map(j => j.jobId)); }
  assert.equal(ids.length, RECENT_BACKGROUND_JOBS); assert.equal(new Set(ids).size, ids.length); assert.ok(!ids.includes("later"));
  assert.deepEqual(new Set(ids), new Set(["overflow", ...seededIds]));
  assert.equal((await jobs.status("legacy")).status, "completed");
  assert.equal((await readdir(join(directory, scope, "recent-v1"))).length, RECENT_BACKGROUND_JOBS);
  assert.ok(firstCursor);
  await jobs.enqueue("legacy", "create-set", { set: payload });
  assert.ok((await jobs.list({ limit: 50 })).jobs.some((job) => job.jobId === "legacy"));
  assert.equal(launches, 3);
});

test("normal stdio MCP reconnect discovers jobs, paginates safely and retrieves original receipts without a desktop launch", async (t) => {
  const directory = await workspace(t), jobDirectory = join(directory, "jobs"), folder = join(directory, "lessons");
  await mkdir(folder); const root = await realpath(folder);
  const jobs = backgroundJobs(JSON.stringify([root, null]), async (_action, path) => receipt(path, true), jobDirectory);
  await jobs.enqueue("stdio-one", "create-set", { set: { title: payload.title, description: "", cards: payload.cards } });
  await jobs.enqueue("stdio-two", "update-set", { setId: "synthetic", title: "PRIVATE title" });
  async function connect(course) {
    const child = spawn(process.execPath, ["scripts/lumen-mcp.mjs", "--root", folder, ...(course ? ["--course-id", course] : [])], {
      env: { ...process.env, LUMEN_MCP_JOB_DIR: jobDirectory, LUMEN_LAUNCH_BINARY: join(directory, "must-not-launch.exe") }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
    });
    const output = createInterface({ input: child.stdout }), pending = new Map(); let id = 0, stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4000); });
    output.on("line", line => { const message = JSON.parse(line); pending.get(message.id)?.(message); });
    async function send(method, params) {
      const requestId = ++id;
      return new Promise((done, reject) => {
        const timer = setTimeout(() => { pending.delete(requestId); reject(Error(`MCP timeout ${method}: ${stderr}`)); }, 10000);
        pending.set(requestId, message => { clearTimeout(timer); pending.delete(requestId); message.error ? reject(Error(JSON.stringify(message.error))) : done(message.result); });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }) + "\n");
      });
    }
    const client = { send,
      async call(name, fields = {}) {
        const result = await send("tools/call", { name, arguments: fields });
        assert.equal(!!result.isError, false, JSON.stringify(result));
        return JSON.parse(result.content.filter(part => part.type === "text").map(part => part.text).join("\n"));
      },
      async close() { output.close(); const exited = once(child, "exit"); child.stdin.end(); if (child.exitCode === null) child.kill(); await exited; },
    };
    try {
      await send("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "synthetic-job-discovery", version: "1" } });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      assert.ok((await send("tools/list", {})).tools.some(tool => tool.name === "list_background_jobs"));
      assert.ok((await send("tools/list", {})).tools.some(tool => tool.name === "retry_background_job"));
      return client;
    } catch (error) { await client.close(); throw error; }
  }
  let client = await connect();
  let page;
  try { page = await client.call("list_background_jobs", { limit: 1 }); assert.equal(page.jobs.length, 1); assert.ok(page.nextCursor); }
  finally { await client.close(); }
  client = await connect();
  try {
    const rest = await client.call("list_background_jobs", { cursor: page.nextCursor });
    assert.deepEqual(new Set([...page.jobs, ...rest.jobs].map(job => job.jobId)), new Set(["stdio-one", "stdio-two"]));
    assert.ok(!JSON.stringify(rest).includes("PRIVATE"));
    assert.equal((await client.call("get_background_job", { jobId: "stdio-one" })).receipt.setId, "synthetic");
    assert.equal((await client.call("queue_set_change", { requestId: "stdio-one", operation: "create", title: payload.title, cards: payload.cards })).status, "completed");
    assert.equal((await client.call("retry_background_job", { jobId: "stdio-one" })).status, "completed");
  } finally { await client.close(); }
  client = await connect("other-course");
  try { assert.deepEqual((await client.call("list_background_jobs")).jobs, []); }
  finally { await client.close(); }
}, 30000);
