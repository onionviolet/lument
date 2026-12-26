// One study session as one story in Chrome: add a source and a picture, open a lesson that cites them, miss a question,
// read why, come back, half-type an answer, close at once, reopen, finish, return the next day, then do that day again
// in an empty profile from a backup. Real clicks and real closes; made-up data in throwaway profiles under work/.
// Run `npm run build` first. LUMEN_NEXT_DIST is the version under test (dist/). Port 5264, never 5173.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_DAY_PORT || 5264), origin = `http://127.0.0.1:${port}`, NEW = resolve(process.env.LUMEN_NEXT_DIST || "dist");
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
const backUp = async (page, to) => { await go(page, "#page=settings"); const wait = page.waitForEvent("download"); await page.getByRole("button", { name: "Download complete backup" }).first().click(); await (await wait).saveAs(to); await delay(500); };
const bringBack = async (page, from) => { await go(page, "#page=settings"); await page.getByLabel(/Open backup for validation/).setInputFiles(from); await page.getByRole("button", { name: "Restore validated backup" }).click(); await expect(page.getByText(/Backup imported/)).toBeVisible(); await saved(page); };
/** Closes the window the way a person does. Lumen may hold it while it saves; then they stay and try again. */
const closeWindow = async (page) => { let gone = false, asked = 0; page.on("close", () => { gone = true; }); page.on("dialog", async (d) => { asked++; await d.dismiss().catch(() => {}); }); for (let i = 0; i < 40 && !gone; i++) { await page.close({ runBeforeUnload: true }); await delay(250); } expect(gone, "the window closes").toBe(true); return asked; };
async function check(name, run) { try { await run(); passed++; console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "|", String(e.message).split("\n").slice(0, 4).join(" ").slice(0, 600)); throw e; } }


