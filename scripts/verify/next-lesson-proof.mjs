// One whole lesson in Chrome on a library made in an older version, then back to that version. Real clicks and a real
// close; synthetic data in throwaway profiles under work/. Run `npm run build` first.
// LUMEN_MOVER_DIST is a build that moves a library to the current storage (d789c16). LUMEN_OLD_DIST is the version the
// library is worked in and goes back to. LUMEN_NEXT_DIST is the version under test (dist/). Port 5263, never 5173.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_LESSON_PORT || 5263), origin = `http://127.0.0.1:${port}`, NEW = resolve(process.env.LUMEN_NEXT_DIST || "dist"), MOVER = resolve(process.env.LUMEN_MOVER_DIST), OLD = resolve(process.env.LUMEN_OLD_DIST);
if (port === 5173) throw new Error("Port 5173 is the learner's.");
let root = NEW, count = 0, passed = 0, failed = 0;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const server = createServer((q, r) => { const at = join(root, decodeURIComponent(new URL(q.url, origin).pathname)), f = at.startsWith(root) && existsSync(at) && statSync(at).isFile() ? at : join(root, "index.html"); r.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" }); r.end(readFileSync(f)); });
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));

class Profile {
  constructor() { this.dir = resolve("work/next-lesson", `${process.pid}-${++count}`); mkdirSync(this.dir, { recursive: true }); }
  async open(version) {
    root = version;
    if (!this.context) {
      this.context = await chromium.launchPersistentContext(this.dir, { channel: "chrome", headless: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
      // A file whose name starts with "slow" is read only when the test says so.
      await this.context.addInitScript(() => { const real = Blob.prototype.text, held = {}; window.__release = (n) => held[n](); window.__held = (n) => n in held; const bytes = Blob.prototype.arrayBuffer, wait = (f) => f.name?.startsWith("slow") ? new Promise((ok) => { held[f.name] = ok; }) : undefined; Blob.prototype.text = async function () { const t = await real.call(this); await wait(this); return t; }; Blob.prototype.arrayBuffer = async function () { const b = await bytes.call(this); await wait(this); return b; }; });
    }
    const page = await this.context.newPage(); page.setDefaultTimeout(20000); await page.goto(origin + "/"); await page.locator("#workspace-sidebar").waitFor({ state: "attached" }); await delay(700); return page;
  }
  async close() { await this.context?.close(); this.context = undefined; }
  async done() { await this.close(); rmSync(this.dir, { recursive: true, force: true }); }
}
const dump = (page) => page.evaluate(async () => {
  const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), steady = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  const d = await wait(indexedDB.open("lumen-learning-v2")), out = {};
  for (const name of ["meta", "objects", "history", "reviews", "blobs"]) { const s = d.transaction(name).objectStore(name), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); k.forEach((key, i) => { if (!["generation", "migration", "schema"].includes(key)) out[`${name}/${key}`] = name === "blobs" ? String(v[i].size) : steady(v[i]); }); }
  d.close(); return out;
});
const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const records = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith("meta/")));
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await delay(250); };
const saved = async (page) => { await delay(400); await page.waitForFunction(() => /Saved on this device/.test(document.body.innerText), undefined, { timeout: 60000 }); };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const undo = (page) => button(page, "Undo last change");
const backUp = async (page, to) => { await go(page, "#page=settings"); const wait = page.waitForEvent("download"); await page.getByRole("button", { name: "Download complete backup" }).first().click(); await (await wait).saveAs(to); await delay(500); };
const bringBack = async (page, from) => { await go(page, "#page=settings"); await page.getByLabel(/Open backup for validation/).setInputFiles(from); await page.getByRole("button", { name: "Restore validated backup" }).click(); await expect(page.getByText(/Backup imported/)).toBeVisible(); await saved(page); };
/** Closes the window the way a person does. Lumen may hold it while it saves; then they stay and try again. */
const closeWindow = async (page) => { let gone = false, asked = 0; page.on("close", () => { gone = true; }); page.on("dialog", async (d) => { asked++; await d.dismiss().catch(() => {}); }); for (let i = 0; i < 40 && !gone; i++) { await page.close({ runBeforeUnload: true }); await delay(250); } expect(gone, "the window closes").toBe(true); return asked; };
async function check(name, run) { try { await run(); passed++; console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "|", String(e.message).split("\n").slice(0, 4).join(" ").slice(0, 600)); throw e; } }

