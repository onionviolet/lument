// The assigned pages card and the row that takes over from it while a course reading scrolls: the page picker can always be
// reached, by mouse, keyboard and on a phone. Chrome, made-up data, throwaway profile. Run `npm run build` first. Port 5268, never 5173.
// LUMEN_SHOTS=folder also takes the same six pictures each time, so that two builds can be compared.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { pdf } from "./pdf-fixture.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_CARD_PORT || 5268), origin = `http://127.0.0.1:${port}`, NEW = resolve(process.env.LUMEN_NEXT_DIST || "dist");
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

await build({ stdin: { contents: `export * from "./src/assessment"; export { backup } from "./src/storage"; export { blank } from "./src/model";`, resolveDir: ".", loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: "work/assigned-card-seed.mjs", logLevel: "silent" });
const A = await import(resolve("work/assigned-card-seed.mjs"));
const lines = (page) => Array.from({ length: 34 }, (_, i) => `SYNTHETIC page ${page} line ${i} of plain filler text.`).join(") Tj 0 -19 Td (");
const book = pdf(Array.from({ length: 12 }, (_, i) => lines(i + 1)));
const shots = process.env.LUMEN_SHOTS && resolve(process.env.LUMEN_SHOTS); if (shots) mkdirSync(shots, { recursive: true });
const sources = async (page) => Object.entries(await dump(page)).filter(([k]) => k.startsWith("objects/")).map(([, v]) => JSON.parse(v)).filter((x) => x?.revisions && x.title?.startsWith("synthetic-"));
const sizes = { desktop: [1280, 900], "940": [940, 900], phone: [390, 844] };
const first = new Profile(), p = new Profile(); let page, bookId; const total = 10;
const fails = async (name, run) => { try { await check(name, run); } catch { mkdirSync("work/assigned-card", { recursive: true }); await page.screenshot({ path: `work/assigned-card/failed-${failed}.png` }); } };
const card = () => page.locator(".reader-assignment-bar"), picker = () => page.getByLabel("PDF page", { exact: true }), next = () => page.getByRole("button", { name: "Next page", exact: true });
const marks = () => page.getByRole("checkbox", { name: "Mark assignment read" });
const openReading = async (title) => { await page.evaluate(() => scrollTo(0, 0)); await go(page, "#page=courses&course=course-card"); await page.getByRole("tab", { name: "Readings", exact: true }).or(button(page, "Readings")).first().click(); await button(page, title).first().click(); await expect(card()).toBeVisible(); await page.locator(".pdf-original .page .textLayer span").first().waitFor({ state: "attached" }); await delay(900); };
/** Scrolls so that the card has gone past the top by this much, and says what is on screen there. */
const past = async (by) => { await page.evaluate((by) => { const c = document.querySelector(".reader-assignment-bar"); c.style.position = "static"; const at = c.getBoundingClientRect().bottom + scrollY + by; c.style.position = ""; scrollTo(0, Math.min(at, document.documentElement.scrollHeight - innerHeight)); }, by); await delay(350); };
/** Whether a click in the middle of this control would reach it. */
const reachable = (locator) => locator.evaluate((x) => { const b = x.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.width > 0 && !!hit && (x === hit || x.contains(hit) || !!hit.closest("label")?.contains(x)); });
/** Anything in the row that sticks out of it or runs into its neighbour, also with a three-figure number of pages. */
const cut = () => page.evaluate(() => { const bar = document.querySelector(".source-reading-controls"), left = bar.querySelector(".pages-left"), number = left.firstChild, text = number.nodeValue, bad = [], out = bar.getBoundingClientRect(); for (const n of [text, "12", "128"]) { number.nodeValue = n; const boxes = [...bar.children].map((x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect(); }).filter((b) => b.width); boxes.forEach((b, i) => { if (b.top < out.top || b.bottom > out.bottom || b.right > out.right + 1 || i && b.left < boxes[i - 1].right + 4) bad.push(n + " " + i); }); } number.nodeValue = text; return bad; });
const set = async (name) => { await page.setViewportSize({ width: sizes[name][0], height: sizes[name][1] }); await delay(500); };
try {
  page = await first.open(NEW); await go(page, "#page=home"); await button(page.locator("#main-content"), "Quick capture").click(); await page.getByLabel(/Attach a document or photo/).setInputFiles({ name: "synthetic-book.pdf", mimeType: "application/pdf", buffer: book }); await expect(page.getByText("synthetic-book.pdf").first()).toBeVisible(); await button(page, "Save capture").click(); await saved(page);
  const all = (await sources(page)).map((s) => ({ ...s, revisions: s.revisions.map((r) => ({ ...r, original: `data:application/pdf;base64,${book.toString("base64")}` })) })); await first.close(); page = await p.open(NEW); bookId = all[0].id;
  const item = (title, scope) => ({ kind: "source", target: bookId, title, scope }), course = { id: "course-card", title: "SYNTHETIC course", subject: "", description: "", objectives: [], readingSchedule: [{ id: "one", date: "2026-12-28", topic: "SYNTHETIC one part", items: [item("one part", "PDF pp. 2-6")] }, { id: "two", date: "2026-12-29", topic: "SYNTHETIC two parts, with a topic as long as a teacher might write it in a syllabus", items: [item("two parts", "PDF pp. 2-4, 8-9")] }] };
  const file = join(p.dir, "course.json"); (await import("node:fs")).writeFileSync(file, JSON.stringify(A.backup({ ...A.blank(), sources: all, courses: [course] })));
  await go(page, "#page=settings"); await page.getByLabel(/Open backup for validation/).setInputFiles(file); await page.getByRole("button", { name: "Restore validated backup" }).click(); await expect(page.getByText(/Backup imported/)).toBeVisible(); await saved(page);
  if (shots) { for (const theme of ["light", "dark"]) { for (const name of Object.keys(sizes)) { await set(name); await openReading("one part"); await page.screenshot({ path: join(shots, `${name}-${theme}-top.png`) }); await past(90); await page.screenshot({ path: join(shots, `${name}-${theme}-scrolled.png`) }); } await set("desktop"); await page.evaluate(() => scrollTo(0, 0)); await button(page, "Toggle theme").first().click(); await delay(500); } await saved(page); }
  for (const name of Object.keys(sizes)) await fails(`${name}: at any scroll position the page picker can be clicked, in one slim row with the pages left and Mark assignment read`, async () => {
    await set(name); await openReading("one part"); await page.keyboard.press("End"); await delay(400); expect(await reachable(picker()), "picker after End").toBe(true); await expect(page.locator(".source-reading-controls")).toContainText("5 pages left"); await page.evaluate(() => scrollTo(0, 0)); await delay(400); expect(await picker().evaluate((x) => { const b = x.getBoundingClientRect(); return b.top + b.height / 2 >= innerHeight; }) || await reachable(picker()), "at the top").toBe(true);
    for (const by of [5, 40, 90, 200, 5000]) { await past(by); const bar = await page.locator(".source-reading-controls").boundingBox(); expect(await reachable(picker()), `picker ${by} past the card`).toBe(true); expect(bar.y, "row at the top").toBeLessThan(12); expect(bar.height, `row height ${by} past the card`).toBeLessThanOrEqual(64); await expect(page.locator(".source-reading-controls")).toContainText("5 pages left"); expect(await reachable(marks().last()), "Mark assignment read").toBe(true); expect(await cut(), "words cut off or touching, up to 128 pages").toEqual([]); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll").toBe(true); });
  await fails("smaller phones and 400% zoom (375, 360 and 320 wide): the row fits, nothing is cut off and the page doesn't scroll sideways", async () => { for (const width of [375, 360, 320]) { await page.setViewportSize({ width, height: 700 }); await openReading("one part"); await past(200); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `sideways at ${width}`).toBeLessThanOrEqual(0); expect(await cut(), `cut off at ${width}`).toEqual([]); for (const [what, x] of [["picker", picker()], ["Next page", next()], ["Mark assignment read", marks().last()]]) expect(await reachable(x), `${what} at ${width}`).toBe(true); } });
  await set("desktop");
  await fails("the reading doesn't jump when the row takes over, scrolling down or up, on a phone too", async () => { for (const name of ["phone", "desktop"]) { await set(name); await openReading("one part"); const at = () => page.evaluate(() => Math.round(document.querySelector(".reading-layout").getBoundingClientRect().top + scrollY)); const start = await at(); for (const by of [-60, 5, 200, 5, -60]) { await past(by); expect(await at(), `${name} ${by}`).toBe(start); } } });
  await fails("keyboard: Next page turns the page, keeps focus and place, and the pages left follow; Tab never lands under the row", async () => { await openReading("one part"); await past(90); const y = await page.evaluate(() => scrollY); await next().focus(); await page.keyboard.press("Enter"); await delay(500); await expect(picker()).toHaveValue("3"); expect(await next().evaluate((x) => x === document.activeElement)).toBe(true); expect(Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(4); await expect(page.locator(".source-reading-controls")).toContainText("4 pages left");
    for (let i = 0; i < 8; i++) { await page.keyboard.press(i < 4 ? "Tab" : "Shift+Tab"); await delay(120); expect(await page.evaluate(() => { const x = document.activeElement, b = x.getBoundingClientRect(), hit = document.elementFromPoint(b.left + Math.min(b.width / 2, 40), Math.max(b.top + Math.min(b.height / 2, 20), 1)); return x === document.body || b.height > innerHeight / 2 || !!hit && (x === hit || x.contains(hit) || !!hit.closest("label")?.contains(x)); }), "focus " + i).toBe(true); } });
  await fails("a control that has the focus stays when the row takes over", async () => { await openReading("one part"); const notes = page.getByRole("button", { name: /^(Hide|Show) notes/ }); await notes.focus(); await past(90); expect(await notes.evaluate((x) => x === document.activeElement && x.getBoundingClientRect().height > 0)).toBe(true); });
  await fails("Mark assignment read in the row and in the card are one and the same", async () => { await openReading("one part"); await past(90); await marks().last().check(); await saved(page); await page.evaluate(() => scrollTo(0, 0)); await delay(300); await expect(card().getByRole("checkbox")).toBeChecked(); await card().getByRole("checkbox").uncheck(); await saved(page); });
  await fails("no button where there is no next section; where there is one, using it up keeps the focus on the card", async () => { await openReading("one part"); await expect(page.getByText("No next assigned section")).toHaveCount(0); await openReading("two parts"); const more = page.getByRole("button", { name: "Next assigned section" }); await more.focus(); await page.keyboard.press("Enter"); await delay(400); await expect(picker()).toHaveValue("8"); await expect(more).toHaveCount(0); expect(await card().evaluate((x) => x.contains(document.activeElement))).toBe(true); await page.keyboard.press("Enter"); await delay(200); await expect(picker()).toHaveValue("8"); });
  await fails("Focus view keeps the whole bar, with Exit focus in reach", async () => { await openReading("one part"); await button(page, "Focus view").click(); await delay(400); await page.evaluate(() => scrollTo(0, 500)); await delay(300); expect(await reachable(button(page, "Exit focus"))).toBe(true); await button(page, "Exit focus").click(); await page.evaluate(() => scrollTo(0, 0)); });
} catch (e) { failed++; console.log("FAIL setting up |", String(e.message).slice(0, 900)); mkdirSync("work/assigned-card", { recursive: true }); await page?.screenshot({ path: "work/assigned-card/setup.png" }).catch(() => {}); }
finally { await first.done().catch(() => {}); await p.done().catch(() => {}); server.close(); }
console.log(`assigned card proof: ${passed} of ${total} passed`); process.exit(failed ? 1 : 0);
