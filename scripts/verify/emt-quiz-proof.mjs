// Browser proof for the EMT quiz runner and builders. Isolated in-memory Chrome contexts,
// synthetic data only (generate with: EMT_PROOF_OUT=work/emt-proof npx vitest run src/emt-proof-fixture.test.ts).
// Run against a production preview: LUMEN_URL=http://127.0.0.1:5192 node scripts/verify/emt-quiz-proof.mjs
import { chromium } from "playwright";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { expect } from "@playwright/test";
import { writeFile, mkdir, readFile } from "node:fs/promises";
const base = (process.env.LUMEN_URL || "http://127.0.0.1:5192").replace(/\/$/, "");
const FIX = "work/emt-proof";
const results = [], errors = [];
const record = (name, detail = "") => { results.push({ name, status: "passed", detail }); console.log("PASS", name); };
// work/ is Git-ignored; copy files to outputs/ only to record dated evidence.
const OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output";
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
async function fresh(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, timezoneId: "America/New_York" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) errors.push(m.text()); });
  page.on("response", (r) => { if (r.status() === 404) errors.push("404 " + r.url()); });
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  await saved(page);
  return { ctx, page };
}
async function saved(page) {
  await page.waitForTimeout(400);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function nav(page, label) {
  await openSidebarPage(page, label);
  // Practice target defaults to general courses since the first-use UI update; these flows are EMT.
  // An open exam redirects straight into the runner, which has no target control.
  if (label === "Practice quizzes") {
    const target = page.getByLabel("Practice target");
    await target.or(page.getByRole("heading", { name: /Question \d+ of|Review before/ })).first().waitFor();
    if (await target.count()) await target.selectOption("emt");
  }
}
async function store(page) {
  await saved(page);
  return page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open("lumen-learning-v2");
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const db = r.result, out = {};
      const tx = db.transaction(["objects", "history"], "readonly");
      let pending = 2;
      for (const s of ["objects", "history"]) {
        const keys = tx.objectStore(s).getAllKeys(), vals = tx.objectStore(s).getAll();
        tx.oncomplete = () => { db.close(); resolve(out); };
        vals.onsuccess = () => { keys.onsuccess = () => {}; };
        const done = () => { if (keys.result && vals.result) keys.result.forEach((k, i) => (out[k] = vals.result[i])); };
        vals.onsuccess = done;
      }
    };
  }));
}
const countKeys = (s, p) => Object.keys(s).filter((k) => k.startsWith(p)).length;
async function restore(page, file) {
  await nav(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(file);
  const also = page.getByRole("checkbox", { name: /Also use this backup/ });
  if (await also.count()) await also.check();
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

// ---------- A. old backups restore, and old items run ----------
{
  const { ctx, page } = await fresh();
  await restore(page, `${FIX}/old-v1-backup.json`);
  let s = await store(page);
  expect(countKeys(s, "collection:")).toBeGreaterThanOrEqual(1);
  expect(countKeys(s, "run:")).toBe(2);
  const attemptsBefore = countKeys(s, "qattempt:");
  record("Old v1 JSON backup restores with its collection, runs and attempts", `attempts ${attemptsBefore}`);
  await nav(page, "Practice quizzes");
  await page.getByRole("button", { name: /Resume Old collection/ }).first().waitFor();
  await page.getByLabel("Quiz length").fill("3");
  await page.getByLabel("Quiz domain").selectOption({ label: "Old collection (3)" });
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
  record("A legacy item (no status field) runs in the new runner");
  await ctx.close();
  const c2 = await fresh();
  await restore(c2.page, `${FIX}/old-v2-backup.lumen.zip`);
  s = await store(c2.page);
  expect(countKeys(s, "qattempt:")).toBe(attemptsBefore);
  record("Old v2 .lumen.zip backup restores identically");
  await c2.ctx.close();
}

// A deterministic two-question sequence quiz, in either question order.
{
  const backup = JSON.parse(await readFile(`${FIX}/old-v1-backup.json`, "utf8"));
  const [collection] = backup.workspace.questionCollections;
  const [template] = collection.items;
  collection.id = "sequence-proof";
  collection.title = "Synthetic sequence quiz";
  collection.items = ["ordering", "build-list"].map((format) => ({
    ...template, id: format, format, prompt: `Synthetic ${format} question`,
    rule: "exact-sequence-v1",
    options: ["Alpha", "Beta", "Gamma"].map((text) => ({ id: text, text, rationale: "" })),
    key: format === "ordering" ? ["Alpha", "Beta", "Gamma"] : ["Alpha", "Beta"],
  }));
  backup.workspace.assessmentRuns = [];
  backup.workspace.questionAttempts = [];
  backup.workspace.questionMarks = [];
  const file = `${OUT}/synthetic-sequence-backup.json`;
  await writeFile(file, JSON.stringify(backup));
  const { ctx, page } = await fresh();
  await restore(page, file);
  await nav(page, "Practice quizzes");
  await page.getByLabel("Quiz domain").selectOption("collection:sequence-proof");
  await page.getByLabel("Quiz length").fill("2");
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();

  const sequence = page.locator(".quiz-seq");
  const list = sequence.getByRole("list", { name: "Your list", exact: true });
  const status = sequence.getByRole("status");
  async function tabTo(button) {
    for (let n = 0; n < 15 && !(await button.evaluate((el) => el === document.activeElement)); n++)
      await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
  }
  for (let n = 1; n <= 2; n++) {
    await expect(page.getByRole("heading", { name: `Question ${n} of 2` })).toBeFocused();
    await expect(status).toHaveText("");
    await tabTo(sequence.getByRole("button", { name: "Add: Alpha", exact: true }));
    await page.keyboard.press("Enter");
    await expect(list.getByRole("button", { name: "Remove Alpha" })).toBeFocused();
    await expect(status).toHaveText("Alpha added at position 1.");
    const addBeta = sequence.getByRole("button", { name: "Add: Beta", exact: true });
    await addBeta.press("Enter");
    const up = list.getByRole("button", { name: "Move Beta up" });
    const down = list.getByRole("button", { name: "Move Beta down" });
    await expect(up).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(down).toBeFocused();
    await expect(status).toHaveText("Beta moved to position 1.");
    await page.keyboard.press("Enter");
    await expect(up).toBeFocused();
    await expect(status).toHaveText("Beta moved to position 2.");
    await page.keyboard.press("Tab");
    await expect(list.getByRole("button", { name: "Remove Beta" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(addBeta).toBeFocused();
    await expect(status).toHaveText("Beta returned to Available.");
    if (n === 1) await page.keyboard.press("n");
  }
  record("Ordering and build-list keyboard edits keep focus and report each change");
  await ctx.close();
}

// ---------- B. main flow on the synthetic EMT library ----------
let { ctx, page } = await fresh();
globalThis.__page = page;
await restore(page, `${FIX}/emt-synthetic.lumen.zip`);
await nav(page, "Practice quizzes");
await expect(page.getByText(/reviewed or verified question/)).toContainText("153");
record("Synthetic library restored (v3 backup)", "153 runnable");

// instant mode, keyboard only
await page.getByLabel("Quiz length").fill("5");
await page.getByLabel("Quiz domain").selectOption("primary-assessment");
await page.getByRole("button", { name: "Start quiz", exact: true }).click();
const heading = page.getByRole("heading", { name: /Question \d of 5/ });
await expect(heading).toBeVisible();
await expect(heading).toBeFocused();
await shot(page, "emt-quiz-instant-desktop");
// Resolve each question by format via the DOM, using only the keyboard to act.
async function answerOne(correct, page = globalThis.__page) {
  const text = await page.locator(".quiz-card").innerText();
  if (/Choose one column/.test(text)) {
    for (const lab of await page.locator(".quiz-choice-table tbody tr").all()) await lab.locator("input").first().check();
  } else if (/Put every step|Build the list/.test(text)) {
    const count = /Put every step/.test(text) ? await page.locator('.quiz-seq ul button').count() : 2;
    for (let i = 0; i < count; i++) await page.keyboard.press("1");
  } else if (/Select \d+/.test(text)) {
    const count = Number(text.match(/Select (\d+)/)[1]);
    for (let i = 1; i <= count; i++) await page.keyboard.press(String(i));
  } else if (/Enter a number/.test(text)) await page.getByLabel("Your answer").fill("42");
  else if (/Type exact output/.test(text)) await page.getByLabel("Your answer").fill("SYNTHETIC");
  else if (/Type the answer/.test(text)) await page.getByLabel("Your answer").fill(correct ? "color" : "nope");
  else await page.keyboard.press(correct ? "2" : "1");
}
await answerOne(false);
await page.keyboard.press("Enter"); // check
await expect(page.locator(".quiz-result")).toBeVisible();
await expect(page.locator(".quiz-result")).toContainText("Correct answer");
await expect(page.locator(".quiz-result")).toContainText(/SYNTHETIC/);
record("Instant mode: keyboard answer, Enter checks, per-option rationale shown");
await expect(page.locator(".quiz-result h3")).toContainText(/independent|assisted/);
// source return: open the cited source, come back through Resume, same question and result
await saved(page);
await page.getByRole("button", { name: /Read source/ }).first().click();
await expect(page.getByText(/SYNTHETIC SOURCE\. This is an engineering fixture/).first()).toBeVisible();
record("Source return opens the cited source revision");
await nav(page, "Practice quizzes");
await page.getByRole("button", { name: /Resume .*question 1 of 5/ }).click();
await expect(page.getByRole("heading", { name: "Question 1 of 5" })).toBeVisible();
await expect(page.locator(".quiz-result")).toContainText("Correct answer");
record("Resume after source return shows the same checked question");
await page.keyboard.press("Enter"); // next (focus is on result div, not a button)
await expect(page.getByRole("heading", { name: "Question 2 of 5" })).toBeVisible();
// reload mid-quiz, resume
await saved(page);
await page.reload();
await saved(page);
await nav(page, "Practice quizzes");
await page.getByRole("button", { name: /Resume .*question 2 of 5/ }).click();
await expect(page.getByRole("heading", { name: "Question 2 of 5" })).toBeVisible();
record("Resume after reload returns to the same question");
for (let i = 2; i <= 5; i++) {
  await answerOne(i % 2 === 0);
  await page.getByRole("button", { name: "Check answer", exact: true }).press("Enter");
  await expect(page.locator(".quiz-result")).toBeVisible();
  await page.getByRole("button", { name: i === 5 ? "Finish" : "Next", exact: true }).press("Enter");
}
await expect(page.getByRole("heading", { name: /of 5 correct/ })).toBeVisible();
await expect(page.locator(".quiz-summary")).toContainText("By domain");
await expect(page.locator(".quiz-summary")).toContainText("not a readiness or pass");
await shot(page, "emt-quiz-summary-desktop");
record("End summary by domain, with no readiness claim");
const missedBtn = page.getByRole("button", { name: /Practice missed \((\d+)\)/ });
const missedLabel = await missedBtn.innerText();
if (!/\(0\)/.test(missedLabel)) {
  await missedBtn.click();
  await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
  await page.getByRole("button", { name: "Leave this quiz" }).click();
  record("Practice missed starts a new instant run", missedLabel);
} else await page.getByRole("button", { name: "Back to quizzes" }).click();

// exam mode with flag and review
await nav(page, "Practice quizzes");
await page.getByLabel("Quiz length").fill("4");
await page.getByLabel("Quiz domain").selectOption("all");
await page.getByLabel("Exam: answers and rationales after submit").check();
await page.getByLabel("Time limit").fill("30");
await page.getByRole("button", { name: "Start quiz", exact: true }).click();
await expect(page.getByRole("timer")).toBeVisible();
await expect(page.getByRole("button", { name: "Check answer" })).toHaveCount(0);
await answerOne(true);
await page.evaluate(() => document.activeElement?.blur()); // typed answers keep focus; F would type into them
await page.keyboard.press("f");
await expect(page.getByRole("button", { name: "Flagged" })).toHaveAttribute("aria-pressed", "true");
await page.keyboard.press("Enter");
await expect(page.getByRole("heading", { name: "Question 2 of 4" })).toBeVisible();
await page.keyboard.press("p");
await expect(page.getByRole("heading", { name: "Question 1 of 4" })).toBeVisible();
await page.getByRole("button", { name: "Review", exact: true }).click();
await expect(page.getByRole("heading", { name: "Review before you submit" })).toBeVisible();
await expect(page.locator(".panel")).toContainText("1 flagged");
await expect(page.locator(".panel")).toContainText("3 unanswered");
await shot(page, "emt-quiz-review-desktop");
record("Exam mode: timer, no check button, flag key, review screen counts");
await saved(page);
await saved(page); await page.reload(); await saved(page);
await expect(page.getByRole("heading", { name: /Question \d of 4|Review before/ })).toBeVisible();
record("An open exam reopens in the runner after reload (active test redirect)");
await nav(page, "Practice quizzes");
await expect(page.getByRole("heading", { name: /Question \d of 4|Review before/ })).toBeVisible();
if (await page.getByRole("button", { name: "Review", exact: true }).count()) await page.getByRole("button", { name: "Review", exact: true }).click();
await page.getByRole("button", { name: "Submit exam" }).click();
await expect(page.getByRole("alertdialog", { name: "Submit with incomplete answers?" })).toBeVisible();
await page.getByRole("button", { name: "Submit incomplete exam", exact: true }).click();
await expect(page.getByRole("heading", { name: /of 4 correct/ })).toBeVisible();
await page.getByRole("button", { name: "Review answers" }).click();
await expect(page.locator(".quiz-review").first()).toContainText("Correct answer");
record("Submit then review answers shows key and rationale per option");
await page.getByRole("button", { name: "Back to quizzes" }).click();
await nav(page, "Practice quizzes");
await page.getByLabel("Practice target").selectOption("course");
const missedPanel = page.getByRole("region", { name: "Missed questions" });
await expect(missedPanel).toContainText(/\d+ questions? you missed last time/);
await page.getByText("Your progress by collection", { exact: true }).click();
const progress = page.getByRole("table", { name: "By question collection" });
await expect(progress).toBeVisible();
await expect(progress).toContainText(/\d+ of \d+/);
await expect(progress).not.toContainText(/readiness|proficien|predict/i);
record("Course target shows per-collection progress with denominators and no readiness claim");
await missedPanel.getByRole("button", { name: /Practice missed questions/ }).click();
await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
record("Course target offers practice on missed questions and starts a run from them");
await page.getByRole("button", { name: "Leave this quiz" }).click();

// mock exam
await nav(page, "Practice quizzes");
await page.getByLabel("Mock exam length").fill("70");
await expect(page.getByLabel("Mock exam readiness of the bank")).toContainText("reviewed fallbacks");
await page.getByRole("button", { name: /Start mock exam/ }).click();
await expect(page.getByRole("heading", { name: /Question 1 of 70/ })).toBeVisible();
await expect(page.getByRole("button", { name: "Previous" })).toHaveCount(0);
await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
await expect(page.getByRole("heading", { name: "Question 1 of 70" })).toBeFocused();
for (const key of ["Enter", "n", "ArrowRight"]) {
  await page.keyboard.press(key);
  await expect(page.getByRole("heading", { name: "Question 1 of 70" })).toBeFocused();
}
await answerOne(true);
await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
const t = await page.getByRole("timer").innerText();
expect(t).toMatch(/^(119|120):/);
record("Mock exam: 70 items, 120 minutes, no going back, must answer to continue", t);
await page.keyboard.press("Enter");
await expect(page.getByRole("heading", { name: "Question 2 of 70" })).toBeVisible();
await saved(page);
await saved(page); await page.reload(); await saved(page);
await expect(page.getByRole("heading", { name: "Question 2 of 70" })).toBeVisible();
record("Mock exam resumes after reload with its deadline");
// phone and dark screenshots of the open mock
await ctx.close();

// ---------- C. coverage, status, import, backup/restore ----------
({ ctx, page } = await fresh());
globalThis.__page = page;
await restore(page, `${FIX}/emt-synthetic.lumen.zip`);
await nav(page, "Practice quizzes");
await page.getByRole("tab", { name: "Coverage" }).click();
await expect(page.getByRole("region", { name: "Coverage" })).toContainText("Virginia (outside NREMT)");
await expect(page.getByRole("region", { name: "Coverage" })).toContainText("30");
await shot(page, "emt-coverage-desktop");
record("Coverage grid lists domains with weights and keeps Virginia apart");
await page.getByRole("tab", { name: "Items" }).click();
await page.getByLabel("Search questions").fill("question 2:");
await page.getByRole("button", { name: "Review item" }).first().click();
await page.getByText(/Status, blueprint and audit/).first().click();
await page.getByLabel("Item status").selectOption("verified");
await expect(page.getByRole("alert").filter({ hasText: "authority" })).toBeVisible();
record("Verified without an attached authority record is refused");
await page.getByLabel("Item status").selectOption("retired");
const s1 = await store(page);
expect(Object.values(s1).some((v) => v?.items?.some((q) => q.meta?.status === "retired"))).toBe(true);
record("Retire an item from the Items tab; stored as retired");
// Virginia verified without a dated record is refused
await page.getByLabel("Search questions").fill("");
await nav(page, "Question collections");
// Import tools sit in a collapsed group since the first-use UI update.
await page.getByText("Import questions and reviewed collections", { exact: true }).click();
await page.getByLabel("Authoring draft file").setInputFiles(`${FIX}/synthetic-import.draft.json`);
await expect(page.getByRole("status").filter({ hasText: "added as drafts" })).toContainText("3 question(s) added as drafts, 0 already present");
await page.getByLabel("Authoring draft file").setInputFiles(`${FIX}/synthetic-import.draft.json`);
await expect(page.getByRole("status").filter({ hasText: "added as drafts" })).toContainText("0 question(s) added as drafts, 3 already present");
record("Authoring-draft import is draft-only and idempotent");
// Unfinished drafts sit in a collapsed group since the grouped-deck update.
const drafts = page.locator("details", { hasText: "Manage unfinished drafts" });
await drafts.locator("summary").click();
await drafts.locator("button").first().click();
await expect(page.getByText("Advisory checks")).toBeVisible();
await page.getByRole("button", { name: "Save reviewed collection" }).click();
await expect(page.getByRole("alert")).toContainText(/draft/i);
record("Saving draft questions as a reviewed collection is refused until the learner promotes them");
// backup then restore into a fresh profile
await nav(page, "Settings & backup");
await expect(page.locator(".save-bar")).toContainText("No backup recorded from this device yet");
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download complete backup/ }).click()]);
await expect(page.locator(".save-bar")).not.toContainText("No backup recorded");
await expect(page.getByRole("status").filter({ hasText: "Last backup today" })).toBeVisible();
record("Backup nudge shows before the first backup and clears after one is saved");
const saveTo = `${FIX}/roundtrip.lumen.zip`;
await dl.saveAs(saveTo);
const before = await store(page);
await ctx.close();
{
  const c = await fresh();
  await restore(c.page, saveTo);
  const after = await store(c.page);
  expect(countKeys(after, "collection:")).toBe(countKeys(before, "collection:"));
  expect(countKeys(after, "draft:")).toBe(countKeys(before, "draft:"));
  expect(JSON.stringify(after).includes('"retired"')).toBe(true);
  record("Backup of tagged, retired and draft content restores into a fresh profile");
  await c.ctx.close();
}

// ---------- D. phone and dark ----------
{
  const c = await fresh({ width: 375, height: 812 });
  await restore(c.page, `${FIX}/emt-synthetic.lumen.zip`);
  await nav(c.page, "Practice quizzes");
  await c.page.getByLabel("Quiz length").fill("3");
  await c.page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await answerOne(true, c.page);
  await shot(c.page, "emt-quiz-phone");
  const overflow = await c.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  expect(overflow).toBe(false);
  const bar = await c.page.locator(".quiz-bar button.primary").boundingBox();
  expect(bar.height).toBeGreaterThanOrEqual(48);
  for (const el of await c.page.locator(".quiz-option").all()) expect((await el.boundingBox()).height).toBeGreaterThanOrEqual(48);
  record("Phone layout: no horizontal scroll, touch targets at least 48px");
  await c.page.evaluate(() => document.querySelector('[aria-label="Toggle theme"]').click());
  await expect(c.page.locator("[data-theme=dark]").first()).toBeAttached();
  await c.page.getByRole("button", { name: "Check answer" }).click();
  await shot(c.page, "emt-quiz-dark-phone");
  record("Dark theme renders on a phone viewport", "screenshot saved");
  await c.page.emulateMedia({ reducedMotion: "reduce" });
  const dur = await c.page.locator(".quiz-progress > div").evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(dur).toBe("0s");
  record("Reduced motion removes the progress transition", dur);
  await c.ctx.close();
}
// ---------- E. notes, highlights, stars, case stems, image stems, calculation items ----------
{
  let { ctx, page } = await fresh();
  await restore(page, `${FIX}/extras-synthetic.lumen.zip`);
  await nav(page, "Practice quizzes");
  await page.getByLabel("Quiz domain").selectOption({ label: "Extras (synthetic) (5)" });
  await page.getByLabel("Quiz length").fill("10");
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 1 of 5" })).toBeVisible();
  const order = [];
  const promptOf = async () => (await page.locator(".quiz-prompt").innerText());
  const next = async () => { await page.getByRole("button", { name: /^(Next|Finish)/ }).click(); };
  let noted = false, starred = false;
  for (let i = 1; i <= 5; i++) {
    await expect(page.getByRole("heading", { name: `Question ${i} of 5` })).toBeVisible();
    const text = await promptOf();
    const kind = /case question/.test(text) ? "case" : /image question/.test(text) ? "image" : /calculation/.test(text) ? "calc" : "plain";
    order.push(kind);
    if (kind === "case") {
      await expect(page.locator(".quiz-case")).toContainText("SYNTHETIC CASE STEM");
      await expect(page.locator(".quiz-case")).toContainText("Case K1");
      await shot(page, "emt-quiz-case-desktop");
    } else await expect(page.locator(".quiz-case")).toHaveCount(0);
    if (kind === "case" && !noted) {
      noted = true;
      await page.evaluate(() => {
        const walker = document.createTreeWalker(document.querySelector(".quiz-prompt > .rich"), NodeFilter.SHOW_TEXT);
        const n = walker.nextNode(); const r = document.createRange(); r.selectNodeContents(n);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
      await page.getByRole("button", { name: "Highlight selected text" }).click();
      await expect(page.locator(".quiz-mark-chip mark")).toContainText("which is right");
      expect(await page.evaluate(() => (typeof CSS.highlights !== "undefined" ? CSS.highlights.has("quiz-mark") : true))).toBe(true);
      await page.getByText("Note on this question").click();
      await page.getByLabel("Your note").fill("SYNTHETIC note: remember the gadgets.");
      await page.getByLabel("Your note").blur();
      await shot(page, "emt-quiz-notes-desktop");
      record("Highlight a passage and write a note on a question");
      await saved(page); await page.reload(); await saved(page);
      await nav(page, "Practice quizzes");
      await page.getByRole("button", { name: new RegExp(`Resume .*question ${i} of 5`) }).click();
      await expect(page.locator(".quiz-mark-chip mark")).toContainText("which is right");
      await expect(page.getByLabel("Your note")).toHaveValue("SYNTHETIC note: remember the gadgets.");
      record("The note and highlight survive a reload and a resume");
    }
    if (kind === "plain" && !starred) {
      starred = true;
      await page.getByRole("button", { name: "Star", exact: true }).click();
      await expect(page.getByRole("button", { name: "Starred", exact: true })).toHaveAttribute("aria-pressed", "true");
    }
    if (kind === "image") {
      const img = page.locator(".quiz-prompt img.quiz-image");
      await expect(img).toBeVisible();
      await expect(img).toHaveAttribute("alt", /SYNTHETIC gradient picture/);
      await expect.poll(() => img.evaluate((e) => e.naturalWidth)).toBe(240);
      await shot(page, "emt-quiz-image-desktop");
      record("Image stem renders from stored media with its alt text");
    }
    if (kind === "calc") {
      const input = page.getByLabel("Your answer");
      await input.click();
      await page.keyboard.type("10");
      await expect(input).toHaveValue("10");
      await expect(page.locator(".quiz-unit")).toHaveText("kg");
      await shot(page, "emt-quiz-numeric-desktop");
      await page.getByRole("button", { name: "Check answer" }).click();
      await expect(page.locator(".quiz-result h3")).toContainText("Correct");
      await expect(page.locator(".quiz-result")).toContainText("± 0.5 kg");
      record("Calculation item: digits type into the box, unit shown, tolerance grading, key shown with its unit");
    } else {
      await page.keyboard.press("2");
      await page.getByRole("button", { name: "Check answer" }).click();
      await expect(page.locator(".quiz-result")).toBeVisible();
    }
    await next();
  }
  const ci = order.indexOf("case");
  expect(order[ci + 1]).toBe("case");
  record("Case siblings run next to each other and share one stem", order.join(" > "));
  await expect(page.getByRole("heading", { name: "5 of 5 correct" })).toBeVisible();
  await page.getByRole("button", { name: "Review answers" }).click();
  const noteCard = page.locator(".quiz-review").filter({ hasText: "case question" }).first();
  await expect(noteCard).toContainText("SYNTHETIC CASE STEM");
  await expect(noteCard.locator("mark")).toContainText("which is right");
  await expect(noteCard.locator("textarea")).toHaveValue("SYNTHETIC note: remember the gadgets.");
  await expect(page.locator(".quiz-review img.quiz-image")).toBeVisible();
  await expect(page.locator(".quiz-review").filter({ hasText: "Starred" })).toHaveCount(1);
  await shot(page, "emt-quiz-notes-review-desktop");
  // a note written in the review is saved after submit
  const late = page.locator(".quiz-review").filter({ hasText: "plain question" }).locator("textarea");
  await late.fill("SYNTHETIC late note");
  await late.blur();
  record("Answer review shows the highlight, note, case stem, image and star; a note can still be edited");
  let st = await store(page);
  const runs = Object.entries(st).filter(([k]) => k.startsWith("run:")).map(([, v]) => v);
  expect(runs.some((r) => r.submitted && Object.values(r.notes || {}).includes("SYNTHETIC late note") && Object.values(r.notes).length === 2 && Object.values(r.highlights || {}).length === 1)).toBe(true);
  const col = Object.values(st).find((v) => v?.title === "Extras (synthetic)");
  expect(col.items.filter((q) => q.meta?.starred)).toHaveLength(1);
  expect(col.items.every((q) => q.revision === 1)).toBe(true);
  record("Notes and highlights are stored with the run; the star is on the item and left revisions alone");
  // Starred only
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  await page.getByLabel("Quiz domain").selectOption({ label: "Extras (synthetic) (5)" });
  await page.getByLabel("Starred only").check();
  await page.getByLabel("Quiz length").fill("10");
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 1 of 1" })).toBeVisible();
  await expect(page.locator(".quiz-prompt")).toContainText("plain question");
  record("Starred only builds a quiz from just the starred question");
  await page.getByRole("button", { name: "Starred", exact: true }).click();
  await expect(page.getByRole("button", { name: "Star", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Leave this quiz" }).click();
  await page.getByLabel("Starred only").check();
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("No reviewed or verified questions match");
  record("Unstarring removes it from Starred only");
  // backup round trip keeps the image, notes and case
  await page.getByRole("button", { name: /Resume/ }).first().isVisible().catch(() => {});
  await nav(page, "Settings & backup");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download complete backup/ }).click()]);
  const saveTo = `${FIX}/extras-roundtrip.lumen.zip`;
  await dl.saveAs(saveTo);
  await ctx.close();
  const c = await fresh();
  await restore(c.page, saveTo);
  await nav(c.page, "Practice quizzes");
  await c.page.getByLabel("Quiz domain").selectOption({ label: "Extras (synthetic) (5)" });
  await c.page.getByLabel("Quiz length").fill("10");
  await c.page.getByRole("button", { name: "Start quiz", exact: true }).click();
  let seenImage = false;
  for (let i = 1; i <= 5; i++) {
    if (/image question/.test(await c.page.locator(".quiz-prompt").innerText())) {
      await expect.poll(() => c.page.locator("img.quiz-image").evaluate((e) => e.naturalWidth)).toBe(240);
      seenImage = true;
    }
    if (i < 5) await c.page.keyboard.press("n"); // N moves on without checking
  }
  expect(seenImage).toBe(true);
  record("A backup with an image stem restores into a fresh profile and the image still renders");
  await c.ctx.close();
}
// ---------- F. authoring: case, image and calculation fields; star survives a status edit ----------
{
  const { ctx, page } = await fresh();
  await restore(page, `${FIX}/extras-synthetic.lumen.zip`);
  // the star lives on the item and survives a status edit in the Items tab
  await nav(page, "Practice quizzes");
  await page.getByLabel("Quiz domain").selectOption({ label: "Extras (synthetic) (5)" });
  await page.getByLabel("Quiz length").fill("10");
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  for (let i = 0; i < 5; i++) {
    if (/plain question/.test(await page.locator(".quiz-prompt").innerText())) { await page.getByRole("button", { name: "Star", exact: true }).click(); break; }
    await page.keyboard.press("n");
  }
  await page.getByRole("button", { name: "Leave this quiz" }).click();
  await page.getByRole("tab", { name: "Items" }).click();
  await page.getByLabel("Search questions").fill("plain question");
  await page.getByRole("button", { name: "Review item" }).first().click();
  await page.getByText(/Status, blueprint and audit/).first().click();
  await page.getByLabel("Item status").selectOption("disputed");
  let st = await store(page);
  let col = Object.values(st).find((v) => v?.title === "Extras (synthetic)");
  const plain = col.items.find((q) => /plain question/.test(q.prompt));
  expect(plain.meta.status).toBe("disputed");
  expect(plain.meta.starred).toBe(true);
  expect(plain.revision).toBe(1);
  record("Editing an item's status in the Items tab keeps its star and revision");
  // authoring fields in the draft editor
  await nav(page, "Question collections");
  await page.getByLabel("Authoring draft file").setInputFiles(`${FIX}/synthetic-import.draft.json`);
  // Unfinished drafts sit in a collapsed group since the grouped-deck update.
const drafts = page.locator("details", { hasText: "Manage unfinished drafts" });
await drafts.locator("summary").click();
await drafts.locator("button").first().click();
  const caseName = page.getByLabel("Case name").first();
  await caseName.fill("K9");
  await expect(page.getByLabel("Case text").first()).toBeVisible();
  await page.getByLabel("Case text").first().fill("SYNTHETIC authored case stem");
  await page.getByRole("button", { name: "Remove case" }).first().click();
  await expect(page.getByLabel("Case text")).toHaveCount(0);
  await caseName.fill("K9");
  await page.getByLabel("Case text").first().fill("x");
  await page.getByLabel("Case text").first().fill("");
  await caseName.fill("");
  await expect(page.getByLabel("Case text")).toHaveCount(0);
  record("Authoring: add a case, remove it, and clearing both fields drops it");
  await caseName.fill("K9");
  await page.getByLabel("Case text").first().fill("SYNTHETIC authored case stem");
  await page.getByLabel("Question image file").first().setInputFiles(`${FIX}/probe.png`);
  await expect(page.getByLabel("Image alt text").first()).toBeVisible();
  await expect(page.getByText("Image alt text (required)").first()).toBeVisible();
  await page.getByLabel("Image alt text").first().fill("SYNTHETIC probe picture");
  await page.waitForTimeout(300);
  await saved(page);
  const refs = await page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open("lumen-learning-v2");
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction(["objects", "blobs"], "readonly");
      const objs = tx.objectStore("objects").getAll(), keys = tx.objectStore("blobs").getAllKeys();
      tx.oncomplete = () => { db.close(); ok({ objs: objs.result, keys: keys.result }); };
    };
  }));
  const draft = refs.objs.find((v) => typeof v?.body === "string" && v.body.includes("synthetic-import") || (typeof v?.body === "string" && v.body.includes("lumen-blob:")));
  const m = draft.body.match(/lumen-blob:([0-9a-f]{64})/);
  expect(m).toBeTruthy();
  expect(refs.keys).toContain(m[1]);
  expect(draft.body).toContain("SYNTHETIC probe picture");
  expect(draft.body).toContain("SYNTHETIC authored case stem");
  record("Authoring: a case and an uploaded image (stored as a blob ref, alt required) land in the draft");
  await page.getByLabel("Question format").first().selectOption({ label: "Calculation with units" });
  const first = page.locator(".question-fields").first();
  await first.getByLabel("Correct value").fill("10");
  await first.getByLabel("Tolerance").fill("0.5");
  await first.getByLabel("Unit", { exact: true }).fill("kg");
  await expect(first.getByLabel("Option rationale 1")).toHaveCount(0);
  await first.getByLabel("Question format").selectOption({ label: "Multiple choice" });
  await expect(first.getByLabel("Correct value")).toHaveCount(0);
  await expect(first.getByLabel("Option rationale 1")).toBeVisible();
  record("Authoring: switch an item to Calculation with units and back");
  await ctx.close();
}
// ---------- E. Anki export of a study set ----------
{
  const base = JSON.parse(await readFile(`${FIX}/old-v1-backup.json`, "utf8"));
  base.workspace.sets = [{ id: "anki-set", title: "Anki probe", description: "", favorite: false, archived: false, updated: 1,
    cards: [{ id: "card-1", revision: 1, term: "Probe $x^2$", definition: 'Back "quoted"', alternatives: [], explanation: "", notes: "", tags: "limits", starred: false }] }];
  await writeFile(`${OUT}/anki-set-backup.json`, JSON.stringify(base));
  const { ctx, page } = await fresh();
  await restore(page, `${OUT}/anki-set-backup.json`);
  await nav(page, "Study sets");
  await page.getByText("Anki probe").first().click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export for Anki" }).click()]);
  expect(dl.suggestedFilename()).toBe("Anki-probe.anki.txt");
  const text = await readFile(await dl.path(), "utf8");
  expect(text).toContain("#guid column:1");
  expect(text).toContain('"card-1"\t"Probe \\(x^2\\)"\t"Back ""quoted"""\t"lumen limits"');
  record("A set exports as an Anki text file with the card ID as GUID, converted math and quoted fields");
  await ctx.close();
}
expect(errors.filter((e) => !/favicon|ERR_FAILED|404 .*\/(favicon|icon|manifest)/.test(e))).toEqual([]);
await browser.close();
await writeFile(`${OUT}/emt-quiz-verification.json`, JSON.stringify({ date: new Date().toISOString(), origin: base, note: "Isolated in-memory Chrome contexts; synthetic data only; not human acceptance.", results }, null, 2));
console.log("ALL PASSED", results.length);
