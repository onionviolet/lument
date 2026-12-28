// Browser proof for the single saving place: two windows, an older Lumen beside this one, the desk, a full disk, forced
// quits, hard libraries, and going back to the older version. Each run ends with Chrome closed and opened again, and
// every stored record compared with what it should be. Synthetic data in throwaway profiles under work/.
// Run `npm run build` first. LUMEN_OLD_DIST is a built older version. If that one never moves a library to the current
// storage (88fe390 and later), LUMEN_MOVER_DIST is one that does (d789c16); it moves each library before the older one opens it. Port 5258 (LUMEN_SAVING_PORT; never 5173).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";

const port = Number(process.env.LUMEN_SAVING_PORT || 5258), origin = `http://127.0.0.1:${port}`, NEW = resolve("dist"), OLD = resolve(process.env.LUMEN_OLD_DIST), MOVER = process.env.LUMEN_MOVER_DIST && resolve(process.env.LUMEN_MOVER_DIST), only = process.env.LUMEN_ONLY;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), png = { name: "p.png", mimeType: "image/png", buffer: PNG };
if (port === 5173 || !existsSync(join(OLD, "index.html"))) throw new Error("Needs LUMEN_OLD_DIST and a port of its own.");
let root = NEW;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const server = createServer((q, r) => { const at = join(root, decodeURIComponent(new URL(q.url, origin).pathname)), f = at.startsWith(root) && existsSync(at) && statSync(at).isFile() ? at : join(root, "index.html"); r.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" }); r.end(readFileSync(f)); });
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));

let count = 0, passed = 0, failed = 0, unmoved = false;
class Profile {
  constructor() { this.dir = resolve("work/saving-proof", `${process.pid}-${++count}`); mkdirSync(this.dir, { recursive: true }); }
  async open(version = NEW, hash = "") {
    if (MOVER && unmoved && version === OLD) { unmoved = false; const page = await this.open(MOVER); await saved(page); await page.close(); }
    root = version;
    if (!this.context) this.context = await chromium.launchPersistentContext(this.dir, { channel: "chrome", headless: true, serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    const page = await this.context.newPage(); page.setDefaultTimeout(60000); await page.goto(origin + "/" + hash); if (!hash.startsWith("#desk")) await page.locator("#workspace-sidebar").waitFor({ state: "attached" }); await delay(700); return page;
  }
  async close() { await this.context?.close(); this.context = undefined; }
  /** Ends Chrome the way a power cut would. */
  async kill() { const own = spawnSync("pgrep", ["-f", this.dir], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).map(Number); for (const pid of own) try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ } await this.context.close().catch(() => {}); this.context = undefined; await delay(300); rmSync(join(this.dir, "SingletonLock"), { force: true }); }
  async done() { await this.close(); rmSync(this.dir, { recursive: true, force: true }); }
}
/** Every stored record, setting and order as text, and each stored file by name and size. */
const dump = (page) => page.evaluate(async () => {
  const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), steady = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  const d = await wait(indexedDB.open("lumen-learning-v2")), out = {};
  for (const name of ["meta", "objects", "history", "reviews", "blobs"]) { const s = d.transaction(name).objectStore(name), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); k.forEach((key, i) => { if (!["generation", "migration", "schema"].includes(key)) out[`${name}/${key}`] = name === "blobs" ? String(v[i].size) : steady(v[i]); }); }
  d.close(); return out;
});
const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await delay(150); };
const saved = async (page) => { await delay(400); await page.waitForFunction(() => /Saved on this device/.test(document.body.innerText), undefined, { timeout: 60000 }); };
const capture = async (page, text) => { await page.getByRole("button", { name: "Quick capture", exact: true }).first().click(); const box = page.getByRole("dialog"); await box.locator("input:not([type=file])").first().fill(text); await box.locator("textarea").first().fill(text + " body"); await page.getByRole("button", { name: "Save capture", exact: true }).click(); await box.waitFor({ state: "hidden" }); };
const undo = (page) => page.getByRole("button", { name: "Undo last change", exact: true });
const firstSet = async (page) => Object.keys(await dump(page)).find((k) => k.startsWith("objects/set:")).slice("objects/set:".length);
const only1 = (keys, start) => { const got = keys.filter((k) => k.startsWith(start)); expect(got, start).toHaveLength(1); return got[0]; };
async function check(name, run) {
  if (only && !name.includes(only)) return;
  unmoved = false;
  const p = new Profile(), at = Date.now();
  try { await run(p); passed++; console.log("PASS", name, `(${((Date.now() - at) / 1000).toFixed(0)} s)`); } catch (e) { failed++; console.log("FAIL", name, "|", String(e.message).split("\n").slice(0, 3).join(" ").slice(0, 600)); } finally { await p.done().catch(() => {}); }
}
/** Writes a library in the first storage format, for the older version to upgrade. */
const putV1 = (page, w) => { unmoved = true; return page.evaluate(async (w) => { const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("blocked")); });
  await wait(indexedDB.deleteDatabase("lumen-learning-v2")); await wait(indexedDB.deleteDatabase("lumen-learning")); const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); const d = await wait(r), t = d.transaction("workspace", "readwrite"); t.objectStore("workspace").put(w, "data"); t.objectStore("workspace").put(1, "generation"); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); }, w); };
