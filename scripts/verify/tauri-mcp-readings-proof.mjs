// MCP stdio → native request → review → IndexedDB → assignment reader.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { pdf } from "./pdf-fixture.mjs";

const binary = resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop");
const dir = await mkdtemp(resolve("work/mcp-readings-native-"));
const folder = join(dir, "readings");
await mkdir(folder);
await writeFile(join(folder, "Proof reading.pdf"), pdf(["Intro", "First body", "Second start", "Second body"]));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_STORE = crypto.randomUUID().replaceAll("-", "");
process.env.LUMEN_PROOF_SINGLE_INSTANCE = "1";
const { run } = await import("./tauri-driver.mjs");

const checks = [];
function pass(label) {
  checks.push(label);
  console.log("PASS", label);
}
async function until(label, read, check = Boolean) {
  const deadline = Date.now() + 20000;
  let result;
  do {
    try { result = await read(); } catch (error) { result = error.message; }
    if (check(result)) return result;
    await delay(150);
  } while (Date.now() < deadline);
  assert.fail(`${label}: ${JSON.stringify(result)}`);
}
const btn = (name) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(name)})`;
const click = async (name) => {
  await until(name, () => run(`return !!${btn(name)} && !${btn(name)}.disabled;`, 1800), (x) => x === true);
  await run(`${btn(name)}.click();`);
};
const records = `async (prefix) => {
  const db = await new Promise((ok) => { const rq = indexedDB.open("lumen-learning-v2"); rq.onsuccess = () => ok(rq.result); });
  try {
    return await new Promise((ok) => {
      const rq = db.transaction("objects").objectStore("objects").getAll(IDBKeyRange.bound(prefix + ":", prefix + ":\\uffff"));
      rq.onsuccess = () => ok(rq.result);
    });
  } finally { db.close(); }
}`;
let requestCounter = 0;
function connect(courseId) {
  const processHandle = spawn(process.execPath, ["scripts/lumen-mcp.mjs", "--root", folder, "--course-id", courseId], {
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, LUMEN_LAUNCH_BINARY: binary },
  });
  const output = createInterface({ input: processHandle.stdout });
  const waiting = new Map();
  output.on("line", (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
  });
  function send(method, params) {
    const id = ++requestCounter;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`Timeout during ${method}`)); }, 55000);
      waiting.set(id, (msg) => {
        clearTimeout(timer);
        waiting.delete(id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      processHandle.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  return {
    async initialize() {
      const result = await send("initialize", {
        protocolVersion: "2025-11-25", capabilities: {},
        clientInfo: { name: "lumen-reading-proof", version: "1" },
      });
      assert.equal(result.serverInfo.name, "lumen-reader");
      processHandle.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      return (await send("tools/list", {})).tools.map((tool) => tool.name);
    },
    async call(name, fields = {}, error = false) {
      const result = await send("tools/call", { name, arguments: fields });
      assert.equal(!!result.isError, error, result.content[0].text);
      return error ? result.content[0].text : JSON.parse(result.content[0].text);
    },
    close() { output.close(); processHandle.stdin.end(); processHandle.kill(); },
  };
}
const assignments = [
  { date: "2026-01-05", topic: "First assignment", title: "Proof reading part one", pdfPages: "1–2", scope: "Printed pp. 5–6" },
  { date: "2026-01-06", topic: "Second assignment", title: "Proof reading part two", pdfPages: "3–4", scope: "Printed pp. 7–8" },
];
const input = { requestId: "two-assignment-proof", path: "Proof reading.pdf", assignments };
let app, mcp, other;
function launch() {
  app = spawn(binary, [], { stdio: ["ignore", "ignore", "inherit"] });
}
async function close() {
  if (app?.exitCode !== null || app?.signalCode !== null) return;
  const exited = once(app, "exit");
  app.kill();
  await exited;
}
async function opened(reading, page) {
  await until("assignment locator and PDF viewer", () => run(`const hash = new URLSearchParams(location.hash.slice(1));
    const select = document.querySelector('[aria-label="Reading assignment"]');
    return [hash.get("source"), hash.get("rev"), hash.get("assignment"), hash.get("p"), select?.value, !!document.querySelector('.pdfViewer .page[data-page-number="${page}"] canvas')];`, 1800),
  (value) => JSON.stringify(value) === JSON.stringify([reading.sourceId, reading.revisionId, reading.assignmentId, String(page), reading.assignmentId, true]));
}
try {
  launch();
  await until("workspace loaded", () => run('return !!document.querySelector(".app-shell") && document.body.innerText.includes("Saved on this device");', 1800), (value) => value === true);
  const courses = await until("synthetic courses", () => run(`return (${records})("course");`, 1800), (value) => Array.isArray(value) && value.length >= 2);
  mcp = connect(courses[0].id);
  other = connect(courses[1].id);
  const tools = await mcp.initialize();
  assert.ok(["list_readings", "open_reading", "queue_reading_pdf", "get_reading_receipt"].every((tool) => tools.includes(tool)));
  await other.initialize();
  pass("MCP exposes the scoped reading tools");

  assert.match(await mcp.call("queue_reading_pdf", { ...input, path: "../outside.pdf" }, true), /visible path|outside/i);
  assert.match(await mcp.call("queue_reading_pdf", { ...input, requestId: "bad-range", assignments: [{ ...assignments[0], pdfPages: "8" }] }, true), /PDF page range/);
  pass("paths outside the root and page ranges outside the PDF are refused");

  const queued = await mcp.call("queue_reading_pdf", input);
  assert.equal(queued.status, "pending");
  assert.equal((await mcp.call("queue_reading_pdf", input)).status, "pending");
  assert.match(await mcp.call("queue_reading_pdf", { ...input, assignments: [assignments[0]] }, true), /different content/);
  assert.equal((await mcp.call("list_readings", { date: assignments[0].date })).readings.length, 0);
  assert.equal((await other.call("get_reading_receipt", { requestId: input.requestId })).status, "unknown");
  assert.equal((await run(`return (${records})("reading-import");`)).length, 1);
  pass("pending receipt is durable, idempotent, course-scoped, and absent from the live schedule");

  await close();
  launch();
  await until("workspace reloaded", () => run('return !!document.querySelector(".app-shell") && document.body.innerText.includes("Saved on this device");', 1800), (value) => value === true);
  await until("pending receipt after cold relaunch", () => mcp.call("get_reading_receipt", { requestId: input.requestId }), (result) => result?.status === "pending");
  await run('location.hash = "#page=sources";');
  await click("Review Proof reading.pdf");
  assert.equal(await run(`return document.querySelector('[aria-label="Review reading import"]').innerText.includes("PDF pp. 3–4");`), true);
  await click("Save PDF and assignments");
  await until("review closes and app remains mounted", () => run('return !!document.querySelector(".app-shell") && !document.querySelector("[role=dialog]");', 1800), (value) => value === true);
  const saved = await until("saved receipt", () => mcp.call("get_reading_receipt", { requestId: input.requestId }), (result) => result?.status === "saved");
  const [first] = (await mcp.call("list_readings", { date: assignments[0].date })).readings;
  const [second] = (await mcp.call("list_readings", { date: assignments[1].date })).readings;
  assert.equal(first.sourceId, saved.sourceId);
  assert.equal(second.sourceId, saved.sourceId);
  assert.equal(first.revisionId, second.revisionId);
  assert.notEqual(first.assignmentId, second.assignmentId);
  assert.deepEqual([first.page, second.page], [1, 3]);
  const originals = await run(`return (${records})("source");`);
  assert.equal(originals.filter((source) => source.location === "Proof reading.pdf").length, 1);
  assert.equal((await mcp.call("queue_reading_pdf", input)).status, "saved");
  pass("review survives a restart and saves two dated assignments against one original and revision");

  assert.match(await mcp.call("open_reading", { assignmentId: first.assignmentId, page: 3 }, true), /within this assignment/);
  await mcp.call("open_reading", { assignmentId: first.assignmentId, page: 2 });
  await opened(first, 2);
  await mcp.call("open_reading", { assignmentId: second.assignmentId });
  await opened(second, 3);
  pass("MCP opens exact pages in the selected assignment and refuses cross-range jumps");

  await click("Today");
  await click(assignments[0].title);
  await opened(first, 2);
  await click("Today");
  await click(assignments[1].title);
  await opened(second, 3);
  pass("Today resumes each assignment independently");

  const declinedId = "declined-proof";
  assert.equal((await mcp.call("queue_reading_pdf", { ...input, requestId: declinedId })).status, "pending");
  await click("Review Proof reading.pdf");
  await click("Decline import");
  await until("declined receipt", () => mcp.call("get_reading_receipt", { requestId: declinedId }), (result) => result?.status === "declined");
  assert.equal((await mcp.call("list_readings", { date: assignments[1].date })).readings.length, 1);
  pass("declining a second request leaves the saved assignment intact");

  await writeFile(join(dir, "verification.json"), JSON.stringify({ checks }, null, 2) + "\n");
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  mcp?.close();
  other?.close();
  await close();
}
