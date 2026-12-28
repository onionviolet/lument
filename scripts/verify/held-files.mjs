// Shared by the import and Undo proofs: a hidden Chrome on this build, with file reads that wait
// until the test lets them finish. Synthetic files only.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export const json = (value) => JSON.stringify(value);
export const file = (name, text) => ({ name, mimeType: name.endsWith(".md") ? "text/markdown" : "application/json", buffer: Buffer.from(text) });
export const draft = (id, prompt = `SYNTHETIC ${id} prompt?`, image = false) => json({ id, title: `SYNTHETIC ${id}`, updated: 0, items: [{
  id: `${id}:1`, revision: 1, prompt, format: "single-choice", options: [{ id: "a", text: "One", rationale: "" }, { id: "b", text: "Two", rationale: "" }], key: ["a"], rule: "exact-set-v1",
  explanation: "", hints: [], source: { id: "", revision: "", title: "SYNTHETIC (unbound)", excerpt: "" }, meta: { status: "draft", keyOrigin: "agent" }, ...(image ? { image: { src: `data:image/png;base64,${PNG}`, alt: "dot" } } : {}) }] });
export const bank = "# Fictional bank\n\nQ1. SYNTHETIC bank prompt?\n[ID: abc123]\n\nA) One\nB) Two\n\nCORRECT: B\n\nWHY BEST: Fixture.\n";

await build({ entryPoints: ["src/assessment.ts"], bundle: true, platform: "node", format: "esm", outfile: "work/import-overlap-assessment.mjs", logLevel: "silent" });
export const { recordSourceReview } = await import("../../work/import-overlap-assessment.mjs");
// A collection reviewed against the sample source that every new library starts with.
export const reviewed = async (page, id = "rev", prompt) => {
  const source = await page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), all = await wait(d.transaction("objects").objectStore("objects").getAll()); d.close(); const s = all.find((x) => x?.revisions?.[0]?.text); return { id: s.id, revision: s.revisions[0].id, title: s.title, excerpt: s.revisions[0].text.slice(0, 40) }; });
  const c = JSON.parse(draft("rev")); if (id !== "rev") { c.items[0].id = id; c.items[0].prompt = prompt; } return json({ ...c, items: c.items.map((q) => recordSourceReview({ ...q, source }, "SYNTHETIC reviewer", "2026-12-23", "SYNTHETIC basis")) });
};

export const guide = readFileSync("studio/examples/counting-demo.sheet.json", "utf8"), guideTitle = JSON.parse(guide).title;
export const guideB = readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"), titleB = JSON.parse(guideB).title;
export let origin;
let browser, passed = 0, failed = 0;
export const open = async (context) => {
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  await page.goto(origin); await page.locator("#workspace-sidebar").waitFor({ state: "attached" }); await delay(600);
  return page;
};
export const questions = async (page) => {
  await openSidebarPage(page, "Make questions");
  const input = page.getByLabel("Authoring draft file");
  if (!await input.isVisible()) await page.getByText("Import questions and reviewed collections", { exact: true }).click();
};
export const pick = (page, what, chosen) => page.getByLabel(what, { exact: true }).setInputFiles(chosen);
export const addDraft = (page, chosen) => pick(page, "Authoring draft file", chosen);
export const addBank = (page, chosen) => pick(page, "itembank bank file", chosen);
export const addGuide = async (page, name, text = guide) => { await openSidebarPage(page, "Study guides"); await pick(page, "Guide file", file(name, text)); await page.getByRole("button", { name: "Import study guide", exact: true }).click(); };
export const undo = (page) => page.getByRole("button", { name: "Undo last change", exact: true });
export const editTitle = async (page) => { await page.evaluate(() => { location.hash = "#page=editor&set=" + window.__set; }); return page.locator(".title-input"); };
export const firstSet = (page) => page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), keys = await wait(d.transaction("objects").objectStore("objects").getAllKeys()); d.close(); window.__set = keys.find((k) => k.startsWith("set:")).slice(4); });
// Timers run in the page, so the gaps are as tight as a quick hand.
export const later = (page, name, ms) => page.evaluate(([n, t]) => { setTimeout(() => window.__release(n), t); }, [name, ms]);
export const release = (page, name) => page.evaluate((n) => window.__release(n), name);
export const settled = (page) => delay(900).then(() => page.evaluate(() => 0));
// Everything stored, as text, so a prompt, a title or picture bytes can be looked for.
export const stored = (page) => page.evaluate(async () => {
  const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const d = await wait(indexedDB.open("lumen-learning-v2")), out = [];
  for (const name of ["objects", "history"]) out.push(JSON.stringify(await wait(d.transaction(name).objectStore(name).getAll())));
  d.close(); return out.join("\n");
});
export const has = async (page, ...texts) => { const all = await stored(page); for (const text of texts) expect(all.includes(text), `stored: ${text.slice(0, 60)}`).toBe(true); return all; };
export const lacks = async (page, text) => expect((await stored(page)).includes(text), `not stored: ${text}`).toBe(false);

