// Counts the confirmed ways to lose work, one test per way. The list was fixed on December 24, 2026, before the
// saving redesign was built, so every version is measured with the same tests. Don't edit a case to make it pass.
// LOST means the test looked on disk and the work was gone. COULDN'T RUN is never counted as a loss.
// Run `npm run build` first. Serves dist/ on port 5256 (LUMEN_COUNT_PORT; never 5173). Synthetic data only.
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { deflateSync, crc32 } from "node:zlib";
import { build } from "esbuild";
import { expect } from "@playwright/test";
import { PNG, addBank, addDraft, addGuide, addSource, bank, check, draft, editTitle, file, firstSet, guideB, guideTitle, held, holdMedia, later, mediaHeld, pick, proof, questions, release, releaseMedia, reviewed, settled, stored, titleB, undo } from "./held-files.mjs";

const titles = (page, kind) => page.evaluate(async (prefix) => {
  const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), s = d.transaction("objects").objectStore("objects");
  const [keys, all] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); d.close();
  return keys.map((k, i) => k.startsWith(prefix + ":") && (all[i].item?.title ?? all[i].title ?? all[i].revisions?.at(-1)?.sheet?.title ?? "?")).filter(Boolean);
}, kind);
const guides = async (page) => (await titles(page, "guide")).join();
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const beside = (page) => page.locator(".notice[role=status]").getByRole("button", { name: "Undo", exact: true });
const confirm = async (page, name) => { await page.getByRole("dialog").getByRole("button", { name, exact: true }).click(); };
/** Moves the first set to Recently deleted and returns its title. */
const trashSet = async (page) => { await firstSet(page); const id = await page.evaluate(() => window.__set); await go(page, `#page=set&set=${id}`); const before = await titles(page, "set"); await page.getByRole("button", { name: "Delete set", exact: true }).click(); await confirm(page, "Delete set"); await settled(page); const after = await titles(page, "set"); const [gone] = before.filter((x) => !after.includes(x)); expect(await titles(page, "trash")).toEqual([gone]); return gone; };
const purge = async (page) => { await go(page, "#page=trash"); await page.getByRole("button", { name: "Delete now", exact: true }).first().click(); await confirm(page, "Delete now"); await expect(page.getByText(/^Deleted “/)).toBeVisible(); };
const capture = async (page) => { await page.getByRole("button", { name: "Quick capture", exact: true }).click(); await page.getByRole("dialog").locator("input:not([type=file])").first().fill("SYNTHETIC capture"); await page.getByRole("dialog").locator("textarea").first().fill("SYNTHETIC captured thought"); await page.getByRole("button", { name: "Save capture", exact: true }).click(); await settled(page); expect(await titles(page, "note")).toContain("SYNTHETIC capture"); };
// One-dot pictures in different colors, so each has its own fingerprint.
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
const picture = (r, g, b) => { const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), buffer = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.from([0, r, g, b]))), chunk("IEND", Buffer.alloc(0))]); return { file: { name: `${r}-${g}-${b}.png`, mimeType: "image/png", buffer }, hash: createHash("sha256").update(buffer).digest("hex") }; };
const red = picture(255, 0, 0), blue = picture(0, 0, 255);
const objects = (page, prefix, store = "objects") => page.evaluate(async ([p, from]) => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), s = d.transaction(from).objectStore(from), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); d.close(); return v.filter((_, i) => k[i].startsWith(p + ":")); }, [prefix, store]);
/** Lets one waiting picture finish: 0 is the first one picked. */
const finish = (page, i) => page.evaluate((n) => { window.__holdMedia = false; window.__media[n](); }, i);

