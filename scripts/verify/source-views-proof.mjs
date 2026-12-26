// The trip from a missed question to its source and back, in a long PDF and in the Chinese reading aid, with a reload
// halfway and a quote that appears twice. Chrome, made-up data, throwaway profile. Run `npm run build` first.
// LUMEN_NEXT_DIST is the version under test (dist/). LUMEN_ONLY=pdf or chinese runs one view. Port 5265, never 5173.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { pdf } from "./pdf-fixture.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_VIEWS_PORT || 5265), origin = `http://127.0.0.1:${port}`, NEW = resolve(process.env.LUMEN_NEXT_DIST || "dist"), only = process.env.LUMEN_ONLY;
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
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await delay(250); };
const saved = async (page) => { await delay(400); await page.waitForFunction(() => /Saved on this device/.test(document.body.innerText), undefined, { timeout: 60000 }); };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const undo = (page) => button(page, "Undo last change");
async function check(name, run) { try { await run(); passed++; console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "|", String(e.message).split("\n").slice(0, 4).join(" ").slice(0, 600)); throw e; } }


await build({ stdin: { contents: `export * from "./src/assessment"; export { backup, setExport } from "./src/storage"; export { blank } from "./src/model";`, resolveDir: ".", loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: "work/source-views-seed.mjs", logLevel: "silent" });
const A = await import(resolve("work/source-views-seed.mjs"));
const lines = (page, extra = {}) => Array.from({ length: 34 }, (_, i) => extra[i] ?? `SYNTHETIC page ${page} line ${i} of plain filler text.`).join(") Tj 0 -19 Td (");
const quote = "SYNTHETIC valves keep blood moving one way.", twice = "SYNTHETIC the pulse is felt at the wrist.";
const pages = Array.from({ length: 18 }, (_, i) => lines(i + 1, i === 4 ? { 2: quote } : i === 13 ? { 30: quote } : i === 15 ? { 24: twice, 31: twice } : {}));
const crossing = "学而时习之，**不亦说乎**？", again = "温故而知新，可以为师矣。", filler = (n) => Array.from({ length: n }, (_, i) => `这是第${i}段练习文字，没有别的意思。`).join("\n\n");
const chinese = `# 练习\n\n${filler(20)}\n\n${again}\n\n${filler(20)}\n\n子曰：${crossing}有朋自远方来。\n\n${filler(30)}\n\n${again}\n\n${filler(10)}\n`;
const asks = [["valves", "Blood moves one way because of", quote, 14], ["wrist", "The pulse is felt at the", twice, 16], ["学习", "Fill in the first saying", crossing], ["温故", "Fill in the second saying", again]];
const sources = async (page) => Object.entries(await dump(page)).filter(([k]) => k.startsWith("objects/")).map(([, v]) => JSON.parse(v)).filter((x) => x?.revisions && x.title?.startsWith("synthetic-"));
const at = (page, i) => expect(page.getByText("SYNTHETIC " + asks[i][1]).first()).toBeVisible();
const typed = (page) => page.getByLabel("Your answer", { exact: true }), readSource = (page) => page.getByRole("button", { name: /^Read source/ }).first();
const shot = async (page, name) => { mkdirSync("work/source-views", { recursive: true }); await page.screenshot({ path: `work/source-views/${name}.png` }); };
/** The marked passage in the text: what it says, and whether all of it is on screen below the bar. */
const passage = async (page, want) => { await delay(1200); return page.evaluate((want) => { const plain = (x) => x.replace(/[*\s]/g, ""); const mark = [...document.querySelectorAll(".source-reader .reading-mark > button")].find((b) => plain(b.textContent) === plain(want)) ?? [...(CSS.highlights.get("cited-passage") ?? [])][0]; if (!mark) return "not marked"; const says = plain(mark.textContent ?? mark.toString()), box = mark.getBoundingClientRect(), bar = document.querySelector(".source-reading-controls").getBoundingClientRect(); return { says: says === plain(want), ...(says === plain(want) ? {} : { marked: says }), onScreen: box.height > 0 && box.top >= bar.bottom - 1 && box.bottom <= innerHeight, top: Math.round(box.top) }; }, want); };
const seen = async (page, want, what) => { const p = await passage(page, want); console.log(`  ${what}:`, JSON.stringify(p)); expect(p, what).toMatchObject({ says: true, onScreen: true }); await expect(button(page, "Return to quiz"), what + ", the way back").toBeInViewport({ ratio: 1 }); };
/** No certain place: the source opens at the quote, as it did before, and doesn't pick one of the two. */
const atQuote = async (page, what) => { await delay(1200); const cited = page.getByRole("region", { name: "Cited passage" }); await expect(cited, what).toBeInViewport({ ratio: 1 }); expect(await page.evaluate(() => CSS.highlights.get("cited-passage")?.size ?? 0), what).toBe(0); };
const top = async (page) => { await delay(700); return page.locator(".quiz-result").first().evaluate((x) => Math.round(x.getBoundingClientRect().top)); };
const miss = async (page, i) => { await at(page, i); await typed(page).fill("SYNTHETIC wrong"); await button(page, "Check answer").click(); await expect(page.getByText(/Not correct/).first()).toBeVisible(); return top(page); };
const back = async (page, i, before, what) => { await button(page, "Return to quiz").click(); await at(page, i); await expect(page.getByText(/Not correct/).first()).toBeVisible(); await expect(page.locator(".quiz-result")).toContainText("SYNTHETIC wrong"); await expect(typed(page)).toHaveValue("SYNTHETIC wrong"); const now = await top(page); console.log(`  ${what}: feedback before`, before, "after", now); expect(Math.abs(now - before), what).toBeLessThan(100); };
const next = (page) => page.getByRole("button", { name: /^Next/ }).click();
const aid = async (page) => { await button(page, "Chinese reading aid").click(); await page.locator(".chinese-reader .chinese-word").first().waitFor(); };
const onPage = (page, n) => expect(page.locator(".source-reader").getByRole("heading", { name: `Page ${n}`, exact: true })).toHaveCount(1);
const parts = { pdf: [
  ["PDF: the source opens on page 14 with the passage on screen, though page 5 has the same words", async (page) => { const before = await miss(page, 0); await readSource(page).click(); await onPage(page, 14); await seen(page, quote, "PDF passage"); await shot(page, "pdf"); await back(page, 0, before, "PDF return"); }],
  ["PDF: a reload halfway keeps the page, the passage and the way back", async (page) => { const before = await top(page); await readSource(page).click(); await onPage(page, 14); await saved(page); await page.reload(); await onPage(page, 14); await seen(page, quote, "PDF after a reload"); await back(page, 0, before, "PDF return after a reload"); }],
  ["PDF: a quote twice on its page opens at the quote and picks neither", async (page) => { await next(page); const before = await miss(page, 1); await readSource(page).click(); await onPage(page, 16); await atQuote(page, "PDF, twice"); await shot(page, "pdf-twice"); await back(page, 1, before, "PDF return, twice"); }],
], chinese: [
  ["Chinese: the passage is on screen, and still is with the reading aid on", async (page) => { const before = await miss(page, 2); await readSource(page).click(); await seen(page, crossing, "Chinese passage"); await aid(page); await seen(page, crossing, "with the reading aid"); await shot(page, "chinese"); await button(page, "Close Chinese reading aid").click(); await seen(page, crossing, "with the aid closed again"); await back(page, 2, before, "Chinese return"); }],
  ["Chinese: a reload halfway keeps the passage and the way back", async (page) => { const before = await top(page); await readSource(page).click(); await aid(page); await saved(page); await page.reload(); await seen(page, crossing, "Chinese after a reload"); await back(page, 2, before, "Chinese return after a reload"); }],
  ["Chinese: a quote that appears twice opens at the quote and picks neither, with the aid too", async (page) => { await next(page); const before = await miss(page, 3); await readSource(page).click(); await atQuote(page, "Chinese, twice"); await aid(page); await delay(800); expect(await page.evaluate(() => CSS.highlights.get("cited-passage")?.size ?? 0)).toBe(0); await back(page, 3, before, "Chinese return, twice"); }],
] };
const p = new Profile(); let total = 0;
try {
  let page = await p.open(NEW);
  for (const [name, mimeType, buffer] of [["synthetic-book.pdf", "application/pdf", pdf(pages)], ["synthetic-chinese.md", "text/markdown", Buffer.from(chinese)]]) { await go(page, "#page=home"); await button(page.locator("#main-content"), "Quick capture").click(); await page.getByLabel(/Attach a document or photo/).setInputFiles({ name, mimeType, buffer }); await expect(page.getByText(name).first()).toBeVisible(); await button(page, "Save capture").click(); await saved(page); }
  const all = await sources(page), book = all.find((s) => s.title === "synthetic-book"), words = all.find((s) => s.title === "synthetic-chinese"); console.log("  the PDF has", book.revisions[0].extraction.pages.length, "pages");
  const lesson = { id: "views", title: "SYNTHETIC lesson", updated: 0, items: asks.map(([key, prompt, excerpt, at], i) => { const s = at ? book : words; const q = { ...A.blankFor("fill-blank", { id: s.id, revision: s.current, title: s.title, excerpt, ...(at ? { page: at } : {}) }), id: "v" + i, prompt: `SYNTHETIC ${prompt} ___`, explanation: "Because the source says so.", options: [{ id: "a", text: key, rationale: "" }], key: ["a"] }; return A.recordSourceReview({ ...q, meta: { keyOrigin: "agent" } }, "Synthetic reviewer", "2026-12-24", "Made-up check"); }) };
  await go(page, "#page=questions"); await page.getByText("Import questions and reviewed collections").click(); await page.getByLabel("Source-reviewed collection file", { exact: true }).setInputFiles({ name: "lesson.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(lesson)) }); await button(page, "Save reviewed collection").click(); await page.getByRole("button", { name: /^Start practice \(4\)/ }).click(); await at(page, 0); await saved(page);
  const runs = Object.entries(parts).filter(([view]) => !only || view === only); total = runs.reduce((n, [, c]) => n + c.length, 0);
  for (const [view, checks] of runs) { if (view === "chinese") for (let i = only ? 0 : 1; i < 2; i++) await next(page); for (const [name, run] of checks) await check(name, () => run(page)).catch(async (e) => { await shot(page, "failed-" + failed); if (!process.env.LUMEN_KEEP_GOING) throw e; const i = parts.pdf.some(([n]) => n === name) ? (name.includes("twice") ? 1 : 0) : name.includes("twice") ? 3 : 2; if (await button(page, "Return to quiz").count()) await button(page, "Return to quiz").click(); await at(page, i); }); }
} catch (e) { if (!failed) { failed++; console.log("FAIL setting up |", String(e.message).slice(0, 600)); } }
finally { await p.done().catch(() => {}); server.close(); }
console.log(`source views proof: ${passed} of ${total} passed`); process.exit(failed ? 1 : 0);