await build({ stdin: { contents: `export * from "./src/assessment"; export { backup, setExport } from "./src/storage"; export { blank } from "./src/model";`, resolveDir: ".", loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: "work/next-lesson-seed.mjs", logLevel: "silent" });
const A = await import(resolve("work/next-lesson-seed.mjs"));
const card = (id, extra = {}) => ({ id, revision: 1, term: "SYNTHETIC " + id, definition: "answer " + id, alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner", ...extra });
const set = (id, cards) => ({ id, title: "SYNTHETIC " + id, description: "", cards, favorite: false, archived: false, updated: 1 });
const source = { id: "s", kind: "Notes", title: "SYNTHETIC notes", location: "", author: "", missing: false, current: "r", revisions: [{ id: "r", text: "The passage.", original: "", name: "n.md", created: 0, modified: 0 }] };
const items = ["osmosis", "diffusion", "turgor", "plasmolysis"].map((key, i) => ({ ...A.blankFor("fill-blank", { id: "s", revision: "r", title: "SYNTHETIC notes", excerpt: "The passage." }), id: "q" + i, prompt: `SYNTHETIC ${i} is ___`, explanation: "Because.", options: [{ id: "a", text: key, rationale: "" }], key: ["a"], meta: { status: "reviewed" } }));
const base = { ...A.blank(), sets: [set("s1", [card("c1"), card("c2")])], sources: [source], notes: [{ id: "n1", title: "SYNTHETIC note", body: "b", created: 1, updated: 1, authorship: "learner", reviewed: true }] };
let seed = A.saveCollection(base, { id: "c", title: "SYNTHETIC lesson", updated: 1, items }); seed = A.startRun(seed, seed.questionCollections[0], "practice", seed.questionCollections[0].items, 0, 5);
// A set someone else sent: seven known marks earned in sessions the file leaves out.
const day = 86400000, last = Date.now() - 20 * day, sent = { cardId: "i1", revision: 1, correct: 2, wrong: 1, known: 7, streak: 4, interval: 8, last, due: last + 8 * day };
const theirs = { ...A.blank(), sets: [set("sent", [card("i1")])], reviews: [sent] }, setFile = JSON.stringify(A.backup(A.setExport(theirs, theirs.sets[0])));
const guide = (id) => ({ schema: "lumen-study-sheet-2", id, title: "SYNTHETIC guide " + id, source: { label: "SYNTHETIC source" }, styles: [{ id: "s1", name: "Checks", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }], questions: [{ id: "M1", style: "s1", prompt: "SYNTHETIC M1", steps: ["Think."], teach: "Say it.", ref: { label: "M1" }, check: { kind: "text", accepted: ["osmosis"], key: "printed" } }] });
const pickGuide = async (page, id, name) => { await go(page, "#page=guides"); await page.getByLabel("Guide file", { exact: true }).setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(guide(id))) }); await button(page, "Import study guide").click(); };
const review = async (page) => JSON.parse(Object.entries(await dump(page)).find(([k, v]) => k.startsWith("reviews/") && JSON.parse(v).cardId === "i1")[1]);
const has = async (page, text) => Object.values(await dump(page)).some((v) => v.includes(text));
const openRun = async (page) => { await openSidebarPage(page, "Questions"); await page.getByRole("button", { name: /^Resume SYNTHETIC lesson/ }).first().click(); };
const typed = (page) => page.getByLabel("Your answer", { exact: true });