const card = (id, extra = {}) => ({ id, revision: 1, term: "SYNTHETIC " + id, definition: "answer " + id, alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner", ...extra });
const set = (id, cards) => ({ id, title: "SYNTHETIC " + id, description: "", cards, favorite: false, archived: false, updated: 1 }), note = (id, extra = {}) => ({ id, title: "SYNTHETIC " + id, body: "b", created: 1, updated: 1, authorship: "learner", reviewed: true, ...extra });
const base = { schema: 1, folders: [], reviews: [], sessions: [], sources: [], notes: [], courses: [], evidence: [], sets: [set("s1", [card("c1"), card("c2")])], preferences: { goal: 20, theme: "light", aiEnabled: false, aiEndpoint: "http://127.0.0.1:11434", aiModel: "llama3.2" } };
const data = "data:image/png;base64," + PNG.toString("base64");
const libraries = {
  small: base,
  "very large": { ...base, sets: Array.from({ length: 400 }, (_, s) => set("s" + s, Array.from({ length: 100 }, (_, c) => card(`s${s}c${c}`)))), notes: Array.from({ length: 5000 }, (_, i) => note("n" + i, { body: "word ".repeat(60) })), reviews: Array.from({ length: 40000 }, (_, i) => ({ cardId: `s${Math.floor(i / 100)}c${i % 100}`, revision: 1, correct: 1, wrong: 0, known: 1, streak: 1, due: 1, last: 1, interval: 1 })) },
  "one with pictures inside it": { ...base, sets: [set("s1", [card("c1", { termImage: data }), card("c2")])] },
  "one already damaged": { ...base, sets: [set("s1", [card("c1"), card("c2")]), set("s2", [card("c1")])], notes: [note("n1", { sourceId: "gone" })] },
  "one with a picture only in an AI draft": { ...base, artifacts: [{ id: "art1", title: "SYNTHETIC", body: `{"image":"${data}"}`, original: "{}", action: "assessment", status: "generated", created: 1, updated: 1, provider: { id: "p", name: "p", model: "m", adapter: "ollama", locality: "device" }, context: [], request: "", versions: [], targetIds: [] }] },
};

/** The same work in every library. Gives back the names of the records it should have changed, and nothing else may differ. */
async function work(page) {
  const before = await dump(page), id = await firstSet(page), exp = new Set(["meta/order:notes", "meta/order:sources"]);
  await capture(page, "SYNTHETIC one"); await saved(page);
  await go(page, `#page=editor&set=${encodeURIComponent(id)}`); const title = page.locator(".title-input"); await title.fill("SYNTHETIC new title"); await saved(page); await capture(page, "SYNTHETIC two"); await undo(page).click(); await saved(page);
  let now = await dump(page); expect(changed(before, now).filter((k) => k.startsWith("objects/set:")), "Undo put the title back exactly").toEqual([]);
  await page.locator("article.edit-card").first().locator("input[type=file]").first().setInputFiles(png); await expect(page.locator("article.edit-card").first().locator("img")).toHaveCount(1); await saved(page); exp.add("objects/set:" + id);
  await go(page, "#page=sources"); await page.getByRole("button", { name: /Add source/ }).first().click(); await page.getByRole("dialog").locator("input[type=file]").first().setInputFiles({ name: "src.txt", mimeType: "text/plain", buffer: Buffer.from("SYNTHETIC source text") }); await page.getByRole("heading", { name: "src" }).first().waitFor(); await saved(page);
  await page.getByLabel("Add file revision").setInputFiles({ name: "src2.txt", mimeType: "text/plain", buffer: Buffer.from("SYNTHETIC second version") }); await saved(page);
  now = await dump(page); const diff = changed(before, now), source = JSON.parse(now[only1(diff, "objects/source:")]);
  expect(source.revisions.map((r) => r.text)).toEqual(["SYNTHETIC source text", "SYNTHETIC second version"]); expect(source.current).toBe(source.revisions[1].id);
  const notes = diff.filter((k) => k.startsWith("objects/note:")); expect(notes.map((k) => JSON.parse(now[k]).title).sort()).toEqual(["SYNTHETIC one", "SYNTHETIC two"]);
  for (const k of diff) if (/^objects\/(note|source):|^blobs\//.test(k)) exp.add(k);
  expect(diff.filter((k) => !exp.has(k)), "nothing else changed").toEqual([]); expect(diff.filter((k) => k.startsWith("blobs/") && before[k]), "no stored file was replaced").toEqual([]);
  return now;
}

for (const [name, w] of Object.entries(libraries)) await check(`library: ${name}. Work is exact after reopening, and again in the older version, which can go on from there`, async (p) => {
  let page = await p.open(OLD); await page.goto("about:blank"); page = await p.open(OLD); await page.evaluate(() => {}); await p.close();
  page = await p.open(OLD); const seeding = await p.context.newPage(); await page.close(); await seeding.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await seeding.goto(origin + "/seed"); await putV1(seeding, w); await p.close();
  page = await p.open(OLD); await saved(page); const made = await dump(page); await p.close();
  page = await p.open(NEW); expect(changed(made, await dump(page)), "opening changes nothing").toEqual([]); const after = await work(page); await p.close();
  page = await p.open(NEW); expect(changed(after, await dump(page)), "after reopening").toEqual([]); await p.close();
  page = await p.open(OLD); expect(changed(after, await dump(page)), "in the older version").toEqual([]); await capture(page, "SYNTHETIC back in the old one"); await saved(page); const old = await dump(page); expect(changed(after, old).filter((k) => !/^objects\/note:|^meta\/order:notes$/.test(k))).toEqual([]); await p.close();
  page = await p.open(NEW); expect(changed(old, await dump(page)), "and forward again").toEqual([]); await capture(page, "SYNTHETIC forward again"); await saved(page); expect(JSON.stringify(await dump(page))).toContain("SYNTHETIC forward again");
});
const backUp = async (page, to) => { await go(page, "#page=settings"); const wait = page.waitForEvent("download"); await page.getByRole("button", { name: "Download complete backup" }).first().click(); await (await wait).saveAs(to); await delay(500); };
const bringBack = async (page, from) => { await go(page, "#page=settings"); await page.getByLabel(/Open backup for validation/).setInputFiles(from); await page.getByRole("button", { name: "Restore validated backup" }).click(); await expect(page.getByText(/Backup imported/)).toBeVisible(); await saved(page); };
const seedV1 = async (p, w) => { let page = await p.open(OLD); await page.close(); page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed"); await putV1(page, w); await p.close(); };
/** Everything in both storages, numbers and marks too. */
const both = (page) => page.evaluate(async () => {
  const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), out = {};
  for (const { name } of await indexedDB.databases()) { const d = await wait(indexedDB.open(name)); for (const s of d.objectStoreNames) { const o = d.transaction(s).objectStore(s), [k, v] = await Promise.all([wait(o.getAllKeys()), wait(o.getAll())]); k.forEach((key, i) => { out[`${name}/${s}/${key}`] = JSON.stringify(v[i]); }); } d.close(); }
  return out;
});
const oldNotes = (page) => both(page).then((all) => JSON.parse(all["lumen-learning/workspace/data"]).notes.map((n) => n.title));
if (!MOVER) for (const name of ["small", "one with pictures inside it"]) await check(`never moved: ${name}. It stays in the old storage, saves there, Settings says so, and the older version moves it whole`, async (p) => {
  await seedV1(p, libraries[name]); let page = await p.open(NEW); await expect(page.locator("article, main").first()).toBeVisible(); const before = await both(page); expect(await oldNotes(page)).toEqual([]);
  await capture(page, "SYNTHETIC kept in place"); await saved(page); await go(page, "#page=settings"); await expect(page.getByText(/Library storage: older/)).toBeVisible(); expect(changed(before, await both(page)).filter((k) => !k.startsWith("lumen-learning/"))).toEqual([]); await p.close();
  page = await p.open(NEW); expect(await oldNotes(page)).toEqual(["SYNTHETIC kept in place"]); await p.close();
  page = await p.open(OLD); await saved(page); const now = await dump(page); expect(JSON.stringify(now)).toContain("SYNTHETIC kept in place"); expect(Object.keys(now).filter((k) => k.startsWith("objects/set:"))).toHaveLength(libraries[name].sets.length); await p.close();
  page = await p.open(NEW); expect(changed(now, await dump(page))).toEqual([]); await go(page, "#page=settings"); await expect(page.getByText(/Library storage: current/)).toBeVisible();
});
await check("two copies: this version opens neither, changes nothing, and gives a file of each that restores whole", async (p) => {
  await seedV1(p, { ...libraries["one with pictures inside it"], notes: [note("n1")] }); let page = await p.open(OLD); await saved(page); await capture(page, "SYNTHETIC only in the new copy"); await saved(page); await p.close();
  // The old storage as a cut-off move leaves it: open, with work saved there since.
  page = await p.open(OLD); await page.close(); page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed");
  await page.evaluate(async (late) => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning")), t = d.transaction("workspace", "readwrite"), s = t.objectStore("workspace"), w = await wait(s.get("data")); s.put({ ...w, notes: [...w.notes, late] }, "data"); s.put(7, "generation"); s.delete("movedTo"); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); }, note("late", { title: "SYNTHETIC only in the old copy" }));
  const before = await both(page); await page.close();
  for (const hash of ["", "#desk", "#page=settings"]) {
    root = NEW; page = await p.context.newPage(); await page.goto(origin + "/" + hash); await expect(page.getByRole("heading", { name: "Your library is in two copies" })).toBeVisible(); await expect(page.locator("#workspace-sidebar")).toHaveCount(0); await delay(1500); expect(changed(before, await both(page)), hash).toEqual([]);
    if (hash !== "#page=settings") { await page.close(); continue; }
    await page.screenshot({ path: "work/two-copies.png" }); const files = [];
    for (const i of [0, 1]) { const wait = page.waitForEvent("download"); await page.getByRole("button", { name: "Save a file of this copy" }).nth(i).click(); files.push(join(p.dir, `copy${i}.lumen.zip`)); await (await wait).saveAs(files[i]); await delay(400); }
    expect(changed(before, await both(page)), "after both files").toEqual([]);
    for (const [i, here, gone] of [[0, "SYNTHETIC only in the old copy", "SYNTHETIC only in the new copy"], [1, "SYNTHETIC only in the new copy", "SYNTHETIC only in the old copy"]]) for (const version of [OLD, NEW]) { const q = new Profile(); try { const into = await q.open(version); await bringBack(into, files[i]); const all = await dump(into), text = JSON.stringify(all); expect(text).toContain(here); expect(text).not.toContain(gone); expect(Object.keys(all).filter((k) => k.startsWith("blobs/")).length, "its picture").toBeGreaterThan(0); } finally { await q.done(); } }
  }
});
await check("closing the window right after typing in a guide keeps the words, and the page never says saved when it isn't", async (p) => {
  let page = await p.open(); const guide = { schema: "lumen-study-sheet-2", id: "synthetic-short-answer", title: "SYNTHETIC short answer guide", source: { label: "SYNTHETIC source" }, styles: [{ id: "s1", name: "Short answers", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }], questions: [{ id: "M1", style: "s1", prompt: "SYNTHETIC explain.", steps: ["Define it.", "Name the case."], teach: "Say what it is.", ref: { label: "M1" }, modelAnswer: { text: "SYNTHETIC model answer.", checklist: ["Names it", "Cites a case"] } }] };
  await go(page, "#page=guides"); await page.getByLabel("Guide file", { exact: true }).setInputFiles({ name: "g.sheet.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(guide)) }); await page.getByRole("button", { name: "Import study guide", exact: true }).click(); await saved(page);
  // What the Mac app asks before it quits: may I close? It asks again until the answer is yes.
  const box = page.locator("main textarea").first(); await box.click(); await page.keyboard.type("SYNTHETIC last words"); const ask = () => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))); expect(await ask(), "not yet, the words aren't stored").toBe(false);
  await expect.poll(ask).toBe(true); await p.kill(); page = await p.open(); expect(JSON.stringify(await dump(page))).toContain("SYNTHETIC last words");
  const said = page.locator(".save-bar"); await expect(said).toContainText("Saved on this device"); await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException("SYNTHETIC full disk", "QuotaExceededError"); }; }); await capture(page, "SYNTHETIC unsaved"); await expect(said).toHaveAttribute("data-state", "failed"); await expect(said.getByRole("status")).toBeVisible(); await expect(said).toContainText("Not saved");
});
// Every record in a backup must be there after a restore. The new library's own sample records are left out of the comparison.
const records = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith("meta/")));
for (const name of ["small", "one with pictures inside it", "one with a picture only in an AI draft"]) await check(`backup: ${name}. It restores whole in the older version${name.includes("AI draft") ? "" : ", whose own backup restores whole in this one"}`, async (p) => {
  const seed = await p.open(OLD); await seed.close(); let page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed"); await putV1(page, libraries[name]); await p.close();
  page = await p.open(OLD); await saved(page); await p.close(); page = await p.open(NEW); const first = records(await work(page)), file = join(p.dir, "new.lumen.zip"), again = join(p.dir, "old.lumen.zip"); await backUp(page, file); expect(records(await dump(page))).toEqual(first);
  const q = new Profile(), r = new Profile();
  try {
    page = await q.open(OLD); await bringBack(page, file); await q.close(); page = await q.open(OLD); const there = records(await dump(page)); for (const k of Object.keys(first)) expect(there[k], `in the older version: ${k}`).toBe(first[k]);
    if (name.includes("AI draft")) return; // The older version leaves those pictures out of its own backups.
    await backUp(page, again); await q.close(); page = await r.open(NEW); await bringBack(page, again); await r.close(); page = await r.open(NEW); const back = records(await dump(page)); for (const k of Object.keys(first)) expect(back[k], `back in this version: ${k}`).toBe(first[k]);
  } finally { await q.done(); await r.done(); }
});
await check("a library that repeats an ID stays on its old storage, saves whole and opens in the older version", async (p) => {
  const w = { ...base, notes: [note("twin", { title: "SYNTHETIC first twin" }), note("twin", { title: "SYNTHETIC second twin" }), note(undefined, { title: "SYNTHETIC no ID" })] };
  const readV1 = (page) => page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning")), x = await wait(d.transaction("workspace").objectStore("workspace").get("data")); d.close(); return x.notes.map((n) => n.title); });
  let page = await p.open(OLD); await page.close(); page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed"); await putV1(page, w); await p.close();
  page = await p.open(NEW); await capture(page, "SYNTHETIC added"); await saved(page); const all = ["SYNTHETIC first twin", "SYNTHETIC second twin", "SYNTHETIC no ID", "SYNTHETIC added"]; expect(await readV1(page)).toEqual(all); await p.close();
  page = await p.open(OLD); expect(await readV1(page)).toEqual(all); await capture(page, "SYNTHETIC in the old one"); await saved(page); expect(await readV1(page)).toEqual([...all, "SYNTHETIC in the old one"]);
});
await check("a second window only reads, nothing typed there is taken, and it can work once the first closes", async (p) => {
  const a = await p.open(), b = await p.open(); await expect(b.getByText(/Lumen is open in another window/)).toBeVisible(); const before = await dump(a), id = await firstSet(a);
  await go(b, `#page=editor&set=${encodeURIComponent(id)}`); const old = await b.locator(".title-input").inputValue(); await b.locator(".title-input").click(); await b.keyboard.type("lost words"); await b.locator(".title-input").fill("SYNTHETIC forced").catch(() => {}); await delay(800);
  expect(await b.locator(".title-input").inputValue()).toBe(old); expect(changed(before, await dump(a))).toEqual([]); await capture(a, "SYNTHETIC from the first"); await saved(a);
  await a.close(); await b.getByRole("button", { name: "Work here" }).click(); await b.locator("#workspace-sidebar").waitFor({ state: "attached" }); await delay(800); await expect(b.getByText(/Lumen is open in another window/)).toHaveCount(0);
  await capture(b, "SYNTHETIC from the second"); await saved(b); const all = JSON.stringify(await dump(b)); expect(all).toContain("SYNTHETIC from the first"); expect(all).toContain("SYNTHETIC from the second");
});
await check("the course desk only reads while Lumen is open, and saves when it's alone", async (p) => {
  const a = await p.open(), desk = await p.open(NEW, "#desk"); await expect(desk.getByText(/Lumen is open in another window/)).toBeVisible(); await a.close(); await desk.close(); const alone = await p.open(NEW, "#desk"); await expect(alone.getByText(/Lumen is open in another window/)).toHaveCount(0); await expect(alone.locator("body")).not.toContainText("Changes could not be saved");
});
if (!MOVER) await check("an older Lumen that saves meanwhile is never overwritten, and this window stops and says so", async (p) => {
  const old = await p.open(OLD), page = await p.open(NEW); await capture(old, "SYNTHETIC from the old window"); await saved(old); const disk = await dump(old);
  await capture(page, "SYNTHETIC from the new window"); await expect(page.getByText(/Another Lumen window saved newer work/)).toBeVisible(); await expect(page.getByRole("button", { name: "Export draft" })).toBeVisible(); await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0); await go(page, "#page=editor&set=" + encodeURIComponent(await firstSet(page))); const title = page.locator(".title-input"), was = await title.inputValue(); await title.click(); await page.keyboard.type("lost words"); expect(await title.inputValue(), "nothing more can be typed").toBe(was); await delay(7000);
  expect(changed(disk, await dump(old))).toEqual([]);
});
await check("a full disk loses nothing: it says Not saved, and saves by itself in the right order once there's room", async (p) => {
  let page = await p.open(); const id = await firstSet(page), before = await dump(page);
  await page.evaluate(() => { const real = IDBObjectStore.prototype.put; window.__full = true; IDBObjectStore.prototype.put = function (...a) { if (window.__full) throw new DOMException("SYNTHETIC full disk", "QuotaExceededError"); return real.apply(this, a); }; });
  await capture(page, "SYNTHETIC waiting one"); await expect(page.getByText(/Not saved ·/).first()).toBeVisible(); await capture(page, "SYNTHETIC waiting two"); await go(page, `#page=editor&set=${encodeURIComponent(id)}`); await page.locator(".title-input").fill("SYNTHETIC undone while full"); await undo(page).click(); await delay(800); expect(changed(before, await dump(page))).toEqual([]);
  await page.evaluate(() => { window.__full = false; }); await expect(page.getByText(/Saved on this device/).first()).toBeVisible({ timeout: 70000 }); await p.close(); page = await p.open(); const now = await dump(page), diff = changed(before, now);
  expect(diff.filter((k) => k.startsWith("objects/note:")).map((k) => JSON.parse(now[k]).title).sort()).toEqual(["SYNTHETIC waiting one", "SYNTHETIC waiting two"]); expect(diff.filter((k) => !/^objects\/note:|^meta\/order:notes$/.test(k)), "the undone title didn't come back").toEqual([]);
});
await check("12 forced quits: the library always opens, and everything that showed as saved is there", async (p) => {
  const sure = []; let page = await p.open(); const set1 = await firstSet(page), first = await dump(page);
  for (let i = 0; i < 12; i++) {
    const all = JSON.stringify(await dump(page)); for (const t of sure) expect(all, `after quit ${i}`).toContain(t);
    await capture(page, `SYNTHETIC quit ${i}.`); await saved(page); sure.push(`SYNTHETIC quit ${i}.`);
    await go(page, `#page=editor&set=${encodeURIComponent(set1)}`); await page.locator(".title-input").fill(`SYNTHETIC cut off ${i}`); await page.locator("article.edit-card").first().locator("input[type=file]").first().setInputFiles({ ...png, buffer: Buffer.concat([PNG, Buffer.alloc(2_000_000, i)]) }); await delay(i * 45);
    await p.kill(); page = await p.open();
  }
  const last = await dump(page); for (const t of sure) expect(JSON.stringify(last)).toContain(t); for (const k of Object.keys(first)) if (k !== "objects/set:" + set1 && k !== "meta/order:notes") expect(last[k], k).toBe(first[k]);
  // Every picture a card refers to is stored whole.
  for (const c of JSON.parse(last["objects/set:" + set1]).cards) if (c.termImage) expect(last["blobs/" + c.termImage.slice(11)]).toBe(String(PNG.length + 2_000_000));
});
const may = (page) => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
/** Seeds a page of its own with something the page can't be asked to do, such as storage as a cut-off move leaves it. */
const quiet = async (p) => { const first = await p.open(OLD); await first.close(); const page = await p.context.newPage(); await page.route("**/seed", (r) => r.fulfill({ contentType: "text/html", body: "x" })); await page.goto(origin + "/seed"); return page; };
await check("a guide answer that wasn't checked is there after a quit, in the older version's library too, and goes once it's checked", async (p) => {
  let page = await p.open(); const guide = { schema: "lumen-study-sheet-2", id: "synthetic-check", title: "SYNTHETIC check guide", source: { label: "SYNTHETIC source" }, styles: [{ id: "s1", name: "Checks", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }], questions: ["M1", "M2"].map((id) => ({ id, style: "s1", prompt: "SYNTHETIC " + id, steps: ["Think.", "Say it."], teach: "Say it.", ref: { label: id }, check: { kind: "text", accepted: ["osmosis"], key: "printed" } })) };
  await go(page, "#page=guides"); await page.getByLabel("Guide file", { exact: true }).setInputFiles({ name: "g.sheet.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(guide)) }); await page.getByRole("button", { name: "Import study guide", exact: true }).click(); await saved(page);
  const box = (id = "M1") => page.getByLabel("Your answer to " + id), reopen = async () => { await go(page, "#page=guides"); await page.locator(".guide-row").filter({ hasText: "SYNTHETIC check guide" }).click(); };
  await box().click(); await page.keyboard.type("osm\u201Dosis draft"); expect(await may(page), "not yet").toBe(false); await expect.poll(() => may(page)).toBe(true); await expect(box(), "someone who stays can type on").toBeFocused(); await p.kill();
  page = await p.open(); await reopen(); await expect(box()).toHaveValue("osm\u201Dosis draft"); await expect(box("M2")).toHaveValue(""); const left = await dump(page); await p.close();
  page = await p.open(OLD); expect(changed(left, await dump(page)), "in the older version").toEqual([]); await capture(page, "SYNTHETIC there"); await saved(page); await p.close();
  page = await p.open(); await reopen(); await box().fill("osmosis"); await page.keyboard.press("Enter"); await expect(page.locator(".guide-check .feedback.good")).toHaveCount(1); await expect(box()).toHaveValue("osmosis"); await saved(page); await p.close();
  page = await p.open(); await reopen(); await expect(box()).toHaveValue(""); expect(JSON.stringify(await dump(page))).not.toContain("draft"); expect(Object.values(await dump(page)).filter((v) => /"part":"check"/.test(v)).length, "one answer recorded").toBe(1);
});
await check("a capture whose file is still being stored holds the quit, and is there afterwards", async (p) => {
  let page = await p.open(); await page.evaluate(() => { const real = crypto.subtle.digest.bind(crypto.subtle); Object.defineProperty(crypto.subtle, "digest", { value: async (...a) => { await new Promise((ok) => setTimeout(ok, 1500)); return real(...a); } }); });
  await page.getByRole("button", { name: "Quick capture", exact: true }).first().click(); const box = page.getByRole("dialog"); await box.locator("input[type=file]").first().setInputFiles({ name: "slow.txt", mimeType: "text/plain", buffer: Buffer.from("SYNTHETIC slow file") }); await expect(box.locator("input:not([type=file])").first()).toHaveValue("slow");
  await box.locator("input:not([type=file])").first().fill("SYNTHETIC slow capture"); await box.getByRole("button", { name: "Save capture" }).click(); await delay(200); expect(await may(page), "still storing the file").toBe(false); await expect.poll(() => may(page), { timeout: 20000 }).toBe(true); await p.kill();
  page = await p.open(); const all = JSON.stringify(await dump(page)); expect(all).toContain("SYNTHETIC slow capture"); expect(all).toContain("SYNTHETIC slow file");
});
await check("a restore that is closed while it's still at work brings nothing in, and pressing twice brings it in once", async (p) => {
  let page = await p.open(); const id = await firstSet(page); await go(page, `#page=editor&set=${encodeURIComponent(id)}`); await page.locator("article.edit-card").first().locator("input[type=file]").first().setInputFiles(png); await expect(page.locator("article.edit-card").first().locator("img")).toHaveCount(1); await capture(page, "SYNTHETIC from the file"); await saved(page); const file = join(p.dir, "b.lumen.zip"); await backUp(page, file);
  const q = new Profile(); try {
    const into = await q.open(); const before = await dump(into); await into.evaluate(() => { window.__slow = 2500; });
    const pick = async () => { await go(into, "#page=settings"); await into.getByLabel(/Open backup for validation/).setInputFiles(file); await into.getByRole("button", { name: "Restore validated backup" }).waitFor(); await into.evaluate(async () => { if (!window.__slow) return; const d = await new Promise((ok) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => ok(r.result); }), t = d.transaction("blobs", "readwrite"), s = t.objectStore("blobs"), end = performance.now() + window.__slow; const hold = () => { if (performance.now() < end) s.count().onsuccess = hold; }; hold(); t.oncomplete = () => d.close(); }); };
    await pick(); await into.getByRole("button", { name: "Restore validated backup" }).click(); await delay(150); expect(await may(into), "still at work").toBe(false); await expect(into.getByRole("dialog"), "not in yet").toHaveCount(1); await into.keyboard.press("Escape"); await expect(into.getByRole("dialog")).toHaveCount(0); await expect.poll(() => may(into), { timeout: 20000 }).toBe(true); await delay(500); expect(changed(before, await dump(into)).filter((k) => !k.startsWith("blobs/")), "nothing came in").toEqual([]);
    await into.evaluate(() => { window.__slow = 0; }); await pick(); await into.getByRole("button", { name: "Restore validated backup" }).evaluate((b) => { b.click(); b.click(); }); await expect(into.getByText(/Backup imported/)).toBeVisible({ timeout: 20000 }); await saved(into); expect(Object.values(await dump(into)).filter((v) => /"title":"SYNTHETIC from the file"/.test(v))).toHaveLength(1);
  } finally { await q.done(); }
});
await check("two copies that are the same, pictures included, open as one, and the older version opens that too", async (p) => {
  await seedV1(p, { ...libraries["one with pictures inside it"], notes: [note("n1")] }); let page = await p.open(OLD); await saved(page); const made = await dump(page); await p.close();
  page = await quiet(p); await page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning")), t = d.transaction("workspace", "readwrite"), s = t.objectStore("workspace"); s.put(7, "generation"); s.delete("movedTo"); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); }); const old = (await both(page))["lumen-learning/workspace/data"]; await p.close();
  page = await p.open(NEW); expect(changed(made, await dump(page))).toEqual([]); expect((await both(page))["lumen-learning/workspace/data"], "the old copy itself stays").toBe(old); await capture(page, "SYNTHETIC after"); await saved(page); const now = await dump(page); await p.close();
  page = await p.open(OLD); expect(changed(now, await dump(page))).toEqual([]); await capture(page, "SYNTHETIC there"); await saved(page); await p.close(); page = await p.open(NEW); expect(JSON.stringify(await dump(page))).toContain("SYNTHETIC there");
});
await check("going back after studying: answers this version marks differently open, back up and restore in the older version", async (p) => {
  await build({ entryPoints: ["src/assessment.ts"], bundle: true, format: "esm", platform: "node", outfile: "work/seed-assessment.mjs", logLevel: "silent" }); const A = await import(resolve("work/seed-assessment.mjs"));
  const source = { id: "s", kind: "Notes", title: "SYNTHETIC notes", location: "", author: "", missing: false, current: "r", revisions: [{ id: "r", text: "The passage.", original: "", name: "n.md", created: 0, modified: 0 }] }, asked = [["Hooke's law", "Hooke\u2019s law", true], ["5 mM", "5 mm", false], ["x = -2", "x = \u22122", true], ["osmosis", "osmosis", true]];
  const items = asked.map(([key], i) => ({ ...A.blankFor("fill-blank", { id: "s", revision: "r", title: "SYNTHETIC notes", excerpt: "The passage." }), id: "q" + i, prompt: `SYNTHETIC ${i} is ___`, explanation: "Because.", options: [{ id: "a", text: key, rationale: "" }], key: ["a"], meta: { status: "reviewed" } }));
  let w = A.saveCollection({ ...base, sources: [source] }, { id: "c", title: "SYNTHETIC typed", updated: 1, items }); w = A.startRun(w, w.questionCollections[0], "practice", w.questionCollections[0].items, 0, 5);
  await seedV1(p, w); let page = await p.open(OLD); await saved(page); await p.close(); page = await p.open(NEW); await go(page, "#page=quizzes"); if (!(await page.getByRole("button", { name: /^Resume SYNTHETIC typed/ }).count())) await page.getByRole("button", { name: "Practice quizzes" }).first().click(); await page.getByRole("button", { name: /^Resume SYNTHETIC typed/ }).first().click();
  for (const [i, [, typed, right]] of asked.entries()) { await expect(page.getByText(`SYNTHETIC ${i} is`).first()).toBeVisible(); const box = page.getByLabel("Your answer", { exact: true }); await box.fill(typed); await page.getByRole("button", { name: "Check answer", exact: true }).click(); await expect(page.getByText(right ? /✓ Correct|^Correct/ : /Not correct/).first()).toBeVisible(); await expect(box, "what was typed still shows").toHaveValue(typed); expect(await page.locator("main").innerText(), "no invisible character on the page").not.toContain("\u200B"); if (i < 3) await page.getByRole("button", { name: /^Next/ }).click(); }
  await saved(page); const now = await dump(page), marks = Object.values(now).flatMap((v) => { try { const x = JSON.parse(v); return x && typeof x === "object" && "runId" in x && "correct" in x ? [x.correct] : []; } catch { return []; } }); expect(marks.filter(Boolean)).toHaveLength(3); expect(marks).toHaveLength(4); const mine = join(p.dir, "studied.lumen.zip"), theirs = join(p.dir, "old.lumen.zip"); await backUp(page, mine); await p.close();
  page = await p.open(OLD); expect(changed(now, await dump(page)), "opens in place").toEqual([]); await backUp(page, theirs); await p.close();
  for (const [file, version] of [[mine, OLD], [theirs, OLD], [theirs, NEW]]) { const q = new Profile(); try { page = await q.open(version); await bringBack(page, file); const there = records(await dump(page)); for (const [k, v] of Object.entries(records(now))) expect(there[k], k).toBe(v); } finally { await q.done(); } }
});
console.log(`saving proof: ${passed} passed, ${failed} failed`);
server.close(); process.exit(failed ? 1 : 0);
