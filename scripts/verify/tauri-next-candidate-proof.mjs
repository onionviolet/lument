// What is new since the last Mac test (7a816bf), in the real Mac web view: the quoted passage on the original PDF page, last time's
// answer after a missed question, a course reading that keeps its page, and an early retry when a set file leaves out a miss.
// Needs two proof-feature binaries: LUMEN_NEW_APP (the candidate) and LUMEN_OLD_APP (7a816bf). See tauri-next-lesson-proof.mjs.
// Synthetic data only, in its own WebKit store and a hidden window. Never run it with the packaged app.
// LUMEN_DRY=1 runs the same steps in Chrome on dist/ (port 5269), to check this script without building an app. It is not a Mac result.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { pdf } from "./pdf-fixture.mjs";

const dry = !!process.env.LUMEN_DRY, root = resolve("work/candidate-native"), [NEW, OLD] = dry ? ["new", "old"] : [process.env.LUMEN_NEW_APP, process.env.LUMEN_OLD_APP].map((x) => resolve(x));
await rm(root, { recursive: true, force: true }); await mkdir(root, { recursive: true }); process.env.LUMEN_PROOF_DIR = root;
if (!dry) for (const app of [NEW, OLD]) if (!(await readFile(app)).includes("local.lumen.learning.proof")) throw new Error("Not a test-identity app: " + app);
const { run } = await import("./tauri-driver.mjs");
await build({ stdin: { contents: `export * from "./src/assessment"; export { backup, setExport } from "./src/storage"; export { blank } from "./src/model";`, resolveDir: ".", loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: "work/next-candidate-seed.mjs", logLevel: "silent" });
const A = await import(resolve("work/next-candidate-seed.mjs"));

const quote = "SYNTHETIC the pulmonary vein carries oxygen-rich blood to the heart.", WRONG = "pulmonary artery", WHY = "I thought every artery carries oxygen-rich blood";
const rows = (n) => Array.from({ length: 34 }, (_, i) => n === 6 && i === 20 ? quote : `SYNTHETIC page ${n} line ${i} of plain filler text.`), pages = Array.from({ length: 8 }, (_, i) => rows(i + 1));
const source = { id: "syn-book", kind: "PDF", title: "synthetic-heart", location: "synthetic-heart.pdf", author: "", missing: false, current: "r", revisions: [{ id: "r", name: "synthetic-heart.pdf", created: 0, modified: 0, original: "data:application/pdf;base64," + pdf(pages.map((x) => x.join(") Tj 0 -19 Td ("))).toString("base64"), text: pages.map((x, i) => `Page ${i + 1}\n${x.join("\n")}`).join("\n\n"), extraction: { adapter: "pdfjs", version: "fixture", warnings: [], pages: pages.map((x, i) => ({ number: i + 1, text: x.join("\n") })) } }] };
const vein = { ...A.blankFor("fill-blank", { id: source.id, revision: "r", title: source.title, excerpt: quote, page: 6 }), id: "vein", prompt: "SYNTHETIC The vessel that brings oxygen-rich blood to the heart is the ___", explanation: "Veins return to the heart.", options: [{ id: "a", text: "pulmonary vein", rationale: "" }], key: ["a"], meta: { status: "reviewed" } };
const course = { id: "course-mac", title: "SYNTHETIC course", subject: "", description: "", objectives: [], readingSchedule: [{ id: "one", date: "2026-12-29", topic: "SYNTHETIC topic", items: [{ kind: "source", target: source.id, title: "printed pages", scope: "pp. 2-6" }] }, { id: "two", date: "2026-12-30", topic: "SYNTHETIC other", items: [{ kind: "source", target: source.id, title: "whole book", scope: "All" }] }] };
let seed = A.saveCollection({ ...A.blank(), sources: [source], courses: [course] }, { id: "syn-c", title: "SYNTHETIC lesson", updated: 1, items: [vein] }); seed = A.startRun(seed, seed.questionCollections[0], "practice", seed.questionCollections[0].items, 0, 5);
// A set file keeps the totals of a session it leaves out: one miss, a moment ago.
const last = Date.now() - 1000, card = { id: "i1", revision: 1, term: "SYNTHETIC i1", definition: "answer i1", alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner" };
const theirs = { ...A.blank(), sets: [{ id: "sent", title: "SYNTHETIC sent", description: "", cards: [card], favorite: false, archived: false, updated: 1 }], reviews: [{ cardId: "i1", revision: 1, correct: 0, wrong: 1, known: 0, streak: 0, interval: 0, last, due: last + 600000 }] };
const files = [JSON.stringify(A.backup(seed)), JSON.stringify(A.backup(A.setExport(theirs, theirs.sets[0])))];

const store = randomBytes(16).toString("hex"); let app, context, tab, server, passed = 0, failed = 0;
if (dry) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" }, dist = resolve("dist");
  server = createServer((q, r) => { const at = join(dist, decodeURIComponent(new URL(q.url, "http://x").pathname)), f = at.startsWith(dist) && existsSync(at) && statSync(at).isFile() ? at : join(dist, "index.html"); r.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" }); r.end(readFileSync(f)); });
  await new Promise((ok) => server.listen(5269, "127.0.0.1", ok));
}
const close = async () => {
  if (context) { await context.close(); context = undefined; }
  if (!app) return; const gone = new Promise((ok) => app.once("exit", ok)); app.kill("SIGTERM"); await gone; app = undefined; await sleep(1200);
};
const start = async (binary) => {
  if (dry) { const { chromium } = await import("@playwright/test"); context = await chromium.launchPersistentContext(join(root, "profile"), { channel: "chrome", headless: true, serviceWorkers: "block", viewport: { width: 1200, height: 800 } }); tab = await context.newPage(); await tab.goto("http://127.0.0.1:5269/"); await tab.locator("#workspace-sidebar").waitFor({ state: "attached" }); return sleep(1200); }
  for (const f of ["endpoint", "result.json", "command.json"]) await rm(resolve(root, f), { force: true });
  app = spawn(binary, [], { env: { ...process.env, LUMEN_PROOF_DIR: root, LUMEN_PROOF_BACKGROUND: "1", LUMEN_PROOF_STORE: store }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await readFile(resolve(root, "endpoint")); break; } catch { await sleep(100); } }
  for (let i = 0; i < 40; i++) { try { if (await run("return !!document.querySelector('#workspace-sidebar')", 2000)) return sleep(1200); } catch { /* not yet */ } await sleep(300); }
  throw new Error("The page didn't open.");
};
// A hidden Mac window never draws a frame, and PDF pages wait for one, so the page gets frames from messages. Its timers also slow down
// the longer it is hidden, up to many seconds, so waiting goes by the clock and by messages too. What this can't show is the picture itself: that needs a visible window.
const page = `const turn = () => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });
  const pause = async (ms) => { if (!document.hidden) return new Promise((ok) => setTimeout(ok, ms)); for (const end = performance.now() + ms; performance.now() < end;) await turn(); };
  if (document.hidden && !window.framesFromMessages) { window.framesFromMessages = true; let last = 0; const off = new Set(); window.requestAnimationFrame = (f) => { const n = ++last; pause(16).then(() => { if (!off.delete(n)) f(performance.now()); }); return n; }; window.cancelAnimationFrame = (n) => off.add(n); }
  const until = async (f, what) => { for (const end = Date.now() + 20000; Date.now() < end;) { const x = f(); if (x) return x; await pause(100); } throw new Error("Never came: " + what + " | " + document.querySelector("main")?.innerText.slice(0, 300)); };
  const named = (b) => (b.getAttribute("aria-label") ?? b.textContent).trim(), button = (name, at = document) => until(() => [...at.querySelectorAll("button")].find((b) => !b.disabled && (typeof name === "string" ? named(b) === name : name.test(named(b)))), String(name)), go = async (h) => { location.hash = h; await pause(500); }, says = (t) => until(() => document.querySelector("main").innerText.includes(t), t);
  const type = (box, value) => { box.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value").set.call(box, value); box.dispatchEvent(new Event("input", { bubbles: true })); }, saved = async () => { await pause(900); await until(() => /Saved on this device/.test(document.body.innerText), "Saved"); };
  const answer = () => until(() => [...document.querySelectorAll("main input, main textarea")].find((x) => x.labels?.[0]?.textContent.trim() === "Your answer" || x.getAttribute("aria-label") === "Your answer"), "the answer box");
  const openRun = async () => { (await button("Practice", document.querySelector("#workspace-side"))).click(); const tabs = await until(() => document.querySelector(".beside"), "tabs"); (await button("Questions", tabs)).click(); (await button(/^Resume SYNTHETIC lesson/)).click(); await says("vessel that brings"); await pause(400); };
  const bringIn = async (text) => { await go("#page=settings"); const input = (await until(() => [...document.querySelectorAll("label")].find((l) => /Open backup for validation/.test(l.textContent)), "the backup box")).querySelector("input"), d = new DataTransfer(); d.items.add(new File([text], "b.json", { type: "application/json" })); input.files = d.files; input.dispatchEvent(new Event("change", { bubbles: true })); (await button("Restore validated backup")).click(); await until(() => /Backup imported/.test(document.body.innerText), "imported"); await saved(); };
  const picker = () => until(() => document.querySelector('select[aria-label="PDF page"]'), "the page picker"), reading = async (title = "printed pages") => { await go("#page=courses&course=course-mac"); (await until(() => [...document.querySelectorAll("main [role=tab], main button")].find((b) => named(b) === "Readings"), "Readings")).click(); (await button(title)).click(); await picker(); await pause(1500); return (await picker()).value; };
  const write = async (value) => { await go("#page=set&set=sent"); (await button(/WriteType your answer$/)).click(); (await button("Start write")).click(); await until(() => [...document.querySelectorAll("main button")].some((b) => named(b) === "Check answer"), "the question"); type(await until(() => document.querySelector("main form input, main textarea, main input[type=text]"), "the box"), value); await pause(100); (await button("Check answer")).click(); await pause(600); };
  const dump = async () => { const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), steady = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x)), d = await wait(indexedDB.open("lumen-learning-v2")), out = {};
    for (const name of ["meta", "objects", "history", "reviews", "blobs"]) { const s = d.transaction(name).objectStore(name), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); k.forEach((key, i) => { if (!["generation", "migration", "schema"].includes(key)) out[name + "/" + key] = name === "blobs" ? String(v[i].size) : steady(v[i]); }); } d.close(); return out; };`;
// macOS puts a hidden window to sleep after a few seconds. Any command wakes it, so one that never answers is sent every second.
const awake = async (work) => { let n = 0; const nudge = setInterval(async () => { await writeFile(join(root, "nudge.tmp"), JSON.stringify({ id: "nudge-" + ++n, script: "await new Promise(() => {})" })); await rename(join(root, "nudge.tmp"), join(root, "command.json")); }, 1000); try { return await work; } finally { clearInterval(nudge); await sleep(150); } };
const act = (code, ms = 120000) => dry ? tab.evaluate(`(async () => { ${page}\n${code} })()`) : awake(run(`${page}\n${code}`, ms)), dump = () => act("return await dump()"), changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const quit = async () => { if (dry) return close(); const gone = new Promise((ok) => app.once("exit", () => ok("closed"))); await act(`setTimeout(() => window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "lumen:quit-request", payload: null }), 30); return 1`); assert.equal(await Promise.race([gone, sleep(15000).then(() => "still open")]), "closed", "Quit"); app = undefined; await sleep(1200); };
const mark = async () => JSON.parse(Object.entries(await dump()).find(([k, v]) => k.startsWith("reviews/") && JSON.parse(v).cardId === "i1")[1]);
const check = async (name, story) => { try { await story(); passed++; console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "|", String(e.message).slice(0, 500)); } };
const total = 6;
try {
  await start(OLD); for (const f of files) await act(`await bringIn(${JSON.stringify(f)}); return 1`, 200000);
  await act(`await openRun(); type(await answer(), ${JSON.stringify(WRONG)}); await pause(100); (await button("Check answer")).click(); await says("Not correct"); const box = () => document.querySelector(".quiz-note-box textarea"); if (!box()?.checkVisibility()) [...document.querySelectorAll("summary")].find((x) => /Note on this question/.test(x.textContent)).click(); await pause(200); type(box(), ${JSON.stringify(WHY)}); await saved(); await go("#page=home"); await saved(); return 1`);
  await quit(); await start(OLD); const made = await dump(); await close(); await start(NEW);
  await check("a library made in the older app opens with nothing changed", async () => { const now = await dump(), odd = changed(made, now); for (const k of odd) console.log("  changed", k, String(made[k]).slice(0, 300), "=>", String(now[k]).slice(0, 300)); assert.deepEqual(odd, []); });
  await check("Read source opens the original page with the quote marked and on screen; Return to quiz keeps the answer and the note", async () => {
    const at = await act(`await openRun(); (await button(/^Read source/)).click(); const n = (await picker()).value; const original = await button("Original page"); if (original.getAttribute("aria-pressed") !== "true") original.click(); await until(() => document.querySelector('.pdf-original .page[data-page-number="6"] .textLayer span'), "the page's words"); await until(() => CSS.highlights?.get("cited-passage")?.size, "the mark"); await pause(800); const r = [...CSS.highlights.get("cited-passage")][0], b = r.getBoundingClientRect(); return { n, words: r.toString(), on: b.height > 0 && b.top >= document.querySelector(".source-reading-controls").getBoundingClientRect().bottom - 1 && b.bottom <= innerHeight }`);
    assert.equal(at.n, "6"); assert.equal(at.words.replace(/\s/g, ""), quote.replace(/\s/g, "")); assert.equal(at.on, true, "on screen");
    const back = await act(`(await button("Return to quiz")).click(); await until(() => document.querySelector(".quiz-result"), "the result"); return [document.querySelector(".quiz-result").innerText, document.querySelector(".quiz-note-box textarea").value]`); assert.ok(back[0].includes(WRONG)); assert.equal(back[1], WHY);
  });
  await check("a missed question asked again shows nothing early, then last time's answer and note, with the verdict on screen, readable in light and dark", async () => {
    const early = await act(`if (!document.querySelector(".quiz-result")) await openRun(); (await button(/^Finish/)).click(); await pause(500); (await button(/^Practice missed/)).click(); await says("vessel that brings"); await answer(); await pause(500); return document.documentElement.outerHTML + [...document.querySelectorAll("textarea")].map((x) => x.value).join()`); for (const x of [WRONG, WHY, "ast missed", "pulmonary vein"]) assert.ok(!early.includes(x), "early: " + x);
    const seen = await act(`type(await answer(), "aorta"); await pause(100); (await button("Check answer")).click(); await says("Not correct"); const group = await until(() => document.querySelector('[role=group][aria-label="When you last missed this"]'), "last time"); await pause(900); const h = document.querySelector(".quiz-result h3").getBoundingClientRect();
      const x = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true }), lum = (c) => c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0), paint = (all) => { x.clearRect(0, 0, 1, 1); for (const c of all) { x.fillStyle = c; x.fillRect(0, 0, 1, 1); } return lum([...x.getImageData(0, 0, 1, 1).data].slice(0, 3)); };
      const ratio = () => { const over = []; for (let e = document.querySelector(".last-miss-words"); e; e = e.parentElement) over.unshift(getComputedStyle(e).backgroundColor); const b = paint(["#fff", ...over]), t = paint(["#fff", ...over, getComputedStyle(document.querySelector(".last-miss-words")).color]); return [(Math.max(b, t) + 0.05) / (Math.min(b, t) + 0.05), b < 0.2]; };
      const text = group.innerText, one = ratio(); (await button("Toggle theme")).click(); await pause(900); const two = ratio(); (await button("Toggle theme")).click(); await saved(); return { text, on: h.top >= 0 && h.bottom <= innerHeight, one, two }`);
    console.log("  contrast", seen.one[0].toFixed(1), seen.two[0].toFixed(1)); assert.ok(seen.text.includes(WRONG) && seen.text.includes(WHY), seen.text); assert.equal(seen.on, true, "verdict on screen"); assert.notEqual(seen.one[1], seen.two[1], "one light, one dark"); assert.ok(Math.min(seen.one[0], seen.two[0]) >= 4.5);
  });
  await check("two readings of one book without PDF page numbers each open after Quit on the page they were left on", async () => {
    await act(`const leave = async (title, n) => { await reading(title); const p = await picker(); p.value = n; p.dispatchEvent(new Event("change", { bubbles: true })); await saved(); }; await leave("printed pages", "8"); await leave("whole book", "3"); return 1`); await quit(); await start(NEW); assert.equal(await act("return await reading()"), "8"); assert.equal(await act('return await reading("whole book")'), "3");
  });
  // The older app does this right as well: the rule that changed needs a file with the wrong answer already in it (src/review-replay.test.ts).
  await check("a set file that leaves out a miss: after \"I was correct\", a right answer ten minutes early doesn't earn a day, also after Quit", async () => {
    await act(`await write("not it"); await says("Try this again."); (await button("I was correct")).click(); await says("Manually accepted"); await saved(); await write("answer i1"); await saved(); return 1`, 200000);
    const got = await mark(); console.log("  comes back in", Math.round((got.due - Date.now()) / 60000), "minutes"); assert.ok(got.due - Date.now() < 15 * 60000, "due in " + Math.round((got.due - Date.now()) / 60000) + " minutes"); await quit(); await start(NEW); assert.deepEqual(await mark(), got);
  });
  await check("the older app opens it all again with nothing changed", async () => { const left = await dump(); await quit(); await start(OLD); assert.deepEqual(changed(left, await dump()), []); });
} catch (e) { failed++; console.log("FAIL setting up |", String(e.message).slice(0, 900)); } finally { await close(); server?.close(); console.log(`tauri next candidate proof${dry ? " (DRY RUN IN CHROME, not a Mac result)" : ""}: ${passed} of ${total} passed`); process.exitCode = failed ? 1 : 0; }