const answerGuide = JSON.stringify({ schema: "lumen-study-sheet-2", id: "synthetic-short-answer", title: "SYNTHETIC short answer guide", source: { label: "SYNTHETIC source" }, styles: [{ id: "s1", name: "Short answers", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [{ id: "M1", style: "s1", prompt: "SYNTHETIC explain.", steps: ["Define it.", "Name the case."], teach: "Say what it is.", ref: { label: "M1" }, modelAnswer: { text: "SYNTHETIC model answer.", checklist: ["Names it", "Cites a case"] } }] });
const flashcards = async (page) => { await firstSet(page); await go(page, "#page=set&set=" + await page.evaluate(() => window.__set)); await page.getByRole("button", { name: /Flashcards/ }).first().click(); await page.getByRole("button", { name: "Start flashcards", exact: true }).click(); await page.locator("button.flashcard").waitFor(); };
const answers = async (page) => (await objects(page, "session", "history")).flatMap((x) => x.attempts).length;
const png = { name: "p.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") };
const openDraft = async (page) => { await questions(page); await addDraft(page, file("q.json", draft("qqq"))); await settled(page); await page.getByRole("button", { name: /^Review SYNTHETIC qqq/ }).click(); await holdMedia(page); await page.getByLabel("Question image file").first().setInputFiles(png); await mediaHeld(page); };
const seedAI = async (page) => {
    await page.evaluate(async () => {
      const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), t = d.transaction(["objects", "meta"], "readwrite");
      const q = (n) => ({ prompt: "SYNTHETIC " + n, format: "single-choice", options: [{ id: "a", text: "One", rationale: "" }, { id: "b", text: "Two", rationale: "" }], key: ["a"], rule: "exact-set-v1", explanation: "", hints: [], sourceId: "" }), body = JSON.stringify({ title: "SYNTHETIC AI draft", items: [q("A"), q("B")] });
      t.objectStore("objects").put({ id: "art1", title: "SYNTHETIC AI draft", body, original: body, action: "assessment", status: "generated", created: 1, updated: 1, provider: { id: "p", name: "p", model: "m", adapter: "ollama", locality: "device" }, context: [], request: "", versions: [], targetIds: [] }, "artifact:art1"); t.objectStore("meta").put(["art1"], "order:artifacts"); await new Promise((ok) => { t.oncomplete = ok; }); d.close();
    });
    await page.reload(); await settled(page); await go(page, "#page=ai"); await page.getByRole("button", { name: /SYNTHETIC AI draft/ }).first().click();
};
const rows = [];
/** Says the work is gone. Anything else that goes wrong means the test couldn't run. */
const keep = (there, what) => { if (!there) throw Object.assign(new Error("LOST: " + what), { lost: true }); };
const only = process.env.LUMEN_ONLY;
async function way(group, name, run, forced = false) {
  if (only && !name.includes(only)) return;
  let outcome = "kept", why = ""; const log = console.log; console.log = () => {};
  await check(name, async (...args) => { try { await run(...args); } catch (e) { outcome = e.lost ? "LOST" : "COULDN'T RUN"; why = String(e.message).split("\n")[0].slice(0, 140); } });
  console.log = log; rows.push({ group, name, outcome, forced }); console.log(outcome.padEnd(12), `[${group}${forced ? ", forced" : ""}]`, name, why && "| " + why);
}
const text = async (page) => stored(page), noteKept = async (page) => keep((await titles(page, "note")).includes("SYNTHETIC capture"), "the note");
const undoIfOffered = async (page) => { if (await undo(page).count()) { await undo(page).click(); await settled(page); } };
const S = "sources, notes, pictures", R = "the rest";

