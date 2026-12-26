// Browser proof that finished work never disappears. Slow imports, pictures, edits, page changes,
// deletes and Undo run in a random order, and after every step the stored library must hold all
// that this script finished. Undo may remove only the last action it could belong to.
// Run `npm run build` first. Serves dist/ on port 5252 (override LUMEN_MIX_PORT; never 5173).
// LUMEN_SEED=n repeats one run; LUMEN_RUNS sets how many. Synthetic data only.
import { setTimeout as delay } from "node:timers/promises";
import { PNG, addDraft, addSource, check, draft, file, guideB, held, holdMedia, proof, questions, release, releaseMedia, stored, undo } from "./held-files.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const saved = async (page) => { await delay(320); await page.waitForFunction(() => /Saved on this device/.test(document.body.innerText), undefined, { timeout: 20000 }); };
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
// From another page, so a draft left open is closed first.
const toQuestions = async (page) => { await go(page, "#page=sets"); await delay(80); await questions(page); };
const setIds = (page) => page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), k = await wait(d.transaction("objects").objectStore("objects").getAllKeys()); d.close(); return k.filter((x) => x.startsWith("set:")).map((x) => x.slice(4)); });

async function run(page, seed, steps) {
  const next = random(seed), any = (list) => list[Math.floor(next() * list.length)], log = [];
  // What must be stored: mark -> the action that put it there. This list comes from the script's own steps.
  const kept = new Map(), waiting = new Map(), titles = new Map();
  let n = 0, guides = 0, last, guide = false, picture;
  const [setA, setB] = await setIds(page);
  const land = (name) => { const job = waiting.get(name); waiting.delete(name); kept.set(job.mark, name); if (job.undoable) last = job.mark; else last = undefined; };
  const ops = {
    // A question import adds to the library without an Undo of its own.
    async questions() { const id = `mix${++n}`, name = `slow-${id}.json`; await toQuestions(page); await addDraft(page, file(name, draft(id))); await held(page, name); waiting.set(name, { mark: `SYNTHETIC ${id} prompt`, undoable: false }); },
    // Each import gets a new file name: a name that was let go once isn't held again.
    async guide() { if (guide) return "skip"; guide = true; const name = `slow-guide${++guides}.sheet.json`; await openSidebarPage(page, "Study guides"); await page.getByLabel("Guide file", { exact: true }).setInputFiles(file(name, guideB)); await page.getByRole("button", { name: "Import study guide", exact: true }).click(); await held(page, name); waiting.set(name, { mark: `"sheet":{`, undoable: true }); },
    // Leaving Sources cancels a read, so this one is finished before moving on.
    async source() { if (picture) return "skip"; const name = `slow-src${++n}.txt`; await addSource(page, name); await held(page, name); if (next() < 0.5) await capture(); waiting.set(name, { mark: `SYNTHETIC text of ${name}`, undoable: true }); await release(page, name); await page.getByRole("heading", { name: name.replace(".txt", "") }).first().waitFor(); land(name); },
    async picture() { if (picture) return "skip"; const id = `pic${++n}`; await toQuestions(page); await addDraft(page, file(`${id}.json`, draft(id))); await saved(page); kept.set(`${id}:1`, "draft"); last = undefined; await page.getByRole("button", { name: new RegExp(`^Review SYNTHETIC ${id}`) }).click(); await holdMedia(page); await page.getByLabel("Question image file").first().setInputFiles({ name: "p.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") }); await delay(80); picture = id; const text = `SYNTHETIC reworded ${id}`; await page.locator("article.panel textarea").first().fill(text); kept.set(text, "prompt"); if (next() < 0.5) { await go(page, "#page=sets"); await delay(100); } },
    async edit() { const id = any([setA, setB]), text = `SYNTHETIC title ${++n}.`; await go(page, `#page=editor&set=${id}`); const box = page.locator(".title-input"); if (!await box.waitFor({ timeout: 1500 }).then(() => true, () => false)) return "skip"; await box.fill(text); if (titles.has(id)) kept.delete(titles.get(id)); titles.set(id, text); kept.set(text, "edit"); last = text; },
    async theme() { await page.getByRole("button", { name: "Toggle theme" }).click(); last = "theme"; },
    async capture() { await capture(); },
    async page() { await go(page, any(["#page=sets", "#page=stats", "#page=courses", "#page=trash", "#page=home"])); await delay(80); },
    async land() { if (picture && next() < 0.5) { await releaseMedia(page); picture = undefined; await delay(120); last = undefined; return "picture"; } const name = any([...waiting.keys()]); if (!name) return "skip"; await release(page, name); await delay(60); land(name); return name; },
    async undo() {
      if (!await undo(page).isVisible().catch(() => false)) return "none";
      await undo(page).click(); await saved(page); const all = await stored(page);
      // Only the last undoable action may go. A title goes back to the one before it, which this list no longer holds.
      for (const mark of [...kept.keys()]) if (!all.includes(mark)) { if (mark !== last) throw new Error(`Undo removed "${mark}", but the last action was "${last}"`); kept.delete(mark); if (mark === `"sheet":{`) guide = false; for (const [id, text] of titles) if (text === mark) titles.delete(id); }
      last = undefined;
    },
  };
  async function capture() { const text = `SYNTHETIC thought ${++n}.`; await page.getByRole("button", { name: "Quick capture", exact: true }).first().click(); const box = page.getByRole("dialog"); await box.locator("input:not([type=file])").first().fill(`note ${n}`); await box.locator("textarea").first().fill(text); await page.getByRole("button", { name: "Save capture", exact: true }).click(); await box.waitFor({ state: "detached" }); kept.set(text, "note"); }
  const names = ["questions", "guide", "source", "picture", "edit", "edit", "theme", "capture", "capture", "page", "land", "land", "land", "undo", "undo"];
  const lost = async () => { await saved(page); const all = await stored(page), gone = [...kept.keys()].filter((mark) => !all.includes(mark)); if (gone.length) throw new Error(`gone: ${gone.join(" | ")}`); };
  try {
    for (let i = 0; i < steps; i++) { const op = any(names); log.push(op); const said = await ops[op](); if (said) log[log.length - 1] += `(${said})`; if (op === "undo" || next() < 0.4) await lost(); }
    for (const name of [...waiting.keys()]) { await release(page, name); await delay(60); land(name); }
    await releaseMedia(page); await delay(300); await lost();
  } catch (e) { throw new Error(`seed ${seed}: ${e.message.split("\n")[0]} after ${log.join(" > ")}`); }
}

const first = Number(process.env.LUMEN_SEED || Math.floor(Math.random() * 1e6)), runs = process.env.LUMEN_SEED ? 1 : Number(process.env.LUMEN_RUNS || 12);
console.log(`Seeds ${first} to ${first + runs - 1}. Repeat one with LUMEN_SEED=n.`);
await proof("mixed-work", Number(process.env.LUMEN_MIX_PORT || 5252), async () => {
  for (let seed = first; seed < first + runs; seed++) await check(`seed ${seed}: every finished piece of work is still there`, (page) => run(page, seed, 26));
});