const p = new Profile(), extra = [];
try {
  let page = await p.open(MOVER); await page.close(); page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed");
  await page.evaluate(async (w) => { const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("blocked")); }); await wait(indexedDB.deleteDatabase("lumen-learning-v2")); await wait(indexedDB.deleteDatabase("lumen-learning")); const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); const d = await wait(r), t = d.transaction("workspace", "readwrite"); t.objectStore("workspace").put(w, "data"); t.objectStore("workspace").put(1, "generation"); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); }, seed); await p.close();
  page = await p.open(MOVER); await saved(page); await p.close();

  // The older version: import a guide and the sent set, answer in the guide, answer the first question.
  page = await p.open(OLD); await pickGuide(page, "before", "before.sheet.json"); await saved(page); await page.getByLabel("Your answer to M1").fill("osmosis"); await button(page, "Check answer").first().click(); await saved(page);
  const sentFile = join(p.dir, "sent.json"); (await import("node:fs")).writeFileSync(sentFile, setFile); await bringBack(page, sentFile);
  await openRun(page); await typed(page).fill("osmosis"); await button(page, "Check answer").click(); await expect(page.getByText(/✓ Correct|^Correct/).first()).toBeVisible(); await saved(page);
  const made = await dump(page), copy = join(p.dir, "saved-copy.lumen.zip"); expect((await review(page)).known).toBe(7); await backUp(page, copy); await p.close();

  await check("the older version's library opens with every card, mark, guide and answer unchanged", async () => { page = await p.open(NEW); expect(changed(made, await dump(page))).toEqual([]); });
  await check("two guides read at once, an edit, and Undo of one: the other guide and the edit stay", async () => {
    await pickGuide(page, "slow", "slow-one.sheet.json"); await expect.poll(() => page.evaluate(() => window.__held("slow-one.sheet.json"))).toBe(true);
    await pickGuide(page, "second", "second.sheet.json"); await saved(page); await go(page, "#page=editor&set=s1"); await page.locator(".title-input").fill("SYNTHETIC edited title"); await saved(page);
    await page.evaluate(() => window.__release("slow-one.sheet.json")); await expect.poll(() => has(page, "SYNTHETIC guide slow")).toBe(true); await undo(page).click(); await saved(page);
    expect(await has(page, "SYNTHETIC guide slow")).toBe(false); for (const t of ["SYNTHETIC guide second", "SYNTHETIC guide before", "SYNTHETIC edited title"]) expect(await has(page, t), t).toBe(true);
  });
  await check("a miss, a half-typed next answer and a close at once: the same words at the same question after reopening", async () => {
    await openRun(page); if (!(await page.getByText("SYNTHETIC 1 is").count())) await page.getByRole("button", { name: /^Next/ }).click();
    await expect(page.getByText("SYNTHETIC 1 is").first()).toBeVisible(); await typed(page).fill("wrong"); await button(page, "Check answer").click(); await expect(page.getByText(/Not correct/).first()).toBeVisible(); await page.getByRole("button", { name: /^Next/ }).click(); await expect(page.getByText("SYNTHETIC 2 is").first()).toBeVisible();
    await typed(page).click(); await page.keyboard.type("turg half", { delay: 15 }); const asked = await closeWindow(page); await p.close(); console.log("  asked before closing:", asked);
    page = await p.open(NEW); const straight = await page.getByText("SYNTHETIC 2 is").count(); console.log("  reopens at the question by itself:", !!straight); if (!straight) await openRun(page);
    await expect(page.getByText("SYNTHETIC 2 is").first()).toBeVisible(); await expect(typed(page)).toHaveValue("turg half"); const miss = Object.values(await dump(page)).filter((v) => v.includes('"wrong"') && /"correct":false/.test(v)); expect(miss, "the miss is kept, once").toHaveLength(1);
  });
  await check("a mistaken miss on an imported card, corrected: its marks and its earned gap come back, and stay after reopening", async () => {
    await go(page, "#page=set&set=sent");
    await page.getByRole("button", { name: /^Write/ }).first().click(); await delay(500);
    await page.getByRole("button", { name: /^Start write/i }).click(); const box = page.locator("main form input, main textarea, main input[type=text]").first(); await box.fill("not it"); await page.getByRole("button", { name: /^(Check|Submit)/ }).first().click(); await expect(page.getByText("Try this again.")).toBeVisible(); await saved(page); const missed = await review(page);
    await button(page, "I was correct").click(); await expect(page.getByText("Manually accepted")).toBeVisible(); await saved(page); const fixed = await review(page); await p.close(); page = await p.open(NEW); const after = await review(page);
    console.log("  sent  ", JSON.stringify(sent)); console.log("  missed", JSON.stringify(missed)); console.log("  fixed ", JSON.stringify(fixed));
    expect(after).toEqual(fixed); expect([after.known, after.correct, after.wrong]).toEqual([7, 3, 1]); expect([missed.streak, missed.interval, missed.due - missed.last]).toEqual([0, 0, 600000]); expect([after.streak, after.interval, after.due - after.last], "as if graded right the first time").toEqual([5, 16, 16 * day]);
    await go(page, "#page=set&set=sent"); await expect(page.getByText(/3 checked correct · 7 known reports · 1 misses/)).toBeVisible(); const shown = await page.evaluate((t) => "Due " + new Date(t).toLocaleString(), after.due); await expect(page.getByText(shown).first()).toBeVisible(); console.log("  the page says:", shown);
  });
  const left = await dump(page), mine = join(p.dir, "after.lumen.zip"); await backUp(page, mine); await p.close();
  await check("the older version opens the library as the lesson left it, and can go on", async () => { page = await p.open(OLD); expect(changed(left, await dump(page))).toEqual([]); await openRun(page); await expect(typed(page)).toHaveValue("turg half"); await typed(page).fill("turgor"); await button(page, "Check answer").click(); await expect(page.getByText(/✓ Correct|^Correct/).first()).toBeVisible(); await saved(page); await p.close(); });
  await check("the copy saved before the lesson, and a backup made after it, each restore whole in the older version, and the later one here too", async () => { for (const [file, all, version] of [[copy, made, OLD], [mine, left, OLD], [mine, left, NEW]]) { const q = new Profile(); extra.push(q); page = await q.open(version); await bringBack(page, file); const there = records(await dump(page)); for (const [k, v] of Object.entries(records(all))) expect(there[k], k).toBe(v); await q.done(); } });
} catch (e) { if (!failed) { failed++; console.log("FAIL setting up |", String(e.message).slice(0, 600)); } }
finally { for (const x of [p, ...extra]) await x.done().catch(() => {}); server.close(); }
console.log(`next lesson proof: ${passed} of 6 passed`); process.exit(failed ? 1 : 0);