await build({ stdin: { contents: `export * from "./src/assessment"; export { backup, setExport } from "./src/storage"; export { blank } from "./src/model";`, resolveDir: ".", loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: "work/source-day-seed.mjs", logLevel: "silent" });
const A = await import(resolve("work/source-day-seed.mjs"));
const day = 86400000, passage = "SYNTHETIC osmosis is water moving across a membrane toward more solute.";
// The third question's passage crosses bold words, a link and a paragraph break, as real readings do.
const crossing = "SYNTHETIC turgor is **the push of water** on the [cell wall](https://example.com/wall) of a plant.\n\nSYNTHETIC it keeps a leaf firm.";
const text = "# SYNTHETIC reading\n\n" + Array.from({ length: 40 }, (_, i) => `SYNTHETIC filler paragraph ${i}.`).join("\n\n") + "\n\n" + passage + "\n\n" + Array.from({ length: 40 }, (_, i) => `SYNTHETIC later paragraph ${i}.`).join("\n\n") + "\n\n" + crossing + "\n\n" + Array.from({ length: 20 }, (_, i) => `SYNTHETIC last paragraph ${i}.`).join("\n\n") + "\n";
const objects = async (page) => Object.entries(await dump(page)).filter(([k]) => k.startsWith("objects/") || k.startsWith("history/")).map(([, v]) => JSON.parse(v));
const sources = async (page) => (await objects(page)).filter((x) => x?.revisions && x.current).map((x) => ({ id: x.id, revision: x.current, title: x.title, kind: x.kind }));
const answers = async (page) => (await objects(page)).filter((x) => x?.snapshot && x.response);
const asks = [["osmosis", "Water crosses a membrane by ___", 0], ["arrow", "In the picture, the ___ shows the direction", 1], ["turgor", "Pressure on a plant wall is ___", 0]];
const lesson = (found) => { const [words, picture] = found; return { id: "day", title: "SYNTHETIC lesson", updated: 0, items: asks.map(([key, prompt, at], i) => { const s = at ? picture : words; const q = { ...A.blankFor("fill-blank", { id: s.id, revision: s.revision, title: s.title, excerpt: at ? "Photo preserved." : i === 2 ? crossing : passage }), id: "d" + i, prompt: "SYNTHETIC " + prompt, explanation: "Because the source says so.", options: [{ id: "a", text: key, rationale: "" }], key: ["a"] }; return A.recordSourceReview({ ...q, meta: { keyOrigin: "agent" } }, "Synthetic reviewer", "2026-12-24", "Made-up check"); }) }; };
const at = (page, i) => expect(page.getByText("SYNTHETIC " + asks[i][1].split(" ___")[0]).first()).toBeVisible();
const typed = (page) => page.getByLabel("Your answer", { exact: true });
const answer = async (page, words) => { await typed(page).fill(words); await button(page, "Check answer").click(); };
const resume = async (page) => { await openSidebarPage(page, "Questions"); await page.getByRole("button", { name: /^Resume SYNTHETIC lesson/ }).first().click(); };
const readSource = (page) => page.getByRole("button", { name: /^Read source/ }).first();
const seesPassage = async (page) => { const cited = page.getByRole("region", { name: "Cited passage" }); await expect(cited).toBeVisible(); await expect(cited).toContainText(passage); await expect(cited).toContainText("This exact passage is present");
  // In a long reading the passage is far down the text. It has to be on screen there, with the way back in reach.
  const there = page.locator(".source-reader").getByRole("button", { name: passage }); await expect(there, "the passage, in the text").toBeInViewport({ ratio: 1 }); await expect(button(page, "Return to quiz"), "the way back").toBeInViewport({ ratio: 1 }); };
const seesCrossing = async (page) => { await button(page, "Return to quiz").waitFor(); await delay(900); const reader = page.locator(".source-reader"); for (const part of [reader.getByText("the push of water", { exact: true }), reader.getByRole("link", { name: "cell wall" }), reader.getByText("SYNTHETIC it keeps a leaf firm.")]) await expect(part, "every part of the passage").toBeInViewport({ ratio: 1 }); await expect(button(page, "Return to quiz")).toBeInViewport({ ratio: 1 }); expect(await page.evaluate(() => [...(CSS.highlights.get("cited-passage") ?? [])].map(String).join("|").replace(/\s+/g, " ")), "the whole passage is marked").toBe("SYNTHETIC turgor is the push of water on the cell wall of a plant. SYNTHETIC it keeps a leaf firm."); };
const seesPicture = async (page) => { await button(page, "Return to quiz").waitFor(); await delay(900); const img = page.locator("main img").first(); await expect(img).toBeInViewport(); await expect.poll(() => img.evaluate((x) => x.naturalWidth)).toBe(600); expect(await img.evaluate((x) => x.getBoundingClientRect().top), "the top of the picture is on screen").toBeGreaterThanOrEqual(0); await expect(button(page, "Return to quiz")).toBeInViewport({ ratio: 1 }); };
const shot = async (page, name) => { mkdirSync("work/source-day", { recursive: true }); await page.screenshot({ path: `work/source-day/${name}.png` }); };
/** Where the feedback sits in the window once the page has settled. A person who comes back should see it where they left it. */
const feedbackTop = async (page) => { await delay(700); return page.locator(".quiz-result").first().evaluate((x) => Math.round(x.getBoundingClientRect().top)); };
const total = 8;
const p = new Profile(), extra = [];
try {
  let page = await p.open(NEW), found;
  await check("a text and a picture are added as sources, and the picture shows", async () => {
    const png = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 600; c.height = 1400; const x = c.getContext("2d"); x.fillStyle = "#c33"; x.fillRect(50, 100, 450, 100); return c.toDataURL("image/png").split(",")[1]; }), "base64");
    for (const [name, mimeType, buffer] of [["synthetic-reading.md", "text/markdown", Buffer.from(text)], ["synthetic-picture.png", "image/png", png]]) {
      await go(page, "#page=home"); await button(page.locator("#main-content"), "Quick capture").click(); await page.getByLabel(/Attach a document or photo/).setInputFiles({ name, mimeType, buffer }); await expect(page.getByText(name).first()).toBeVisible(); await button(page, "Save capture").click(); await saved(page);
    }
    found = (await sources(page)).filter((s) => s.title.startsWith("synthetic-")).sort((a, b) => (a.kind === "Image") - (b.kind === "Image")); console.log("  sources:", found.map((s) => s.kind + " " + s.title).join(", ")); expect(found.map((s) => s.kind)).toEqual(["Markdown", "Image"]);
  });
  await check("a lesson that cites both opens", async () => {
    await page.goto(origin + "/"); await go(page, "#page=questions"); await page.getByText("Import questions and reviewed collections").click(); await page.getByLabel("Source-reviewed collection file", { exact: true }).setInputFiles({ name: "lesson.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(lesson(found))) });
    await button(page, "Save reviewed collection").click(); await page.getByRole("button", { name: /^Start practice \(3\)/ }).click(); await at(page, 0); await saved(page);
  });
  await check("a miss, a trip to the passage, and back to the same question with its answer", async () => {
    await answer(page, "diffusion"); await expect(page.getByText(/Not correct/).first()).toBeVisible(); const before = await feedbackTop(page); await shot(page, "1-missed"); await readSource(page).click(); await seesPassage(page); await delay(400); await shot(page, "2-source"); expect(await button(page, "Return to quiz").evaluate((b) => { const r = b.getBoundingClientRect(); return [...document.querySelectorAll("main button")].filter((x) => { const o = x.getBoundingClientRect(); return x !== b && o.left < r.right && o.right > r.left && o.top < r.bottom && o.bottom > r.top; }).map((x) => x.textContent); }), "nothing sits under the way back").toEqual([]); await button(page, "Return to quiz").click(); await at(page, 0); await expect(page.getByText(/Not correct/).first()).toBeVisible(); const back = await feedbackTop(page); await shot(page, "3-back"); console.log("  feedback from the top of the window: before the trip", before, "after", back); expect(Math.abs(back - before), "the feedback is where it was").toBeLessThan(100);
    await readSource(page).click(); await seesPassage(page); await page.goBack(); await at(page, 0); await expect(page.getByText(/Not correct/).first()).toBeVisible(); const again = await feedbackTop(page); console.log("  and with the browser's Back", again); expect(Math.abs(again - before), "the same with the browser's Back").toBeLessThan(100);
    await page.getByRole("button", { name: /^Next/ }).click(); await at(page, 1); await answer(page, "circle"); await readSource(page).click(); await seesPicture(page); await shot(page, "4-picture"); await button(page, "Return to quiz").click(); await at(page, 1); await expect(page.getByText(/Not correct/).first()).toBeVisible(); await saved(page);
  });
  await check("a half-typed answer and a close at once: the same question and the same words", async () => {
    await page.getByRole("button", { name: /^Next/ }).click(); await at(page, 2); await typed(page).click(); await page.keyboard.type("turg half", { delay: 15 }); await closeWindow(page); await p.close();
    page = await p.open(NEW); const straight = await page.getByText("SYNTHETIC Pressure").count(); console.log("  reopens at the question by itself:", !!straight); if (!straight) await resume(page); await at(page, 2); await expect(typed(page)).toHaveValue("turg half");
  });
  await check("a corrected mistaken miss gets its gap back, and no Undo is left that could take the answer away", async () => {
    // A set someone else sent, with an eight-day gap earned in sessions the file leaves out.
    const last = Date.now() - 20 * day, theirs = { ...A.blank(), sets: [{ id: "sent", title: "SYNTHETIC sent", description: "", favorite: false, archived: false, updated: 1, cards: [{ id: "i1", revision: 1, term: "SYNTHETIC front", definition: "SYNTHETIC back", alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner" }] }], reviews: [{ cardId: "i1", revision: 1, correct: 2, wrong: 1, known: 7, streak: 4, interval: 8, last, due: last + 8 * day }] };
    const file = join(p.dir, "sent.json"); (await import("node:fs")).writeFileSync(file, JSON.stringify(A.backup(A.setExport(theirs, theirs.sets[0])))); await bringBack(page, file);
    const row = async () => { const v = Object.entries(await dump(page)).find(([k, x]) => k.startsWith("reviews/") && JSON.parse(x).cardId === "i1")[1]; const { streak, interval, due, last, known, correct, wrong } = JSON.parse(v); return { streak, interval, gap: due - last, known, correct, wrong }; };
    const missed = { streak: 0, interval: 0, gap: 600000, known: 7, correct: 2, wrong: 2 }, right = { streak: 5, interval: 16, gap: 16 * day, known: 7, correct: 3, wrong: 1 };
    await go(page, "#page=set&set=sent"); await page.getByRole("button", { name: /^Write/ }).first().click(); await delay(500); await page.getByRole("button", { name: /^Start write/i }).click(); await page.locator("main form input, main textarea, main input[type=text]").first().fill("not it"); await page.getByRole("button", { name: /^(Check|Submit)/ }).first().click(); await expect(page.getByText("Try this again.")).toBeVisible(); await saved(page); expect(await row()).toEqual(missed);
    await button(page, "I was correct").click(); await expect(page.getByText("Manually accepted")).toBeVisible(); await saved(page); expect(await row()).toEqual(right); await shot(page, "5-corrected");
    // A correction is evidence, so it ends Undo (useWorkspace.ts). An Undo left from the import must not take the answer with it.
    await expect(undo(page)).toHaveCount(0); await page.reload(); await delay(700); expect(await row()).toEqual(right);
  });
  const nextDay = async (page, from) => {
    await go(page, "#page=home"); await shot(page, from + "-today"); const due = page.getByRole("button", { name: /^Review due questions \(3\)/ }).first(); await expect(due).toBeVisible(); await due.click();
    // All three are due; the two misses must be among them.
    const seen = []; for (let i = 0; i < 3; i++) { await expect(typed(page)).toBeVisible(); const n = (await Promise.all(asks.map((a) => page.getByText("SYNTHETIC " + a[1].split(" ___")[0]).count()))).findIndex(Boolean); seen.push(n); await answer(page, n === 0 ? "still wrong" : asks[n][0]); await expect(page.getByText(n === 0 ? /Not correct/ : /✓ Correct|^Correct/).first()).toBeVisible(); await readSource(page).click(); await [seesPassage, seesPicture, seesCrossing][n](page); await button(page, "Return to quiz").click(); await expect(page.getByText(n === 0 ? /Not correct/ : /✓ Correct|^Correct/).first()).toBeVisible(); if (i < 2) await page.getByRole("button", { name: /^Next/ }).click(); }
    console.log("  order of review:", seen.map((n) => asks[n][0]).join(", ")); expect([...seen].sort()).toEqual([0, 1, 2]); await saved(page);
  };
  const file = join(p.dir, "day.lumen.zip");
  await check("the lesson is finished", async () => { await resume(page); await at(page, 2); await answer(page, "turgor"); await expect(page.getByText(/✓ Correct|^Correct/).first()).toBeVisible(); await readSource(page).click(); await seesCrossing(page); await shot(page, "9-crossing"); await button(page, "Return to quiz").click(); await at(page, 2);
    // The same trip in a phone-width window.
    await page.setViewportSize({ width: 390, height: 844 }); await delay(500); const before = await feedbackTop(page); await readSource(page).click(); await delay(900); await shot(page, "10-phone"); await seesCrossing(page); const covered = await page.evaluate(() => { const bar = document.querySelector(".source-reading-controls").getBoundingClientRect(), from = [...CSS.highlights.get("cited-passage")][0].getBoundingClientRect(); return { barEnds: Math.round(bar.bottom), passageStarts: Math.round(from.top), pageWider: document.documentElement.scrollWidth - innerWidth }; }); console.log("  phone width:", JSON.stringify(covered)); expect(covered.passageStarts, "the bar doesn't cover the passage").toBeGreaterThanOrEqual(covered.barEnds); expect(covered.pageWider, "nothing runs off the side").toBeLessThanOrEqual(0);
    await button(page, "Return to quiz").click(); await at(page, 2); const back = await feedbackTop(page); console.log("  phone width, feedback before the trip", before, "after", back); await shot(page, "11-phone-back"); expect(Math.abs(back - before), "the feedback is where it was, on a phone").toBeLessThan(100); await page.setViewportSize({ width: 1280, height: 900 }); await delay(400); await page.getByRole("button", { name: /^Finish/ }).click(); await saved(page); expect((await answers(page)).map((a) => a.correct).sort()).toEqual([false, false, true]); await shot(page, "6-finished"); await backUp(page, file); await p.close(); });
  await check("the next day: what was missed is due, and each source link opens the right place", async () => { await p.open(NEW).then((x) => x.close()); await p.context.clock.install({ time: Date.now() + 26 * 3600000 }); page = await p.open(NEW); await nextDay(page, "7"); await p.close(); });
  await check("the backup, restored in an empty profile, gives the same next day", async () => { const q = new Profile(); extra.push(q); page = await q.open(NEW); await page.close(); await q.context.clock.install({ time: Date.now() + 26 * 3600000 }); page = await q.open(NEW); await bringBack(page, file); await nextDay(page, "8"); });
} catch (e) { if (!failed) { failed++; console.log("FAIL setting up |", String(e.message).slice(0, 600)); } }
finally { for (const x of [p, ...extra]) { if (failed) for (const o of x.context?.pages() ?? []) await o.screenshot({ path: "work/source-day/failed.png" }).catch(() => {}); await x.done().catch(() => {}); } server.close(); }
console.log(`source to next day proof: ${passed} of ${total} passed`); process.exit(failed ? 1 : 0);
