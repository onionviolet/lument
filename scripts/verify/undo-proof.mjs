// Browser proof that every Undo button takes back its own action or nothing. Something else
// finishes between the action and the press. Run `npm run build` first. Serves dist/ on port
// 5248 (override LUMEN_UNDO_PORT; never 5173). Synthetic data only.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { origin, PNG, addDraft, addSource, holdMedia, mediaHeld, releaseMedia, has, stored, addGuide, check, draft, editTitle, file, firstSet, guideB, guideTitle, held, later, proof, questions, release, settled, titleB, undo, seedLibrary } from "./held-files.mjs";

// Titles stored under one kind: set, note, guide, course, draft or trash.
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
const deleteCourse = async (page) => { const id = await page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), k = await wait(d.transaction("objects").objectStore("objects").getAllKeys()); d.close(); return k.find((x) => x.startsWith("course:")).slice(7); }); await go(page, "#course=" + id); const button = page.locator("main").getByText("Delete course", { exact: true }); await button.waitFor({ state: "attached" }); await button.evaluate((el) => el.click()); await confirm(page, "Delete course"); };
const theme = (page) => page.getByRole("button", { name: "Toggle theme" }).click();
const slowGuide = async (page, name = "slow-g.sheet.json", text = guideB) => { await addGuide(page, name, text); await held(page, name); };

const EMT = "work/emt-proof/emt-synthetic.lumen.zip";
if (!existsSync(EMT)) spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/emt-proof-fixture.test.ts"], { env: { ...process.env, EMT_PROOF_OUT: "work/emt-proof" }, stdio: "inherit" });
const filed = (page) => page.evaluate(async () => { const wait = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }), d = await wait(indexedDB.open("lumen-learning-v2")), all = await wait(d.transaction("objects").objectStore("objects").getAll(IDBKeyRange.bound("course:", "course;"))); d.close(); return all.map((c) => c.questionCollectionIds?.length ?? 0).reduce((a, b) => a + b, 0); });
/** Files the first unfiled collection into the first course listed. */
const fileOne = async (page) => {
  await questions(page); const box = page.locator("details.file-collections"); if (!(await box.getAttribute("open") !== null)) await box.locator("summary").click();
  await box.locator("label.file-collections-pick", { hasText: /questions$/ }).first().locator("input").check(); const course = box.locator("select"); await course.selectOption({ index: 1 }); await box.getByRole("button", { name: /^File 1 collection into/ }).click(); await expect(box.getByText(/^Filed 1 collection into/)).toBeVisible(); return box;
};
const restoreEmt = async (page) => { await openSidebarPage(page, "Settings & backup"); await page.locator("input[type=file]").first().setInputFiles(EMT); await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await expect(page.getByText(/Backup imported/).first()).toBeVisible({ timeout: 30000 });
  // Filing needs a course of the learner's own.
  await go(page, "#page=courses"); await page.getByRole("button", { name: "Create course", exact: true }).first().click(); await page.getByRole("dialog").getByLabel("Course title").fill("SYNTHETIC course"); await page.getByRole("button", { name: "Create course home", exact: true }).click(); await settled(page); };
const sorting = readFileSync("scripts/verify/fixtures/category-sort-v1.json", "utf8");

