// The faults that ended the patch rounds (F10 to F14, F16) and two found while testing them (F19, F20). Each case says what should happen, so a FAIL
// here is a fault that is still open. NOT part of the release checks, and this branch is not for shipping.
// AI drafts take no picture until they are accepted, so F10 checks that. F20 still matters for a draft that got one before.
// F14 by hand: Undo pressed right after typing takes back the typing, which is the last change, and the guide stays. The first press used to miss.
// "By hand" cases use the page as a person would. "Forced" cases call two handlers in the same instant.
// Run `npm run build` first. Serves dist/ on port 5254 (override LUMEN_FAULTS_PORT; never 5173). Synthetic data only.
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { deflateSync, crc32 } from "node:zlib";
import { build } from "esbuild";
import { expect } from "@playwright/test";
import { addDraft, addGuide, check, draft, editTitle, file, firstSet, holdMedia, mediaHeld, proof, questions, reviewed, settled, stored, undo } from "./held-files.mjs";

const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
// One-dot pictures in different colors, so each has its own fingerprint.
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
const picture = (r, g, b) => { const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), buffer = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.from([0, r, g, b]))), chunk("IEND", Buffer.alloc(0))]); return { file: { name: `${r}-${g}-${b}.png`, mimeType: "image/png", buffer }, hash: createHash("sha256").update(buffer).digest("hex") }; };
const red = picture(255, 0, 0), blue = picture(0, 0, 255);
const objects = (page, prefix, store = "objects") => page.evaluate(async ([p, from]) => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), s = d.transaction(from).objectStore(from), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); d.close(); return v.filter((_, i) => k[i].startsWith(p + ":")); }, [prefix, store]);
/** Lets one waiting picture finish: 0 is the first one picked. */
const finish = (page, i) => page.evaluate((n) => { window.__holdMedia = false; window.__media[n](); }, i);

const answerGuide = JSON.stringify({ schema: "lumen-study-sheet-2", id: "synthetic-short-answer", title: "SYNTHETIC short answer guide", source: { label: "SYNTHETIC source" }, styles: [{ id: "s1", name: "Short answers", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }],
  questions: [{ id: "M1", style: "s1", prompt: "SYNTHETIC explain.", steps: ["Define it.", "Name the case."], teach: "Say what it is.", ref: { label: "M1" }, modelAnswer: { text: "SYNTHETIC model answer.", checklist: ["Names it", "Cites a case"] } }] });
const flashcards = async (page) => { await firstSet(page); await go(page, "#page=set&set=" + await page.evaluate(() => window.__set)); await page.getByRole("button", { name: /Flashcards/ }).first().click(); await page.locator(".study-workspace button.flashcard").waitFor(); };
const answers = async (page) => (await objects(page, "session", "history")).flatMap((x) => x.attempts).length;