await proof("loss-count", Number(process.env.LUMEN_COUNT_PORT || 5256), async () => {
  await way(S, "A note saved while a source file is being stored, after leaving Sources", async (page) => {
    await holdMedia(page); await addSource(page, "c.txt"); await mediaHeld(page); await go(page, "#page=sets"); await delay(300); await capture(page); await noteKept(page); await releaseMedia(page); await settled(page); await noteKept(page);
  });
  await way(S, "A note saved while a source file is being read, then Undo", async (page) => {
    await addSource(page, "slow-b.txt"); await held(page, "slow-b.txt"); await capture(page); await release(page, "slow-b.txt"); await settled(page); await undoIfOffered(page); await noteKept(page);
  });
  await way(S, "A note saved while a draft question's picture is being stored", async (page) => {
    await openDraft(page); await go(page, "#page=sets"); await delay(300); await capture(page); await releaseMedia(page); await settled(page); await noteKept(page);
  });
  await way(S, "A note saved after an edit, then Undo", async (page) => {
    await firstSet(page); const title = await editTitle(page); await title.fill("SYNTHETIC edited"); await settled(page); await capture(page); await undoIfOffered(page); await noteKept(page);
  });
  await way(S, "A note saved after deleting something for good, then Undo", async (page) => {
    await trashSet(page); await purge(page); await settled(page); await capture(page); await undoIfOffered(page); await noteKept(page);
  });
  await way(S, "A draft question's new wording, typed while its picture is being stored", async (page) => {
    await openDraft(page); await page.locator("article.panel textarea").first().fill("SYNTHETIC newer prompt"); await settled(page); await releaseMedia(page); await settled(page); keep((await text(page)).includes("SYNTHETIC newer prompt"), "the new wording");
  });
  await way(S, "The second of two pictures picked for a draft question", async (page) => {
    await questions(page); await addDraft(page, file("q.json", draft("qqq"))); await settled(page); await page.getByRole("button", { name: /^Review SYNTHETIC qqq/ }).click(); await holdMedia(page); const input = page.getByLabel("Question image file").first();
    await input.setInputFiles(red.file); await mediaHeld(page); await input.setInputFiles(blue.file); await expect.poll(() => page.evaluate(() => window.__media.length)).toBe(2); await finish(page, 1); await settled(page); await finish(page, 0); await settled(page); keep((await objects(page, "draft"))[0].body.includes(blue.hash), "the picture picked last");
  });
  await way(S, "The second of two pictures picked for a card", async (page) => {
    await firstSet(page); await editTitle(page); const input = page.locator("article.edit-card").first().locator("input[type=file]").first(); await holdMedia(page);
    await input.setInputFiles(red.file); await mediaHeld(page); await input.setInputFiles(blue.file); await expect.poll(() => page.evaluate(() => window.__media.length)).toBe(2); await finish(page, 1); await settled(page); await finish(page, 0); await settled(page); keep((await text(page)).includes(blue.hash), "the picture picked last");
  });
  await way(S, "A card with only a picture, when cards are imported", async (page) => {
    await firstSet(page); await editTitle(page); await page.locator(".title-input").waitFor(); const cards = page.locator("article.edit-card"), n = await cards.count(); await page.getByRole("button", { name: "Add a card", exact: true }).click(); await cards.nth(n).locator("input[type=file]").first().setInputFiles(png); await expect(cards.nth(n).locator("img")).toHaveCount(1);
    await page.getByRole("button", { name: "Add a card", exact: true }).click(); await page.getByRole("button", { name: "Import", exact: true }).click(); const d = page.getByRole("dialog"); await d.locator("textarea").first().fill("SYNTHETIC a\tSYNTHETIC b"); await d.getByRole("button", { name: "Preview import", exact: true }).click(); await d.getByRole("button", { name: "Add 1 cards", exact: true }).click(); await settled(page); keep(await cards.locator("img").count() === 1, "the picture card");
  });
  await way(S, "A picture only in an AI draft, in a complete backup", async () => {
    await build({ entryPoints: ["src/backup.ts"], bundle: true, platform: "node", format: "esm", outfile: "work/loss-count-backup.mjs", logLevel: "silent" }); const { exportBackup } = await import("../../work/loss-count-backup.mjs");
    const list = { schema: 1, preferences: {}, sets: [], folders: [], sources: [], notes: [], courses: [], sessions: [], reviews: [], evidence: [] }, body = JSON.stringify({ title: "SYNTHETIC", items: [{ prompt: "SYNTHETIC", image: { src: "lumen-blob:" + red.hash, alt: "x" } }] });
    const { blob, missing } = await exportBackup({ ...list, artifacts: [{ id: "art1", body, original: "", versions: [] }] }, async () => ({ type: "image/png", size: red.file.buffer.length, blob: new Blob([red.file.buffer]) }));
    keep(missing.includes(red.hash) || Buffer.from(await blob.arrayBuffer()).includes("media/" + red.hash), "the picture, without a word");
  });
  await way(S, "A picture only in an AI draft, after deleting unused media", async (page) => {
    await seedAI(page); await page.getByLabel("Question image file").first().setInputFiles(red.file); await settled(page); const there = () => page.evaluate(async (h) => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), n = await wait(d.transaction("blobs").objectStore("blobs").count(h)); d.close(); return n; }, red.hash);
    expect(await there()).toBe(1); await go(page, "#page=settings"); await settled(page); const find = page.getByRole("button", { name: "Find unused media" }); if (await find.count()) { await find.click(); await settled(page); const gone = page.getByRole("button", { name: /^Delete unused media/ }); if (await gone.count() && await gone.isEnabled()) { await gone.click(); await page.getByRole("dialog").getByRole("button", { name: "Delete permanently", exact: true }).click(); await settled(page); } }
    keep(await there() === 1, "the picture");
  });
  await way(R, "The first of two question files that overlap", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json"); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-a.json"); await settled(page); const all = await text(page); keep(all.includes("SYNTHETIC aaa prompt") && all.includes("SYNTHETIC bbb prompt"), "one file");
  });
  await way(R, "Questions saved while a question bank is being read", async (page) => {
    await questions(page); await addBank(page, file("slow-bank.md", bank)); await held(page, "slow-bank.md"); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-bank.md"); await settled(page); keep((await text(page)).includes("SYNTHETIC bbb prompt"), "the questions");
  });
  await way(R, "Questions saved while a study guide is being read", async (page) => {
    await addGuide(page, "slow-guide.sheet.json"); await held(page, "slow-guide.sheet.json"); await questions(page); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-guide.sheet.json"); await settled(page); keep((await text(page)).includes("SYNTHETIC bbb prompt"), "the questions");
  });
  await way(R, "Questions saved while a reviewed collection is being read", async (page) => {
    await questions(page); const body = await reviewed(page); await pick(page, "Source-reviewed collection file", file("slow-r.json", body)); await held(page, "slow-r.json"); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-r.json"); await settled(page); keep((await text(page)).includes("SYNTHETIC bbb prompt"), "the questions");
  });
  await way(R, "An edit made just before a guide import finishes", async (page) => {
    await firstSet(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); const title = await editTitle(page); await title.fill("SYNTHETIC before"); await later(page, "slow-a.sheet.json", 400); await delay(1200); await undoIfOffered(page); keep((await text(page)).includes("SYNTHETIC before"), "the edit");
  });
  await way(R, "A guide, when the edit made just after it is undone", async (page) => {
    await firstSet(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); await editTitle(page); await later(page, "slow-a.sheet.json", 0); await delay(300); const now = await editTitle(page); await now.fill("SYNTHETIC after"); await settled(page); await undoIfOffered(page); keep((await text(page)).includes(guideTitle), "the guide");
  });
  await way(R, "A guide that finishes after a permanent delete, when that delete's Undo is pressed", async (page) => {
    await trashSet(page); await addGuide(page, "slow-g.sheet.json", guideB); await held(page, "slow-g.sheet.json"); await purge(page); await settled(page); await release(page, "slow-g.sheet.json"); await settled(page); if (await beside(page).count()) await beside(page).click(); await settled(page); keep((await guides(page)).includes(titleB), "the guide");
  });
  await way(R, "An edit made after a permanent delete, when that delete's Undo is pressed", async (page) => {
    await trashSet(page); await purge(page); await firstSet(page); const title = await editTitle(page); await title.fill("SYNTHETIC later title"); await settled(page); if (await beside(page).count()) { await beside(page).click(); await settled(page); } keep((await titles(page, "set")).includes("SYNTHETIC later title"), "the edit");
  });
  await way(R, "The first of two quick card edits, when the second is undone", async (page) => {
    await firstSet(page); await editTitle(page); const cards = page.locator("article.edit-card"); await cards.nth(0).locator("textarea").first().fill("SYNTHETIC one"); await cards.nth(1).locator("textarea").first().fill("SYNTHETIC two"); await settled(page); await undoIfOffered(page); keep((await text(page)).includes("SYNTHETIC one"), "the first edit");
  });
  await way(R, "Another draft of the same collection, when one is saved", async (page) => {
    const open = async (name, text) => { await questions(page); await page.getByLabel("Source-reviewed collection file").setInputFiles(file(name, text)); await page.getByRole("button", { name: "Save reviewed collection", exact: true }).waitFor(); await settled(page); };
    const one = await reviewed(page, "rev:one", "SYNTHETIC only in the first"), two = await reviewed(page, "rev:two", "SYNTHETIC only in the second"); await open("one.json", one); await page.getByRole("button", { name: "Leave draft", exact: true }).click(); await go(page, "#page=sets"); await delay(200); await open("two.json", two); expect((await objects(page, "draft")).length).toBe(2); await page.getByRole("button", { name: "Save reviewed collection", exact: true }).click(); await settled(page); keep((await text(page)).includes("SYNTHETIC only in the first"), "the other draft");
  });
  await way(R, "A new order in an AI draft, set while a picture is being stored", async (page) => {
    await seedAI(page);
    const inputs = page.getByLabel("Question image file"); await inputs.nth(1).setInputFiles(blue.file); await settled(page);
    await holdMedia(page); await inputs.nth(0).setInputFiles(red.file); await mediaHeld(page);
    const box = page.getByLabel("Editable draft"), body = JSON.parse(await box.inputValue()); expect(body.items[1].image?.src, "B has its own picture").toContain(blue.hash); await box.fill(JSON.stringify({ ...body, items: [body.items[1], body.items[0]] }, null, 2)); await settled(page); await finish(page, 0); await settled(page); keep(JSON.parse((await objects(page, "artifact"))[0].body).items[0].prompt === "SYNTHETIC B", "the new order");
  });
  await way(R, "Words still showing in a guide answer after Undo", async (page) => {
    await addGuide(page, "g.sheet.json", answerGuide); await settled(page); await delay(1700); const box = page.locator("main textarea").first(); await box.fill("SYNTHETIC typed answer"); await box.blur(); await settled(page); await undoIfOffered(page); keep((await text(page)).includes("SYNTHETIC typed answer") || !(await box.inputValue()).includes("SYNTHETIC typed answer"), "words that look saved");
  });
  await way(R, "A flashcard answer given in the same instant as a flip", async (page) => {
    await flashcards(page); await page.locator("button.flashcard").click(); await settled(page); const before = await answers(page);
    await page.evaluate(() => { const card = document.querySelector("button.flashcard"), known = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "I know this"), key = Object.keys(card).find((k) => k.startsWith("__reactProps")), flip = card[key].onClick, answer = known[Object.keys(known).find((k) => k.startsWith("__reactProps"))].onClick; answer({ preventDefault() {}, stopPropagation() {} }); flip({ preventDefault() {}, stopPropagation() {} }); }); await settled(page); keep(await answers(page) === before + 1, "the answer");
  }, true);
  console.log("");
  for (const group of [S, R]) for (const forced of [false, true]) { const mine = rows.filter((r) => r.group === group && r.forced === forced); if (mine.length) console.log(`${group}${forced ? " (only when forced)" : ""}: ${mine.filter((r) => r.outcome === "LOST").length} of ${mine.length} still lose work${mine.some((r) => r.outcome === "COULDN'T RUN") ? `, ${mine.filter((r) => r.outcome === "COULDN'T RUN").length} couldn't run` : ""}`); }
});
