// Times typing and saving on a very large made-up library, in this build and in an older one, turn about.
// Run `npm run build` first. LUMEN_OLD_DIST is a built older version. Port 5262 (LUMEN_SPEED_PORT; never 5173).
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";

const port = Number(process.env.LUMEN_SPEED_PORT || 5262), origin = `http://127.0.0.1:${port}`, builds = { older: resolve(process.env.LUMEN_OLD_DIST), "this one": resolve("dist") };
let root; const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const server = createServer((q, r) => { const at = join(root, decodeURIComponent(new URL(q.url, origin).pathname)), f = at.startsWith(root) && existsSync(at) && statSync(at).isFile() ? at : join(root, "index.html"); if (q.url === "/seed") { r.writeHead(200, { "content-type": "text/html" }); return r.end("x"); } r.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" }); r.end(readFileSync(f)); });
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
const card = (id) => ({ id, revision: 1, term: "SYNTHETIC " + id, definition: "answer " + id, alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner" });
const w = { schema: 1, folders: [], sessions: [], sources: [], courses: [], evidence: [], preferences: { goal: 20, theme: "light", aiEnabled: false, aiEndpoint: "http://127.0.0.1:11434", aiModel: "llama3.2" },
  sets: Array.from({ length: 400 }, (_, s) => ({ id: "s" + s, title: "SYNTHETIC s" + s, description: "", cards: Array.from({ length: 100 }, (_, c) => card(`s${s}c${c}`)), favorite: false, archived: false, updated: 1 })),
  notes: Array.from({ length: 5000 }, (_, i) => ({ id: "n" + i, title: "SYNTHETIC n" + i, body: "word ".repeat(60), created: 1, updated: 1, authorship: "learner", reviewed: true })),
  reviews: Array.from({ length: 40000 }, (_, i) => ({ cardId: `s${Math.floor(i / 100)}c${i % 100}`, revision: 1, correct: 1, wrong: 0, known: 1, streak: 1, due: 1, last: 1, interval: 1 })) };
const middle = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)], slow = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length * 0.95)], fresh = () => ({ open: [], key: [], save: [], note: [], answer: [] }), got = { older: fresh(), "this one": fresh() };
const browser = await chromium.launch({ channel: "chrome", headless: true });
for (let round = 0; round < 3; round++) for (const name of round % 2 ? Object.keys(builds).reverse() : Object.keys(builds)) {
  root = builds[name]; const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } }), seed = await context.newPage(); await seed.goto(origin + "/seed");
  await seed.evaluate(async (w) => { const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); const d = await new Promise((ok) => { r.onsuccess = () => ok(r.result); }), t = d.transaction("workspace", "readwrite"); t.objectStore("workspace").put(w, "data"); t.objectStore("workspace").put(1, "generation"); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); }, w); await seed.close();
  // The older build moves the library to the current storage first, as it has on the learner's own device.
  root = builds.older; const mover = await context.newPage(); mover.setDefaultTimeout(120000); await mover.goto(origin + "/#page=editor&set=s7"); await mover.locator(".title-input").waitFor(); await delay(3000); await mover.close(); root = builds[name];
  const page = await context.newPage(); page.setDefaultTimeout(120000); await page.goto(origin + "/#page=editor&set=s7"); await page.locator(".title-input").waitFor(); await delay(3000);
  const at = Date.now(); await page.reload(); await page.locator(".title-input").waitFor(); got[name].open.push(Date.now() - at); await delay(2000);
  const times = await page.evaluate(async () => {
    const box = document.querySelector("article.edit-card textarea"), set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set, keys = [], saves = [], frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok)));
    for (let i = 0; i < 40; i++) { const a = performance.now(); set.call(box, box.value + "x"); box.dispatchEvent(new Event("input", { bubbles: true })); await frame(); keys.push(performance.now() - a); await new Promise((ok) => setTimeout(ok, 30)); }
    for (let i = 0; i < 6; i++) { await new Promise((ok) => setTimeout(ok, 1500)); const a = performance.now(); set.call(box, box.value + "y"); box.dispatchEvent(new Event("input", { bubbles: true })); await frame(); while (!/Saved on this device/.test(document.querySelector(".save-bar").textContent)) await new Promise((ok) => setTimeout(ok, 5)); saves.push(performance.now() - a); }
    return { keys, saves };
  });
  got[name].key.push(...times.keys); got[name].save.push(...times.saves);
  // Typing in a note, and marking flashcards: each answer rewrites a list of 40,000 reviews.
  await page.evaluate(() => { location.hash = "#page=sources&note=n7"; }); await page.locator("textarea").first().waitFor(); await delay(1000);
  got[name].note.push(...await page.evaluate(async () => { const box = document.querySelector("textarea"), set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set, out = [], frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok))); for (let i = 0; i < 40; i++) { const a = performance.now(); set.call(box, box.value + "x"); box.dispatchEvent(new Event("input", { bubbles: true })); await frame(); out.push(performance.now() - a); await new Promise((ok) => setTimeout(ok, 30)); } return out; }));
  await delay(1500); await page.evaluate(() => { location.hash = "#page=set&set=s7"; }); await page.getByRole("button", { name: /Flashcards/ }).first().click(); await page.getByRole("button", { name: "Start flashcards", exact: true }).click(); await page.locator("button.flashcard").waitFor(); await delay(1000);
  got[name].answer.push(...await page.evaluate(async () => { const out = [], frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok))), pause = (ms) => new Promise((ok) => setTimeout(ok, ms)), find = () => [...document.querySelectorAll("button")].find((b) => /^I know this$/.test(b.textContent.trim()) && !b.disabled); for (let i = 0; i < 12; i++) { document.querySelector("button.flashcard").click(); await pause(300); const b = find(); if (!b) throw new Error("No answer button: " + [...document.querySelectorAll("main button")].map((x) => x.textContent.trim()).join(" | ")); const a = performance.now(); b.click(); await frame(); out.push(performance.now() - a); await pause(700); const next = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Continue"); if (next) { next.click(); await pause(300); } } return out; }));
  await context.close();
}
for (const [name, g] of Object.entries(got)) console.log(`${name}: open ${middle(g.open)} ms; a keystroke ${middle(g.key).toFixed(0)} ms, slowest of 20 ${slow(g.key).toFixed(0)} ms; edit to Saved ${middle(g.save).toFixed(0)} ms; a keystroke in a note ${middle(g.note).toFixed(0)} ms; a flashcard answer ${middle(g.answer).toFixed(0)} ms, slowest ${Math.max(...g.answer).toFixed(0)} ms`);
await browser.close(); server.close();