await proof("undo", Number(process.env.LUMEN_UNDO_PORT || 5248), async () => {
  await check("Undo beside a permanent delete brings the set back to Recently deleted", async (page) => {
    const name = await trashSet(page); await purge(page); await settled(page); expect(await titles(page, "trash")).toEqual([]);
    await beside(page).click(); await settled(page); expect(await titles(page, "trash")).toEqual([name]); await expect(beside(page)).toHaveCount(0);
  });
  await check("a slow import of another guide never takes over the Undo beside a permanent delete", async (page) => {
    await trashSet(page); await slowGuide(page); await purge(page); await settled(page); await expect(beside(page)).toBeVisible();
    await release(page, "slow-g.sheet.json"); await settled(page); expect(await guides(page)).toContain(titleB);
    if (await beside(page).count()) await beside(page).click(); await settled(page); expect(await guides(page), "the guide must stay").toContain(titleB); expect(await titles(page, "trash"), "the delete must stand").toEqual([]);
  });
  await check("a slow copy of the same guide never takes over the Undo beside a permanent delete", async (page) => {
    await trashSet(page); await addGuide(page, "a.sheet.json"); await settled(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); await undo(page).click(); await settled(page); expect(await guides(page)).toBe("");
    await purge(page); await settled(page); await release(page, "slow-a.sheet.json"); await settled(page); expect(await guides(page)).toContain(guideTitle);
    if (await beside(page).count()) await beside(page).click(); await settled(page); expect(await guides(page), "the guide must stay").toContain(guideTitle);
  });
  await check("an edit right after a permanent delete ends the Undo beside it, and has its own", async (page) => {
    await trashSet(page); await purge(page); await firstSet(page); const title = await editTitle(page); await title.fill("SYNTHETIC later title"); await settled(page); expect(await titles(page, "set")).toContain("SYNTHETIC later title");
    if (await beside(page).count()) { await beside(page).click(); await settled(page); expect(await titles(page, "set"), "the later title must stay").toContain("SYNTHETIC later title"); }
    await undo(page).click(); await settled(page); expect(await titles(page, "set")).not.toContain("SYNTHETIC later title"); expect(await titles(page, "trash"), "the delete must stand").toEqual([]);
  });
  await check("a note captured after a permanent delete is never lost to Undo", async (page) => {
    await trashSet(page); await purge(page); await settled(page); await capture(page);
    await undo(page).click(); await settled(page); expect(await titles(page, "note")).toContain("SYNTHETIC capture"); expect((await titles(page, "trash")).length, "the delete is taken back").toBe(1);
  });
  await check("a question import that finishes after a permanent delete takes the old Undo away", async (page) => {
    await trashSet(page); await questions(page); await addDraft(page, file("slow-q.json", draft("qqq"))); await held(page, "slow-q.json"); await purge(page); await settled(page); await release(page, "slow-q.json"); await settled(page);
    await expect(beside(page)).toHaveCount(0); await expect(undo(page)).toHaveCount(0); expect((await titles(page, "draft")).length).toBe(1);
  });
  await check("a press that lands just as something newer is saved changes nothing and says why", async (page) => {
    await trashSet(page); await slowGuide(page); await purge(page); await settled(page); await expect(beside(page)).toBeVisible();
    // The old button is pressed after the import is saved in memory and before the page redraws.
    const pressed = await page.evaluate(async () => { const old = [...document.querySelectorAll(".notice button")].find((b) => b.textContent.trim() === "Undo"); window.__release("slow-g.sheet.json"); for (let i = 0; i < 60; i++) await null; const live = old.isConnected; old.click(); return live; });
    expect(pressed, "the old button must still be on the page when pressed").toBe(true); await settled(page); expect(await guides(page), "the guide must stay").toContain(titleB); expect(await titles(page, "trash")).toEqual([]);
    await expect(page.getByText("Nothing was undone, because something newer was saved since.")).toBeVisible();
  });
  await check("moving a set to Recently deleted: Undo brings it back", async (page) => {
    const name = await trashSet(page); await undo(page).click(); await settled(page); expect(await titles(page, "set")).toContain(name); expect(await titles(page, "trash")).toEqual([]);
  });
  await check("moving a set to Recently deleted, then a slow import: Undo removes only the import", async (page) => {
    await slowGuide(page); const name = await trashSet(page); await release(page, "slow-g.sheet.json"); await settled(page); expect(await guides(page)).toContain(titleB);
    await undo(page).click(); await settled(page); expect(await guides(page)).toBe(""); expect(await titles(page, "trash")).toEqual([name]);
  });
  await check("restoring a set, then a slow import: Undo removes only the import", async (page) => {
    const name = await trashSet(page); await slowGuide(page); await go(page, "#page=trash"); await page.getByRole("button", { name: "Restore", exact: true }).click(); await settled(page); expect(await titles(page, "set")).toContain(name);
    await release(page, "slow-g.sheet.json"); await settled(page); await undo(page).click(); await settled(page); expect(await titles(page, "set")).toContain(name); expect(await guides(page)).toBe("");
  });
  await check("restoring a set: Undo puts it back in Recently deleted", async (page) => {
    const name = await trashSet(page); await go(page, "#page=trash"); await page.getByRole("button", { name: "Restore", exact: true }).click(); await settled(page); await undo(page).click(); await settled(page); expect(await titles(page, "trash")).toEqual([name]);
  });
  await check("an edit, then a captured note: the note is never lost to Undo", async (page) => {
    await firstSet(page); const title = await editTitle(page); await title.fill("SYNTHETIC edited"); await settled(page); await capture(page);
    if (await undo(page).count()) { await undo(page).click(); await settled(page); } expect(await titles(page, "note")).toContain("SYNTHETIC capture");
  });
  await check("a guide import, a later edit and a captured note: the note is never lost to Undo", async (page) => {
    await firstSet(page); await addGuide(page, "a.sheet.json"); await settled(page); await delay(1000); const title = await editTitle(page); await title.fill("SYNTHETIC edited"); await settled(page); await capture(page);
    if (await undo(page).count()) { await undo(page).click(); await settled(page); } expect(await titles(page, "note")).toContain("SYNTHETIC capture");
  });
  await check("a title edit and a theme change made quickly are two actions: Undo takes back only the theme", async (page) => {
    await firstSet(page); const title = await editTitle(page); await title.fill("SYNTHETIC quick"); await theme(page); await settled(page); await undo(page).click(); await settled(page); expect(await titles(page, "set")).toContain("SYNTHETIC quick");
  });
  await check("typing in one burst is still one Undo", async (page) => {
    await firstSet(page); const title = await editTitle(page), before = await title.inputValue(); await title.fill("SYNTHETIC one"); await delay(200); await title.fill("SYNTHETIC two"); await settled(page); await undo(page).click(); await settled(page); expect(await titles(page, "set")).toContain(before);
  });
  await check("filing collections: Undo takes the filing back, and there is nothing further to undo", async (page) => {
    await restoreEmt(page); const before = await filed(page), box = await fileOne(page); await settled(page); expect(await filed(page)).toBe(before + 1); await box.getByRole("button", { name: "Undo", exact: true }).click(); await settled(page); expect(await filed(page)).toBe(before);
    if (await undo(page).count()) await undo(page).click(); await settled(page); expect(await filed(page), "it must not be filed again").toBe(before);
  });
  await check("filing collections: an import that finishes afterwards stays, and the filing's Undo goes away", async (page) => {
    await restoreEmt(page); const before = await filed(page), drafts = (await titles(page, "draft")).length; await questions(page); await addDraft(page, file("slow-q.json", draft("qqq"))); await held(page, "slow-q.json"); const box = await fileOne(page); await settled(page); expect(await filed(page)).toBe(before + 1);
    await release(page, "slow-q.json"); await settled(page); await expect(box.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0); expect(await filed(page)).toBe(before + 1); expect((await titles(page, "draft")).length).toBe(drafts + 1);
  });
  await check("filing collections: once the filing changes again, the old Undo goes away", async (page) => {
    await restoreEmt(page); const box = await fileOne(page), before = await filed(page); await expect(box.getByRole("button", { name: "Undo", exact: true })).toBeVisible(); await settled(page); const after = await filed(page);
    await page.getByRole("button", { name: "Remove from course", exact: true }).first().click(); await settled(page); expect(await filed(page)).toBe(after - 1); await expect(box.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  });
  await check("filing collections: a press that lands just as an import is saved keeps the import", async (page) => {
    await restoreEmt(page); const drafts = (await titles(page, "draft")).length; await questions(page); await addDraft(page, file("slow-q.json", draft("qqq"))); await held(page, "slow-q.json"); await fileOne(page); await settled(page);
    await page.evaluate(async () => { const old = [...document.querySelectorAll(".file-collections button")].find((b) => b.textContent.trim() === "Undo"); window.__release("slow-q.json"); for (let i = 0; i < 60; i++) await null; old.click(); }); await settled(page); expect((await titles(page, "draft")).length).toBe(drafts + 1);
  });
  await check("sorting: Undo last move puts back that move and keeps a guide that finished meanwhile", async (page, context) => {
    await page.close(); const seeded = await context.newPage(); seeded.setDefaultTimeout(15000); await seedLibrary(seeded, JSON.parse(sorting)); await slowGuide(seeded); await openSidebarPage(seeded, "Practice quizzes"); await seeded.getByRole("button", { name: /^Resume SYNTHETIC sorting/ }).click();
    const bucket = seeded.locator('[data-category-target="round"]'), token = seeded.getByRole("button", { name: "Circle token", exact: true }); await token.click(); await bucket.getByRole("button", { name: "Place selected token in Round", exact: true }).click(); await expect(bucket.getByText("Circle token", { exact: true })).toBeVisible();
    await release(seeded, "slow-g.sheet.json"); await settled(seeded); await seeded.getByRole("button", { name: "Undo last move", exact: true }).click(); await settled(seeded); await expect(seeded.locator('[data-category-target="angular"]').getByText("Circle token", { exact: true })).toBeVisible(); expect(await guides(seeded)).toContain(titleB);
  });

  // Work that finishes late. Each job may add only its own result to whatever is newest by then.
  await check("two imports that finish just after an edit both survive Undo of the last one", async (page) => {
    await theme(page); await delay(300); await questions(page); await addDraft(page, file("slow-q.json", draft("qqq"))); await held(page, "slow-q.json"); await addSource(page, "slow-a.txt"); await held(page, "slow-a.txt");
    await theme(page); await release(page, "slow-q.json"); await delay(150); await release(page, "slow-a.txt"); await settled(page); await has(page, "SYNTHETIC qqq prompt", "slow-a.txt");
    await undo(page).click(); await settled(page); await has(page, "SYNTHETIC qqq prompt"); expect((await stored(page)).includes("slow-a.txt"), "only the source import is undone").toBe(false);
  });
  await check("a note saved while a source is read stays after Undo", async (page) => {
    await addSource(page, "slow-b.txt"); await held(page, "slow-b.txt"); await capture(page); await release(page, "slow-b.txt"); await settled(page); await has(page, "slow-b.txt"); await undo(page).click(); await settled(page); expect(await titles(page, "note")).toContain("SYNTHETIC capture");
  });
  await check("leaving Sources while its file is being saved never erases a later note", async (page) => {
    await holdMedia(page); await addSource(page, "c.txt"); await mediaHeld(page); await go(page, "#page=sets"); await delay(300); await capture(page); await releaseMedia(page); await settled(page); expect(await titles(page, "note")).toContain("SYNTHETIC capture"); expect(page.url(), "the page must not jump").toContain("page=sets");
  });
  const png = { name: "p.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") };
  const openDraft = async (page) => { await questions(page); await addDraft(page, file("q.json", draft("qqq"))); await settled(page); await page.getByRole("button", { name: /^Review SYNTHETIC qqq/ }).click(); await holdMedia(page); await page.getByLabel("Question image file").first().setInputFiles(png); await mediaHeld(page); };
  await check("a prompt edited while its picture is saved keeps the edit and gets the picture", async (page) => {
    await openDraft(page); const box = page.locator("article.panel textarea").first(), old = await box.inputValue(); expect(old).toContain("SYNTHETIC qqq prompt"); await box.fill("SYNTHETIC newer prompt"); await settled(page); await has(page, "SYNTHETIC newer prompt");
    await releaseMedia(page); await settled(page); const all = await has(page, "SYNTHETIC newer prompt"); expect(/\\"image\\":/.test(all), "the picture is on the question").toBe(true);
  });
  await check("leaving a draft while its picture is saved never erases a later note", async (page) => {
    await openDraft(page); await go(page, "#page=sets"); await delay(300); await capture(page); await releaseMedia(page); await settled(page); expect(await titles(page, "note")).toContain("SYNTHETIC capture"); expect(/\\"image\\":/.test(await stored(page)), "the picture still arrives").toBe(true);
  });
  await check("importing cards keeps a card that has only a picture or only a note", async (page) => {
    await firstSet(page); await editTitle(page); await page.locator(".title-input").waitFor(); const cards = page.locator("article.edit-card"), n = await cards.count(); await page.getByRole("button", { name: "Add a card", exact: true }).click(); await cards.nth(n).locator("input[type=file]").first().setInputFiles(png); await expect(cards.nth(n).locator("img")).toHaveCount(1);
    await page.getByRole("button", { name: "Add a card", exact: true }).click(); await page.getByRole("button", { name: "Import", exact: true }).click(); const d = page.getByRole("dialog"); await d.locator("textarea").first().fill("SYNTHETIC a\tSYNTHETIC b"); await d.getByRole("button", { name: "Preview import", exact: true }).click(); await d.getByRole("button", { name: "Add 1 cards", exact: true }).click(); await settled(page);
    await expect(cards.locator("img"), "the picture card stays").toHaveCount(1); await expect(cards, "the empty card is still replaced").toHaveCount(n + 2);
  });
  await check("the save bar Undo pressed just as an import lands keeps the import", async (page) => {
    await trashSet(page); await slowGuide(page); await purge(page); await settled(page); await expect(undo(page)).toBeVisible();
    await page.evaluate(async () => { const old = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo last change"); window.__release("slow-g.sheet.json"); for (let i = 0; i < 60; i++) await null; old.click(); }); await settled(page); expect(await guides(page)).toContain(titleB);
  });
  await check("flipping a flashcard does not end the Undo of a star", async (page) => {
    await firstSet(page); await go(page, "#page=set&set=" + await page.evaluate(() => window.__set)); await page.getByRole("button", { name: /Flashcards/ }).first().click(); await page.getByRole("button", { name: "Start flashcards", exact: true }).click();
    await page.getByRole("button", { name: "Star this card", exact: true }).click(); await page.locator("button.flashcard").click(); await settled(page); await undo(page).click(); await settled(page); await expect(page.getByRole("button", { name: "Star this card", exact: true })).toBeVisible();
  });
  await check("a notice stops promising Undo once a later import has replaced it", async (page) => {
    await questions(page); await addDraft(page, file("slow-q.json", draft("qqq"))); await held(page, "slow-q.json"); await deleteCourse(page); await expect(page.getByText("Undo is available in the save bar.")).toBeVisible();
    await release(page, "slow-q.json"); await settled(page); await expect(page.getByText(/^Course deleted\./)).toBeVisible(); await expect(page.getByText("Undo is available in the save bar.")).toHaveCount(0);
  });
});
