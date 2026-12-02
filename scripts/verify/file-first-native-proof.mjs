// Run with the isolated Lumen Proof.app, never the normal learner package.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { snapshotScript } from "./workspace-snapshot.mjs";

assert.equal(process.platform, "darwin");
const bundle = resolve("src-tauri/target/release/bundle/macos/Lumen Proof.app");
assert.match(await readFile(join(bundle, "Contents/Info.plist"), "utf8"), /<string>local\.lumen\.learning\.proof<\/string>/);
const binary = join(bundle, "Contents/MacOS/lumen-desktop");
const executable = await readFile(binary);
assert.ok(executable.includes("Proof directory must be inside"));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/file-first-native-"));
const lessons = join(output, "lessons");
const backups = join(output, "backups");
await mkdir(lessons);
await mkdir(backups);
const sheet = JSON.parse(await readFile("studio/examples/counting-demo.sheet.json", "utf8"));
const name = "count.sheet.json";
const path = join(lessons, name);
await writeFile(path, JSON.stringify(sheet));
Object.assign(process.env, {
  LUMEN_PROOF_DIR: output,
  LUMEN_PROOF_STORE: randomUUID().replaceAll("-", ""),
  LUMEN_PROOF_SINGLE_INSTANCE: "1",
  LUMEN_PROOF_BACKUP_DIR: backups,
  LUMEN_MCP_JOB_DIR: join(output, "jobs"),
  LUMEN_LAUNCH_BINARY: binary,
});
const { run } = await import("./tauri-driver.mjs");
const clients = [];
let app;
const evidence = { binarySha256: createHash("sha256").update(executable).digest("hex"), checks: [] };
const pass = (value) => { evidence.checks.push(value); console.log("PASS", value); };

async function until(label, check) {
  const deadline = Date.now() + 20000;
  let value;
  while (Date.now() < deadline) {
    value = await check();
    if (value) return value;
    await delay(150);
  }
  assert.fail("Timed out waiting for " + label);
}

async function launch() {
  await rm(join(output, "endpoint"), { force: true });
  await rm(join(output, "command.json"), { force: true });
  const id = randomUUID();
  const request = join(output, id + ".lumen-request.json");
  await writeFile(request, JSON.stringify({ version: 1, id, kind: "list-sets" }));
  app = spawn(binary, ["request-background", request], { stdio: "ignore" });
  await once(app, "spawn");
  await until("cold workspace", async () => {
    assert.equal(app.exitCode, null);
    return readFile(join(output, id + ".lumen-receipt.json"), "utf8").then((text) => JSON.parse(text).ok).catch(() => false);
  });
  assert.deepEqual(await run(`return await Promise.all([
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible", {label:"main"}),
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_focused", {label:"main"})
  ]);`), [false, false]);
}

async function stop() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, "exit");
  await run('setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200); return true;');
  const result = await Promise.race([exited, delay(6000, null, { ref: false })]);
  if (!result) {
    app.kill();
    await exited;
    assert.fail("The proof app required a forced exit");
  }
  assert.equal(result[0], 0);
}

async function connect(courseId) {
  const child = spawn(process.execPath, ["scripts/lumen-mcp.mjs", "--root", lessons, "--course-id", courseId], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  clients.push(child);
  let next = 0;
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
  const write = (payload) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
  const send = async (method, params) => {
    const id = ++next;
    const response = await new Promise((ok, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Error("MCP timed out during " + method));
      }, 50000);
      waiting.set(id, (message) => { clearTimeout(timer); waiting.delete(id); ok(message); });
      write({ id, method, params });
    });
    if (response.error) throw Error(response.error.message);
    return response.result;
  };
  const hello = await send("initialize", {
    protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "file-first-native-proof", version: "1" },
  });
  assert.equal(hello.serverInfo.version, "0.4.0");
  write({ method: "notifications/initialized" });
  const tools = (await send("tools/list", {})).tools.map((tool) => tool.name);
  assert.ok(tools.includes("queue_study_file") && tools.includes("get_study_file_receipt"));
  return async (tool, args, expectedError) => {
    const result = await send("tools/call", { name: tool, arguments: args });
    const text = result.content[0].text;
    if (expectedError) {
      assert.equal(result.isError, true);
      assert.match(text, expectedError);
      return;
    }
    assert.equal(!!result.isError, false, text);
    const { id: transportId, ...receipt } = JSON.parse(text);
    assert.equal(typeof transportId, "string");
    return receipt;
  };
}

async function click(label) {
  await until(label, () => run(`const node = [...document.querySelectorAll("button")].find(
    (element) => element.textContent.trim() === ${JSON.stringify(label)} && !element.disabled);
    if (!node) return false; node.click(); return true;`, 2500).catch(() => false));
}
const read = () => run(snapshotScript).then((data) => data.workspace);
const input = { path: name, requestId: "native-study-sheet" };
const key = { requestId: input.requestId };