await proof("known-faults", Number(process.env.LUMEN_FAULTS_PORT || 5254), async () => {
  await check("F10 a picture saved for one AI-drafted question never lands on another after they swap places", async (page) => {
    await page.evaluate(async () => {
      const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), t = d.transaction(["objects", "meta"], "readwrite");
      const q = (n) => ({ prompt: "SYNTHETIC " + n, format: "single-choice", options: [{ id: "a", text: "One", rationale: "" }, { id: "b", text: "Two", rationale: "" }], key: ["a"], rule: "exact-set-v1", explanation: "", hints: [], sourceId: "" }), body = JSON.stringify({ title: "SYNTHETIC AI draft", items: [q("A"), q("B")] });
      t.objectStore("objects").put({ id: "art1", title: "SYNTHETIC AI draft", body, original: body, action: "assessment", status: "generated", created: 1, updated: 1, provider: { id: "p", name: "p", model: "m", adapter: "ollama", locality: "device" }, context: [], request: "", versions: [], targetIds: [] }, "artifact:art1"); t.objectStore("meta").put(["art1"], "order:artifacts"); await new Promise((ok) => { t.oncomplete = ok; }); d.close();
    });
    await page.reload(); await settled(page); await go(page, "#page=ai"); await page.getByRole("button", { name: /SYNTHETIC AI draft/ }).first().click();
    await page.getByLabel("Editable draft").waitFor(); await expect(page.getByLabel("Question image file"), "an AI draft takes no picture before it is accepted").toHaveCount(0); await page.locator(".question-extras > summary").first().click(); await expect(page.getByText(/Add an image in the saved collection editor after accepting/).first()).toBeVisible();
  });
  await check("F11 of two pictures picked for one question, the one picked last stays", async (page) => {
    await questions(page); await addDraft(page, file("q.json", draft("qqq"))); await settled(page); await page.getByRole("button", { name: /^Review SYNTHETIC qqq/ }).click(); await holdMedia(page); const input = page.getByLabel("Question image file").first();
    await input.setInputFiles(red.file); await mediaHeld(page); await input.setInputFiles(blue.file); await expect.poll(() => page.evaluate(() => window.__media.length)).toBe(2);
    await finish(page, 1); await settled(page); expect((await objects(page, "draft"))[0].body, "the second one is saved").toContain(blue.hash); await finish(page, 0); await settled(page); expect((await objects(page, "draft"))[0].body, "the second one stays").toContain(blue.hash);
  });
  await check("F12 saving one reviewed draft keeps another draft of the same collection", async (page) => {
    const open = async (name, text) => { await questions(page); await page.getByLabel("Source-reviewed collection file").setInputFiles(file(name, text)); await page.getByRole("button", { name: "Save questions", exact: true }).waitFor(); await settled(page); };
    const one = await reviewed(page, "rev:one", "SYNTHETIC only in the first"), two = await reviewed(page, "rev:two", "SYNTHETIC only in the second"); await open("one.json", one); await page.getByRole("button", { name: "Leave draft", exact: true }).click(); await go(page, "#page=sets"); await delay(200); await open("two.json", two); expect((await objects(page, "draft")).length).toBe(2);
    await page.getByRole("button", { name: "Save questions", exact: true }).click(); await settled(page); expect((await stored(page)).includes("SYNTHETIC only in the second")).toBe(true); expect((await stored(page)).includes("SYNTHETIC only in the first"), "the other draft's question is kept").toBe(true);
  });
  await check("F13 by hand: an answer given as autoplay turns the card is kept", async (page) => {
    await flashcards(page); await page.locator("button.flashcard").click(); await settled(page); const before = await answers(page); await page.clock.install(); await page.getByRole("button", { name: /Autoplay/ }).click();
    for (const ms of [3990, 3999, 4000]) { await page.clock.runFor(ms); if (await page.getByRole("button", { name: "I know this", exact: true }).isVisible()) { await page.getByRole("button", { name: "I know this", exact: true }).click(); await page.clock.runFor(1); await page.clock.runFor(10); break; } }
    await page.clock.resume(); await settled(page); expect(await answers(page)).toBe(before + 1);
  });
  await check("F13 forced: an answer and a flip in the same instant both count", async (page) => {
    await flashcards(page); await page.locator("button.flashcard").click(); await settled(page); const before = await answers(page);
    await page.evaluate(() => { const card = document.querySelector("button.flashcard"), known = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "I know this"), key = Object.keys(card).find((k) => k.startsWith("__reactProps")), flip = card[key].onClick, answer = known[Object.keys(known).find((k) => k.startsWith("__reactProps"))].onClick; answer({ preventDefault() {}, stopPropagation() {} }); flip({ preventDefault() {}, stopPropagation() {} }); });
    await settled(page); expect(await answers(page), "the answer is kept").toBe(before + 1);
  });
  const kept = async (page) => expect((await stored(page)).includes("SYNTHETIC typed answer"), "the typed words are still saved somewhere").toBe(true);
  const orphan = async (page) => { const [g, p] = [await objects(page, "guide"), (await stored(page)).includes("SYNTHETIC typed answer")]; expect(g.length ? "guide and answer" : p ? "answer without its guide" : "neither").not.toBe("answer without its guide"); };
  await check("F14 by hand: Undo of a guide import pressed while an answer is being typed leaves a valid library", async (page) => {
    await addGuide(page, "g.sheet.json", answerGuide); await settled(page); await page.locator("main textarea").first().fill("SYNTHETIC typed answer"); await expect(undo(page), "Undo is offered").toBeVisible(); await undo(page).click(); await settled(page); await orphan(page); expect((await objects(page, "guide")).length, "the guide stays").toBe(1); expect(await page.locator("main textarea").first().inputValue(), "the box shows what is saved").toBe((await stored(page)).includes("SYNTHETIC typed answer") ? "SYNTHETIC typed answer" : "");
  });
  await check("F14 forced: a draft that saves itself as its guide is undone leaves a valid library", async (page) => {
    await addGuide(page, "g.sheet.json", answerGuide); await settled(page); await page.locator("main textarea").first().fill("SYNTHETIC typed answer");
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === "Undo last change"); b?.click(); }); await settled(page); await orphan(page); await kept(page);
  });
  await check("F19 after Undo takes back a typed guide answer, the box doesn't show words that aren't saved", async (page) => {
    await addGuide(page, "g.sheet.json", answerGuide); await settled(page); await delay(1700); const box = page.locator("main textarea").first(); await box.fill("SYNTHETIC typed answer"); await box.blur(); await settled(page);
    await undo(page).click(); await settled(page); expect((await stored(page)).includes("SYNTHETIC typed answer"), "Undo took the answer back").toBe(false); expect(await box.inputValue()).not.toContain("SYNTHETIC typed answer");
  });
  await check("F20 a complete backup holds a picture that is only in an AI draft, or says it is missing", async () => {
    await build({ entryPoints: ["src/backup.ts"], bundle: true, platform: "node", format: "esm", outfile: "work/known-faults-backup.mjs", logLevel: "silent" }); const { exportBackup } = await import("../../work/known-faults-backup.mjs");
    const list = { schema: 1, preferences: {}, sets: [], folders: [], sources: [], notes: [], courses: [], sessions: [], reviews: [], evidence: [] }, body = JSON.stringify({ title: "SYNTHETIC", items: [{ prompt: "SYNTHETIC", image: { src: "lumen-blob:" + red.hash, alt: "x" } }] });
    const { blob, missing } = await exportBackup({ ...list, artifacts: [{ id: "art1", body, original: "", versions: [] }] }, async () => ({ type: "image/png", size: red.file.buffer.length, blob: new Blob([red.file.buffer]) }));
    expect(missing.includes(red.hash) || Buffer.from(await blob.arrayBuffer()).includes("media/" + red.hash), "the picture is packed or named").toBe(true);
  });
  await check("F16 two cards edited quickly are two actions: Undo takes back only the second", async (page) => {
    await firstSet(page); await editTitle(page); const cards = page.locator("article.edit-card"); await cards.nth(0).locator("textarea").first().fill("SYNTHETIC one"); await cards.nth(1).locator("textarea").first().fill("SYNTHETIC two"); await settled(page); await undo(page).click(); await settled(page);
    const all = await stored(page); expect(all.includes("SYNTHETIC two"), "the second edit is undone").toBe(false); expect(all.includes("SYNTHETIC one"), "the first edit stays").toBe(true);
  });
});
