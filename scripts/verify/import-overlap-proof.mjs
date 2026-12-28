// Browser proof that overlapping imports keep each other's work. A file read is held open while
// another import finishes and saves, then released. Run `npm run build` first. Serves dist/ on
// port 5246 (override LUMEN_IMPORT_PORT; never 5173). Synthetic files only.
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { guideTitle, titleB, json, file, draft, bank, reviewed, guide, guideB, open, questions, pick, addDraft, addBank, addGuide, undo, editTitle, firstSet, later, release, settled, has, lacks, check, held, PNG, proof } from "./held-files.mjs";

await proof("import-overlap", Number(process.env.LUMEN_IMPORT_PORT || 5246), async () => {
  await check("a draft that started first keeps a draft with a picture that finished first", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addDraft(page, file("b.json", draft("bbb", undefined, true))); await settled(page); await has(page, "SYNTHETIC bbb prompt", PNG);
    await release(page, "slow-a.json"); await settled(page); await has(page, "SYNTHETIC aaa prompt", "SYNTHETIC bbb prompt", PNG);
    await page.reload(); await settled(page); await has(page, "SYNTHETIC aaa prompt", "SYNTHETIC bbb prompt", PNG);
  });
  await check("three drafts finishing in reverse order are all kept", async (page) => {
    await questions(page); for (const n of ["one", "two", "three"]) { await addDraft(page, file(`slow-${n}.json`, draft(n))); await held(page, `slow-${n}.json`); }
    for (const n of ["three", "two", "one"]) await release(page, `slow-${n}.json`);
    await settled(page); await has(page, "SYNTHETIC one prompt", "SYNTHETIC two prompt", "SYNTHETIC three prompt");
  });
  await check("a question bank that started first keeps a draft", async (page) => {
    await questions(page); await addBank(page, file("slow-bank.md", bank)); await held(page, "slow-bank.md");
    await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-bank.md"); await settled(page); await has(page, "SYNTHETIC bank prompt", "SYNTHETIC bbb prompt");
  });
  await check("a draft that started first keeps a question bank", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addBank(page, file("bank.md", bank)); await settled(page); await release(page, "slow-a.json"); await settled(page); await has(page, "SYNTHETIC bank prompt", "SYNTHETIC aaa prompt");
  });
  await check("a draft keeps a study guide imported after leaving the page", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addGuide(page, "guide.sheet.json"); await settled(page); await has(page, guideTitle); await release(page, "slow-a.json"); await settled(page); await has(page, guideTitle, "SYNTHETIC aaa prompt");
  });
  await check("a study guide keeps a draft imported after leaving the page", async (page) => {
    await addGuide(page, "slow-guide.sheet.json"); await held(page, "slow-guide.sheet.json");
    await questions(page); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-guide.sheet.json"); await settled(page); await has(page, guideTitle, "SYNTHETIC bbb prompt");
  });
  await check("Undo after a late guide import keeps a title typed and saved before it", async (page) => {
    await firstSet(page); await addGuide(page, "a.sheet.json"); await settled(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); await undo(page).click(); await settled(page);
    const title = await editTitle(page); await title.fill("SYNTHETIC saved title"); await later(page, "slow-a.sheet.json", 1000); await delay(2000); const now = await editTitle(page); await now.fill("SYNTHETIC saved titleX"); await settled(page);
    await undo(page).click(); await settled(page); await has(page, "SYNTHETIC saved title", guideTitle); await lacks(page, "SYNTHETIC saved titleX");
  });
  await check("a guide imported twice at once: Undo removes that guide and keeps the one before it", async (page) => {
    // The first guide finishes, both reads of the second start at once, then they end 0.8 s and 2.5 s after the first.
    await openSidebarPage(page, "Study guides"); await pick(page, "Guide file", file("a.sheet.json", guide));
    const gone = await page.evaluate(async (text) => {
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), button = () => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Import study guide");
      const until = async (ready) => { while (!ready()) await wait(5); };
      const start = async (name) => { const input = document.querySelector('input[aria-label="Guide file"]'), data = new DataTransfer(); data.items.add(new File([text], name, { type: "application/json" })); input.files = data.files; input.dispatchEvent(new Event("change", { bubbles: true })); await wait(40); button().click(); await until(() => window.__held(name)); };
      const picker = () => document.querySelector('input[aria-label="Guide file"]'); button().click(); await until(() => !picker()); const t0 = performance.now(); // The first guide is open.
      location.hash = "#page=guides"; await until(picker); await start("slow-b1.sheet.json"); await start("slow-b2.sheet.json"); return performance.now() - t0;
    }, guideB);
    expect(gone, "both reads must start inside 0.8 s").toBeLessThan(800);
    await later(page, "slow-b1.sheet.json", 800 - gone); await later(page, "slow-b2.sheet.json", 2500 - gone); await delay(3200); await has(page, guideTitle, titleB);
    await undo(page).click(); await settled(page); await has(page, guideTitle); await lacks(page, `"title":${json(titleB)}`);
  });
  await check("Undo after a guide import removes only the guide, not an edit made just before it", async (page) => {
    await firstSet(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); const title = await editTitle(page); await title.fill("SYNTHETIC before"); await later(page, "slow-a.sheet.json", 400); await delay(1200); await has(page, guideTitle, "SYNTHETIC before");
    await undo(page).click(); await settled(page); await has(page, "SYNTHETIC before"); await lacks(page, guideTitle);
  });
  await check("Undo of an edit made just after a guide import keeps the guide", async (page) => {
    await firstSet(page); await addGuide(page, "slow-a.sheet.json"); await held(page, "slow-a.sheet.json"); const title = await editTitle(page); await later(page, "slow-a.sheet.json", 0); await delay(300); const now = await editTitle(page); await now.fill("SYNTHETIC after"); await settled(page); await has(page, "SYNTHETIC after", guideTitle);
    await undo(page).click(); await settled(page); await has(page, guideTitle); await lacks(page, "SYNTHETIC after");
  });
  await check("a note captured after a guide import is never lost to Undo", async (page) => {
    await addGuide(page, "a.sheet.json"); await settled(page); await expect(undo(page)).toBeVisible(); await page.getByRole("button", { name: "Quick capture", exact: true }).click();
    await page.getByRole("dialog").locator("input:not([type=file])").first().fill("SYNTHETIC capture"); await page.getByRole("dialog").locator("textarea").first().fill("SYNTHETIC captured thought"); await page.getByRole("button", { name: "Save capture", exact: true }).click(); await settled(page); await has(page, "SYNTHETIC captured thought", guideTitle);
    await undo(page).click(); await settled(page); await has(page, "SYNTHETIC captured thought"); await lacks(page, guideTitle); // Undo takes back the guide and leaves the note.
  });
  await check("Undo straight after a guide import takes back just the guide", async (page) => {
    await questions(page); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await addGuide(page, "a.sheet.json"); await settled(page); await has(page, guideTitle);
    await undo(page).click(); await settled(page); await lacks(page, guideTitle); await has(page, "SYNTHETIC bbb prompt"); await expect(undo(page)).toHaveCount(0);
  });
  const version = (title) => json({ ...JSON.parse(guide), title });
  await check("Undo of a guide's newer version, while that version is read in again, still ends with the newer version", async (page) => {
    await addGuide(page, "v1.sheet.json"); await settled(page); await addGuide(page, "v2.sheet.json", version("SYNTHETIC version two")); await settled(page);
    await addGuide(page, "slow-v2.sheet.json", version("SYNTHETIC version two")); await held(page, "slow-v2.sheet.json"); await undo(page).click(); await settled(page); await lacks(page, "SYNTHETIC version two");
    await release(page, "slow-v2.sheet.json"); await settled(page); await has(page, "SYNTHETIC version two"); await undo(page).click(); await settled(page); await lacks(page, "SYNTHETIC version two"); await has(page, guideTitle);
  });
  await check("a guide refused after its page was left says which file to pick again, and nothing of it is stored", async (page) => {
    await addGuide(page, "v1.sheet.json"); await settled(page); await openSidebarPage(page, "Study guides"); await pick(page, "Original review file", file("late-review.md", "SYNTHETIC late review")); await addGuide(page, "slow-late.sheet.json", version("SYNTHETIC late version")); await held(page, "slow-late.sheet.json");
    await questions(page); await addGuide(page, "v2.sheet.json", version("SYNTHETIC version two")); await settled(page); await questions(page); await release(page, "slow-late.sheet.json");
    await expect(page.getByText(/slow-late\.sheet\.json: Guide not imported\..*pick the file again/).first()).toBeVisible(); await settled(page); await has(page, "SYNTHETIC version two"); await lacks(page, "SYNTHETIC late version"); await lacks(page, "SYNTHETIC late review");
  });
  await check("a guide that fails stays named when another one finishes after it", async (page) => {
    await addGuide(page, "slow-bad.sheet.json", "{ not json"); await held(page, "slow-bad.sheet.json"); await pick(page, "Guide file", file("slow-b.sheet.json", guideB)); await page.getByRole("button", { name: "Import study guide", exact: true }).click(); await held(page, "slow-b.sheet.json");
    await release(page, "slow-bad.sheet.json"); await delay(300); await release(page, "slow-b.sheet.json"); await settled(page); await has(page, titleB); await expect(page.getByRole("alert").filter({ hasText: /slow-bad\.sheet\.json: That guide file is not valid JSON.*Imported/ })).toBeVisible();
  });
  await check("a source-reviewed collection and a draft keep each other", async (page) => {
    await questions(page); const text = await reviewed(page); await pick(page, "Source-reviewed collection file", file("slow-r.json", text)); await held(page, "slow-r.json");
    await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-r.json"); await settled(page); await has(page, "SYNTHETIC rev prompt", "SYNTHETIC bbb prompt");
  });
  await check("an import that fails says so and keeps the other one", async (page) => {
    await questions(page); await addDraft(page, file("slow-bad.json", "{ not json")); await held(page, "slow-bad.json");
    await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await release(page, "slow-bad.json"); await expect(page.getByRole("alert").first()).toBeVisible(); await settled(page); await has(page, "SYNTHETIC bbb prompt");
  });
  await check("two overlapping files with the same question ID: the second is refused, the first kept", async (page) => {
    await questions(page); await addDraft(page, file("slow-same.json", draft("same", "SYNTHETIC first wording?"))); await held(page, "slow-same.json");
    await addDraft(page, file("b.json", draft("same", "SYNTHETIC second wording?"))); await settled(page); await release(page, "slow-same.json");
    await expect(page.getByRole("alert").filter({ hasText: /already belongs to different content|Not saved/ })).toBeVisible(); await settled(page); await has(page, "SYNTHETIC second wording"); await lacks(page, "SYNTHETIC first wording");
  });
  await check("the same file picked twice while it is still being read is added once", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json"); await addDraft(page, file("again.json", draft("aaa"))); await settled(page);
    await release(page, "slow-a.json"); await expect(page.getByText(/0 question\(s\) added as drafts, 1 already present|Not saved\. Something it overlaps with/).first()).toBeVisible(); await expect(page.getByText(/added as drafts from slow-a\.json/), "no false success").toHaveCount(0); await settled(page);
    const all = await has(page, "SYNTHETIC aaa prompt"); expect(all.split("SYNTHETIC aaa prompt").length - 1).toBe(1);
  });
  await check("closing the file window without choosing keeps an import that is still running", async (page) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addDraft(page, file("b.json", draft("bbb"))); await addDraft(page, []); await settled(page); await release(page, "slow-a.json"); await settled(page); await has(page, "SYNTHETIC aaa prompt", "SYNTHETIC bbb prompt");
  });
  await check("a quit while one is still being read keeps the finished one, and it can be imported again", async (page, context) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await page.close(); const again = await open(context);
    await has(again, "SYNTHETIC bbb prompt"); await lacks(again, "SYNTHETIC aaa prompt"); await questions(again); await addDraft(again, file("a.json", draft("aaa"))); await settled(again); await has(again, "SYNTHETIC aaa prompt", "SYNTHETIC bbb prompt");
  });
  for (const ms of [0, 100, 240, 260, 300]) await check(`a quit ${ms} ms after the second import never drops the first`, async (page, context) => {
    await questions(page); await addDraft(page, file("slow-a.json", draft("aaa"))); await held(page, "slow-a.json");
    await addDraft(page, file("b.json", draft("bbb", undefined, true))); await settled(page); await release(page, "slow-a.json"); await delay(ms); await page.close(); const again = await open(context); await has(again, "SYNTHETIC bbb prompt", PNG);
  });
  await check("a second window only reads, so it can't overwrite an import saved in the first", async (page, context) => {
    const other = await open(context); await expect(other.getByText(/Lumen is open in another window/)).toBeVisible(); await questions(other); await addDraft(other, file("a.json", draft("aaa")));
    await questions(page); await addDraft(page, file("b.json", draft("bbb"))); await settled(page); await settled(other);
    await has(page, "SYNTHETIC bbb prompt"); await lacks(page, "SYNTHETIC aaa prompt"); await expect(other.getByText(/^1 question\(s\) added as drafts/)).toHaveCount(0);
    await other.close(); await questions(page); await addDraft(page, file("a.json", draft("aaa"))); await settled(page); await has(page, "SYNTHETIC aaa prompt", "SYNTHETIC bbb prompt");
  });
});