/** LUMEN_ONLY runs the checks whose name has these words. LUMEN_PART=2/3 runs every third one from the second, so parts can run side by side on their own ports. */
let nth = 0;
const mine = (label) => { const [part, of] = (process.env.LUMEN_PART || "1/1").split("/").map(Number); return (nth++ % of) + 1 === part && label.includes(process.env.LUMEN_ONLY || ""); };
export async function check(label, run) {
  if (!mine(label)) return;
  // The offline cache would otherwise answer for a page the test wants blank, and Lumen would start there.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  // A file whose name starts with "slow" is read only when the test says so.
  await context.addInitScript(() => {
    const real = Blob.prototype.text, held = {}, early = new Set();
    window.__release = (name) => { early.add(name); held[name]?.(); };
    window.__held = (name) => name in held;
    const bytes = Blob.prototype.arrayBuffer, wait = (file) => file.name?.startsWith("slow") && !early.has(file.name) ? new Promise((ok) => { held[file.name] = ok; }) : undefined;
    Blob.prototype.text = async function () { const text = await real.call(this); await wait(this); return text; };
    Blob.prototype.arrayBuffer = async function () { const all = await bytes.call(this); await wait(this); return all; };
    // Saving a picture or an original file hashes it first. While __holdMedia is on, that step waits too.
    const digest = crypto.subtle.digest.bind(crypto.subtle), media = []; window.__media = media;
    window.__releaseMedia = () => { window.__holdMedia = false; const go = () => media.splice(0).forEach((ok) => ok()); go(); const t = setInterval(go, 10); setTimeout(() => clearInterval(t), 800); };
    crypto.subtle.digest = async (...args) => { const out = await digest(...args); if (window.__holdMedia) await new Promise((ok) => media.push(ok)); return out; };
  });
  try { await run(await open(context), context); passed++; console.log("PASS", label); }
  catch (e) { failed++; console.log("FAIL", label, "|", String(e.message).split("\n")[0]); }
  finally { await context.close(); }
}
export const held = (page, name) => expect.poll(() => page.evaluate((n) => window.__held(n), name)).toBe(true);


/** Serves dist/ on this port (never 5173), runs the checks and exits. */
export async function proof(name, port, checks) {
  if ([5173, 5192, 5195].includes(port)) throw new Error(`Refusing reserved port ${port}.`);
  origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  try {
    for (let i = 0; ; i++) { try { await fetch(origin); break; } catch (e) { if (i > 60) throw e; await delay(250); } }
    browser = await chromium.launch({ channel: "chrome", headless: true });
    await checks();
  } finally { await browser?.close(); server.kill(); }
  console.log(`${name} proof: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
/** Starts the page over with this library, stored the way this build stores it. */
export async function seedLibrary(page, w) {
  await build({ entryPoints: ["src/db.ts"], bundle: true, format: "iife", globalName: "LumenDb", outfile: "work/seed-db.js", logLevel: "silent" });
  await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<html></html>" })); await page.goto(new URL("/", page.url() === "about:blank" ? origin : page.url()).href);
  await page.evaluate(async () => { for (const name of ["lumen-learning-v2", "lumen-learning"]) await new Promise((ok) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = ok; }); });
  await page.addScriptTag({ path: "work/seed-db.js" }); await page.evaluate((w) => window.LumenDb.loadOrSeed(() => w).then(() => 1), w); await page.unroute("**/*"); await page.goto(new URL("/", page.url()).href); await delay(1200);
}
export const holdMedia = (page) => page.evaluate(() => { window.__holdMedia = true; });
export const mediaHeld = (page) => expect.poll(() => page.evaluate(() => window.__media.length)).toBeGreaterThan(0);
export const releaseMedia = (page) => page.evaluate(() => window.__releaseMedia());
/** Opens Sources and picks a text file there. */
export const addSource = async (page, name) => { await page.evaluate(() => { location.hash = "#page=sources"; }); await page.getByRole("button", { name: "Add source", exact: true }).click(); await page.getByLabel(/Choose PDF, Word or a text/).setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("SYNTHETIC text of " + name) }); };
