// Native proof of agent set creation: MCP stdio server -> scripts/lumen request ->
// forwarding process -> running WKWebView proof instance -> IndexedDB -> receipt.
// Build with: npm run build && npx tauri build --features proof --config src-tauri/tauri.proof.conf.json
// Usage: node scripts/verify/set-import-native-proof.mjs [/absolute/path/to/cards.tsv]
// The TSV (term<TAB>definition, no header) is read only. Data stays in an isolated
// proof profile under work/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const tsv = process.argv[2];
const binary = resolve(
  "src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop",
);
const dir = await mkdtemp(resolve("work/set-import-native-"));
process.env.LUMEN_PROOF_DIR = dir;
process.env.LUMEN_PROOF_SINGLE_INSTANCE = "1";
// Its own WebKit store, so another proof's active test cannot lock navigation.
process.env.LUMEN_PROOF_STORE = crypto.randomUUID().replaceAll("-", "");
const { run } = await import("./tauri-driver.mjs");
const folder = join(dir, "lessons");
await mkdir(folder);
await writeFile(
  join(folder, "L18 fixture.md"),
  "# L18 fixture\n\n## Terms\n\n暑假 | summer vacation | shǔjià\n否则 | otherwise | fǒuzé\n",
);
await writeFile(join(dir, "Outside.md"), "# Outside\n\n## Terms\n\na | b\n");

const checks = [];
const pass = (label) => {
  checks.push(label);
  console.log("PASS", label);
};
let app;
const start = (...args) =>
  spawn(binary, args, { stdio: ["ignore", "ignore", "inherit"] });
async function waitFor(label, expression) {
  const deadline = Date.now() + 20000;
  let result;
  do {
    assert.equal(app.exitCode, null, "Lumen exited before " + label);
    result = await run(`return (${expression});`, 2000).catch(String);
    if (result === true) return pass(label);
    await delay(200);
  } while (Date.now() < deadline);
  const seen = await run('return location.hash + " | " + document.body.innerText.slice(0, 400);').catch(String);
  assert.fail(`${label} returned ${result}; page: ${seen}`);
}
async function waitForFile(path, ms = 20000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch {
      await delay(150);
    }
  }
  assert.fail("No receipt at " + path);
}
async function handoff(...args) {
  const [code] = await once(start(...args), "exit");
  assert.equal(code, 0);
  assert.equal(app.exitCode, null, "Original native instance must stay running");
}

// Minimal MCP stdio client.
function mcpClient() {
  const child = spawn(
    process.execPath,
    ["scripts/lumen-mcp.mjs", "--root", folder],
    {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...process.env, LUMEN_LAUNCH_BINARY: binary },
    },
  );
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  let next = 1;
  const send = (method, params) => {
    const id = next++;
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return new Promise((done) => waiting.set(id, done));
  };
  const call = async (name, args) => {
    const reply = await send("tools/call", { name, arguments: args });
    assert.ok(reply.result, JSON.stringify(reply));
    return reply.result;
  };
  return { child, send, call };
}