try {
  await launch();
  const baseline = await read();
  const [course, otherCourse] = baseline.courses;
  assert.ok(course && otherCourse);
  const call = await connect(course.id);
  const other = await connect(otherCourse.id);
  await call("queue_study_file", { ...input, path: "../outside.sheet.json" }, /visible path|outside/);
  const pending = await call("queue_study_file", input);
  assert.equal(pending.status, "pending");
  assert.deepEqual(await call("queue_study_file", input), pending);
  assert.equal((await other("get_study_file_receipt", key)).status, "unknown");
  assert.equal((await read()).studyFiles, undefined);
  pass("native MCP stages one scoped draft and the read receipt leaves accepted files untouched");

  await run('location.hash = "#page=sources"; return true;');
  await click("Review " + sheet.title);
  await click("Save study file");
  const saved = await until("accepted receipt", async () => {
    const receipt = await call("get_study_file_receipt", key);
    return receipt.status === "accepted" && receipt;
  });
  assert.equal((await other("get_study_file_receipt", key)).status, "unknown");
  assert.match(saved.openHash, /fileRevision=/);
  assert.deepEqual((await read()).assessmentRuns, baseline.assessmentRuns);
  await writeFile(path, JSON.stringify({ ...sheet, title: sheet.title + " revised" }));
  await call("queue_study_file", input, /new request ID/);
  const revise = { ...input, requestId: "native-study-sheet-revised" };
  assert.equal((await call("queue_study_file", revise)).status, "pending");
  await run('location.hash = "#page=sources"; return true;');
  await click("Review " + sheet.title + " revised");
  await click("Save study file");
  const revised = await until("accepted revision receipt", async () => {
    const receipt = await call("get_study_file_receipt", { requestId: revise.requestId });
    return receipt.status === "accepted" && receipt;
  });
  assert.equal(revised.fileId, saved.fileId);
  assert.notEqual(revised.revisionId, saved.revisionId);
  pass("the learner accepts the real app preview and a new request can add a revision without rewriting the old receipt");

  await writeFile(path, JSON.stringify(sheet));
  const decline = { ...input, requestId: "native-study-sheet-declined" };
  assert.equal((await call("queue_study_file", decline)).status, "pending");
  await run('location.hash = "#page=sources"; return true;');
  await click("Review " + sheet.title);
  await click("Decline proposal");
  await until("declined receipt", async () => (await call("get_study_file_receipt", { requestId: decline.requestId })).status === "declined");
  assert.equal((await read()).studyFiles[0].revisions.length, 2);
  pass("declining a proposal leaves the accepted revisions intact");

  const before = await read();
  await stop();
  await launch();
  assert.deepEqual(await call("get_study_file_receipt", key), saved);
  assert.deepEqual((await read()).studyFiles, before.studyFiles);
  await run(`location.hash = ${JSON.stringify(saved.openHash)}; return true;`);
  await until("original pinned revision", () => run(`return [...document.querySelectorAll("select")].some(
    (element) => element.value === ${JSON.stringify(saved.revisionId)}
  );`, 2000).catch(() => false));
  pass("hidden restart preserves the exact snapshot and the receipt opens its older revision");

  await run(`const desktop = window.lumenDesktop;
    await desktop.chooseBackupFolder();
    desktop.saveDownload = (name, blob) => desktop.saveToBackupFolder(name, blob).then(Boolean);
    location.hash = "#page=settings";
    return true;`);
  await click("Download complete backup");
  const archive = await until("native backup file", async () => (await readdir(backups)).find((entry) => entry.endsWith(".lumen.zip")));
  const bytes = await readFile(join(backups, archive));
  await stop();
  await rename(lessons, join(output, "disconnected-lessons"));
  process.env.LUMEN_PROOF_STORE = randomUUID().replaceAll("-", "");
  await launch();
  await run('location.hash = "#page=settings"; return true;');
  await click("Clear local data");
  await run(`const input = document.querySelector('[role="dialog"] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "CLEAR");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return true;`);
  await click("Delete workspace");
  await until("empty restore profile", async () => (await read()).courses.length === 0);
  await run('location.hash = "#page=settings"; return true;');
  await until("backup input", () => run(`const input = document.querySelector('input[type="file"][accept=".zip,.json"]');
    if (!input) return false;
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(${JSON.stringify(bytes.toString("base64"))}), (char) => char.charCodeAt(0));
    data.items.add(new File([bytes], "study-files.lumen.zip", {type:"application/zip"}));
    input.files = data.files;
    input.dispatchEvent(new Event("change", {bubbles:true}));
    return true;`, 2500).catch(() => false));
  await click("Restore validated backup");
  const restored = await until("restored study file", async () => {
    const state = await read();
    return state.studyFiles?.length && state;
  });
  assert.deepEqual(restored.studyFiles, before.studyFiles);
  assert.deepEqual(restored.studyFileProposals, before.studyFileProposals);
  await run(`location.hash = ${JSON.stringify(saved.openHash)}; return true;`);
  await until("restored pinned revision", () => run(`return [...document.querySelectorAll("select")].some(
    (element) => element.value === ${JSON.stringify(saved.revisionId)}
  );`, 2000).catch(() => false));
  pass("native backup and a clean-profile restore retain the exact receipt and revision with the authoring folder gone");
  evidence.result = "passed";
} catch (error) {
  evidence.result = "failed";
  evidence.error = String(error);
  throw error;
} finally {
  await writeFile(join(output, "report.json"), JSON.stringify(evidence, null, 2));
  for (const client of clients) client.stdin.end();
  await stop();
  console.log("Evidence retained in " + output);
}
