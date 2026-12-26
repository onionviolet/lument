// Browser proof for work that finishes after its screen has moved on: a picture still being stored, a source still
// being read, a second draft of the same questions, and a window that only reads.
// Run `npm run build` first. Serves dist/ on port 5260 (override LUMEN_LATE_PORT; never 5173). Synthetic data only.
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";
import { PNG, addSource, check, draft, editTitle, firstSet, held, holdMedia, mediaHeld, open, pick, proof, questions, release, releaseMedia, reviewed, settled, stored } from "./held-files.mjs";

const png = { name: "p.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") };
const objects = (page, prefix) => page.evaluate(async (p) => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), s = d.transaction("objects").objectStore("objects"), [k, v] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); d.close(); return v.filter((_, i) => k[i].startsWith(p + ":")); }, prefix);
const openReviewed = async (page) => { const text = await reviewed(page); await questions(page); await page.getByLabel("Source-reviewed collection file").setInputFiles({ name: "rev.json", mimeType: "application/json", buffer: Buffer.from(text) }); await page.getByRole("button", { name: "Save reviewed collection", exact: true }).waitFor(); await settled(page); };
const save = (page) => page.getByRole("button", { name: "Save reviewed collection", exact: true });

await proof("late-work", Number(process.env.LUMEN_LATE_PORT || 5260), async () => {
  await check("a card waiting for its picture survives an import into the same set", async (page) => {
    await firstSet(page); await editTitle(page); await page.locator(".title-input").waitFor(); const cards = page.locator("article.edit-card"), n = await cards.count(); await page.getByRole("button", { name: "Add a card", exact: true }).click();
    await holdMedia(page); await cards.nth(n).locator("input[type=file]").first().setInputFiles(png); await mediaHeld(page);
    await page.getByRole("button", { name: "Import", exact: true }).click(); const d = page.getByRole("dialog"); await d.locator("textarea").first().fill("SYNTHETIC a\tSYNTHETIC b"); await d.getByRole("button", { name: "Preview import", exact: true }).click(); await d.getByRole("button", { name: "Add 1 cards", exact: true }).click(); await settled(page);
    await releaseMedia(page); await settled(page); const all = (await objects(page, "set")).flatMap((s) => s.cards); expect(all.filter((c) => c.termImage || c.definitionImage), "the picture card").toHaveLength(1); expect(all.some((c) => c.term === "SYNTHETIC a"), "the imported card").toBe(true);
  });
  await check("a reviewed collection can't be saved while its picture is still being stored", async (page) => {
    await openReviewed(page); await holdMedia(page); await page.getByLabel("Question image file").first().setInputFiles(png); await mediaHeld(page); await save(page).click(); await settled(page); await releaseMedia(page); await settled(page);
    const all = [...await objects(page, "collection"), ...(await objects(page, "draft")).map((d) => JSON.parse(d.body))]; expect(all.some((c) => c.items.some((q) => q.image?.src)), "the picture is somewhere").toBe(true);
  });
  await check("a source that finishes reading leaves the next one being typed alone", async (page) => {
    await addSource(page, "slow-late.txt"); await held(page, "slow-late.txt"); await page.getByRole("button", { name: "Add source", exact: true }).click(); const d = page.getByRole("dialog"); await d.locator("textarea").first().fill("SYNTHETIC words being typed");
    await release(page, "slow-late.txt"); await settled(page); await expect(d.locator("textarea").first()).toHaveValue("SYNTHETIC words being typed"); expect(await stored(page)).toContain("SYNTHETIC text of slow-late.txt");
  });
  await check("an older draft says so before it replaces questions saved from another draft", async (page) => {
    await openReviewed(page); await save(page).click(); await settled(page);
    const edit = page.getByRole("button", { name: "Edit questions and keys", exact: true }); await edit.click(); await settled(page); await page.getByRole("button", { name: "Leave draft", exact: true }).click(); await edit.click(); await settled(page);
    // Stands in for a save from the other draft, so neither draft needs a second review.
    const saved = await page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), t = d.transaction(["objects", "meta"], "readwrite"), o = t.objectStore("objects"), keys = await wait(o.getAllKeys()), c = keys.find((k) => k.startsWith("collection:")), x = await wait(o.get(c)); x.updated += 1000; x.title = "SYNTHETIC newer title"; o.put(x, c); await new Promise((ok) => { t.oncomplete = ok; }); d.close(); return keys.filter((k) => k.startsWith("draft:")).length; });
    expect(saved, "both drafts are kept").toBe(2); await page.reload(); await settled(page); await questions(page); await page.getByRole("button", { name: /^Review / }).first().click(); await settled(page);
    await save(page).click(); await settled(page); if (await page.getByText(/may be newer than this draft/).count() === 0) { await page.getByRole("button", { name: "Leave draft", exact: true }).click(); await page.getByRole("button", { name: /^Review / }).nth(1).click(); await save(page).click(); await settled(page); }
    await expect(page.getByText(/may be newer than this draft/)).toBeVisible(); expect((await objects(page, "collection"))[0].title).toBe("SYNTHETIC newer title");
    await save(page).click(); await settled(page); expect((await objects(page, "collection"))[0].title, "a second press goes ahead").not.toBe("SYNTHETIC newer title");
  });
  await check("a window that only reads starts nothing and claims nothing", async (page, context) => {
    const other = await open(context), before = await stored(page); await expect(other.getByText(/Lumen is open in another window/)).toBeVisible(); await firstSet(other);
    await other.evaluate(() => { location.hash = "#page=set&set=" + window.__set; }); await other.getByRole("button", { name: /Flashcards/ }).first().click(); await other.getByRole("button", { name: "Start flashcards", exact: true }).click(); await delay(800);
    await expect(other.locator("button.flashcard")).toHaveCount(0); expect(await stored(page)).toBe(before);
  });
});