try {
  // Cold launch with a request: the queue must hold it until the renderer is ready.
  const cold = join(dir, "cold.lumen-request.json");
  await writeFile(
    cold,
    JSON.stringify({
      version: 1,
      id: "cold-" + Date.now(),
      kind: "create-set",
      set: { title: "Cold launch set", cards: [{ term: "冷", definition: "cold" }] },
    }),
  );
  app = start("request", cold);
  const coldReceipt = await waitForFile(join(dir, "cold.lumen-receipt.json"), 30000);
  assert.equal(coldReceipt.ok, true, JSON.stringify(coldReceipt));
  assert.equal(coldReceipt.cardCount, 1);
  pass("cold-launch request is queued until the workspace loads, then confirmed");

  await handoff("link", folder);
  pass("lesson fixture folder linked in the running instance");

  const mcp = mcpClient();
  const hello = await mcp.send("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "set-import-proof", version: "1.0.0" },
  });
  assert.equal(hello.result.serverInfo.name, "lumen-reader");
  mcp.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const tools = (await mcp.send("tools/list", {})).result.tools.map((t) => t.name).sort();
  assert.deepEqual(tools, [
    "create_study_set",
    "list_lessons",
    "list_sets",
    "open_lesson",
    "read_lesson",
    "set_from_lesson",
  ]);
  pass("MCP lists the three new tools beside the reader tools");

  const before = JSON.parse((await mcp.call("list_sets", {})).content[0].text).sets;
  pass(`list_sets answers through the desktop app (${before.length} sets)`);

  let expected = 3;
  let cards = [
    { term: "做生意", definition: "zuò shēng yi · do business" },
    { term: "市民", definition: "shì mín · city resident" },
    { term: "部分", definition: "bù fen · part" },
  ];
  let title = "Synthetic proof set";
  if (tsv) {
    const rows = (await readFile(tsv, "utf8")).split(/\r?\n/).filter((l) => l.trim());
    cards = rows.map((line) => {
      const [term, definition, ...extra] = line.split("\t");
      assert.equal(extra.length, 0, "Unexpected column in " + line);
      return { term, definition };
    });
    expected = rows.length;
    title = "CHIN 3101 Unit Quiz 3 vocabulary (L13–L18)";
  }
  const created = await mcp.call("create_study_set", {
    title,
    description: "Imported through the Lumen MCP set route",
    cards,
  });
  assert.equal(created.isError, false, created.content[0].text);
  const receipt = JSON.parse(created.content[0].text);
  assert.equal(receipt.cardCount, expected);
  pass(`create_study_set receipt reports ${expected} cards read back from storage`);

  // Independent of the receipt: read the stored set from the WKWebView's own IndexedDB.
  const stored = await run(`
    const db = await new Promise((ok, no) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction("objects", "readonly");
    const all = await new Promise((ok) => { const r = tx.objectStore("objects").getAll(); r.onsuccess = () => ok(r.result); });
    db.close();
    const set = all.find((x) => x && x.id === ${JSON.stringify(receipt.setId)});
    return set && { title: set.title, cards: set.cards.length, terms: set.cards.map((c) => c.term) };
  `);
  assert.equal(stored?.title, title);
  assert.equal(stored.cards, expected);
  assert.deepEqual(stored.terms, cards.map((c) => c.term));
  pass(`WKWebView IndexedDB holds the set with all ${expected} terms in order`);

  await run(`location.hash = ${JSON.stringify("#page=set&set=" + receipt.setId)}; return true;`);
  await waitFor(
    `the set page in the WKWebView shows ${expected} cards`,
    `document.body.innerText.includes(${JSON.stringify(title)}) && document.body.innerText.toLowerCase().includes("${expected} cards")`,
  );

  // An undoable edit made before an agent set lands must not be able to erase it.
  const undoTitle = "Undo probe " + Date.now();
  await run(`location.hash = ${JSON.stringify("#page=editor&set=" + receipt.setId)}; return true;`);
  await waitFor("the set editor opens", `!!document.querySelector('input.title-input')`);
  await run(`const input = document.querySelector('input.title-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(undoTitle)});
    input.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await waitFor("the edit offers Undo", `[...document.querySelectorAll("button")].some(b => b.getAttribute("aria-label") === "Undo last change")`);
  const late = await mcp.call("create_study_set", { title: "Arrives after an edit", cards: [{ term: "后", definition: "after" }] });
  assert.equal(late.isError, false, late.content[0].text);
  const lateId = JSON.parse(late.content[0].text).setId;
  await waitFor("an agent set clears the older Undo", `![...document.querySelectorAll("button")].some(b => b.getAttribute("aria-label") === "Undo last change")`);
  await delay(1000);
  assert.equal(JSON.parse((await mcp.call("list_sets", {})).content[0].text).sets.some((s) => s.id === lateId), true);
  pass("the agent set is still there after the Undo window closes");

  const after = JSON.parse((await mcp.call("list_sets", {})).content[0].text).sets;
  assert.equal(after.length, before.length + 2);
  assert.equal(after.find((s) => s.id === receipt.setId)?.cardCount, expected);
  pass("list_sets shows exactly the two new sets, with the right count");

  const refused = await mcp.call("create_study_set", {
    title: "Malformed",
    cards: [{ term: "ok", definition: "fine" }, { term: "   ", definition: "blank term" }],
  });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /Row 2 needs a term and definition/);
  const unchanged = JSON.parse((await mcp.call("list_sets", {})).content[0].text).sets;
  assert.equal(unchanged.length, after.length);
  pass("malformed set refused visibly with the row number, nothing saved");

  const lesson = await mcp.call("set_from_lesson", { path: "L18 fixture.md" });
  assert.equal(lesson.isError, false, lesson.content[0].text);
  const lessonReceipt = JSON.parse(lesson.content[0].text);
  assert.equal(lessonReceipt.title, "L18 fixture");
  assert.equal(lessonReceipt.cardCount, 2);
  pass("set_from_lesson builds a 2-card set from the lesson's ## Terms rows");

  const outside = await mcp.call("set_from_lesson", { path: "../Outside.md" });
  assert.equal(outside.isError, true);
  pass("set_from_lesson refuses a path outside the configured folder");

  const bad = join(dir, "bad.lumen-request.json");
  await writeFile(bad, JSON.stringify({ version: 2, id: "bad", kind: "create-set" }));
  await handoff("request", bad);
  const badReceipt = await waitForFile(join(dir, "bad.lumen-receipt.json"));
  assert.equal(badReceipt.ok, false);
  pass("shell writes a refusal receipt for an unsupported request");

  mcp.child.kill();
  await run('setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200); return true;');
  await once(app, "exit");
  await writeFile(
    join(dir, "verification.json"),
    JSON.stringify({ checks, setId: receipt.setId, cards: expected }, null, 2) + "\n",
  );
  console.log("Receipt:", join(dir, "verification.json"));
} finally {
  if (app?.exitCode === null && app.signalCode === null) app.kill();
}
