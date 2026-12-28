// Browser proof for the EMT quiz runner and builders. Isolated in-memory Chrome contexts,
// synthetic data only (generate with: EMT_PROOF_OUT=work/emt-proof npx vitest run src/emt-proof-fixture.test.ts).
// Run through emt-quiz-proof.mjs, which owns Chrome setup and cleanup.
import { chromium } from "playwright";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { expect } from "@playwright/test";
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { text as readText } from "node:stream/consumers";
const base = (process.env.LUMEN_URL || "http://127.0.0.1:5192").replace(/\/$/, "");
const FIX = "work/emt-proof";
const results = [], errors = [];
const record = (name, detail = "") => { results.push({ name, status: "passed", detail }); console.log("PASS", name); };
// work/ is Git-ignored; copy files to outputs/ only to record dated evidence.
const OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output";
await mkdir(OUT, { recursive: true });
const endpoint = new URL(import.meta.url).searchParams.get("endpoint");
if (!endpoint) throw new Error("Run the EMT proof through emt-quiz-proof.mjs");
const browser = await chromium.connect(endpoint);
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
    const target = page.getByLabel("Exam profile");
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

// Let a backgrounded tab skip warning thresholds, then wake after the deadline.
{
  const { ctx, page } = await fresh();
  await restore(page, `${FIX}/emt-synthetic.lumen.zip`);
  await nav(page, "Practice quizzes");
  await page.getByLabel("Quiz length").fill("2");
  await page.getByLabel("Exam: answers and rationales after submit").check();
  await page.getByLabel("Time limit").fill("6");
  await page.clock.install();
  await page.getByRole("button", {name: "Start quiz", exact: true}).click();
  await expect(page.getByRole("timer", {name: "Time remaining"})).toBeVisible();
  await page.getByRole("button", {name: "Review", exact: true}).click();
  await page.clock.fastForward(65_000);
  await expect(page.getByText("Five minutes remain.", {exact:true})).toBeAttached();
  await page.clock.fastForward(240_000);
  await expect(page.getByText("One minute remains.", {exact:true})).toBeAttached();
  await page.clock.fastForward(65_000);
  await expect(page.getByRole("heading", {name: "0 of 2 correct"})).toBeVisible();
  const disk = await store(page);
  const recent = Object.entries(disk).filter(([key]) => key.startsWith("run:")).map(([, value]) => value)
    .find(run => run.deadline && run.deadline <= run.submitted && run.items.length === 2);
  expect(recent?.attemptIds).toHaveLength(2);
  await page.reload();
  await saved(page);
  expect((await store(page))[`run:${recent.id}`]).toEqual(recent);
  record("A timed exam announces crossed warning thresholds, submits from review on wake and preserves the single submitted result after reload");
  await ctx.close();
}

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

// Follow one actual miss across citation return, restart and a later independent answer.
{
  const { ctx, page } = await fresh({ width: 390, height: 844 });
  await restore(page, `${FIX}/emt-synthetic.lumen.zip`);
  await openSidebarPage(page, "Practice quizzes");
  { const customize = page.locator("details.quiz-customize"); await customize.waitFor({ state: "attached" }); if (!await customize.evaluate(e => e.open)) await customize.locator(":scope > summary").click(); }
  const builder = page.getByRole("region", { name: "Build a practice session" });
  const shuffle = builder.getByLabel("Shuffle questions before selecting the session");
  await expect(shuffle).toBeChecked();
  await shuffle.uncheck();
  await builder.getByLabel("Question format").selectOption("fill-blank");
  await builder.getByLabel("Questions in session").fill("1");
  await builder.getByLabel("Session feedback").selectOption("test");
  await builder.getByLabel(/Time limit/).fill("181");
  await expect(builder.getByRole("button", { name: "Start test" })).toBeDisabled();
  await expect(builder.getByRole("alert")).toHaveText("Choose a time limit from 0 to 180 minutes.");
  await builder.getByLabel("Session feedback").selectOption("practice");
  await expect(builder.getByRole("button", { name: "Start practice" })).toBeEnabled();
  await builder.getByRole("button", { name: "Start practice", exact: true }).click();
  const prompt = await page.locator(".quiz-card").getByText(/SYNTHETIC fill \d+/).first().innerText();
  await page.getByLabel("Your answer", { exact: true }).fill("shape");
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  const feedback = page.locator(".quiz-result");
  await expect(feedback).toContainText("Not correct");
  await expect(feedback.getByRole("list", { name: "Your submitted answer" })).toHaveText("shape");
  await feedback.getByRole("button", { name: /Read source/ }).click();
  const cited = page.getByRole("region", { name: "Cited passage", exact: true });
  await expect(cited.locator("blockquote")).toHaveText("Widgets are sorted by color.");
  await expect(page.getByText(/SYNTHETIC SOURCE\. This is an engineering fixture/).first()).toBeVisible();
  await page.getByRole("button", { name: "Return to quiz" }).click();
  await expect(feedback).toContainText("shape");
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: /Review missed answers for / }).click();
  await expect(page.getByRole("heading", { name: "Answer review" })).toBeFocused();
  await expect(page.getByLabel("Result review filter")).toHaveValue("missed");
  await expect(page.locator(".quiz-review")).toHaveCount(1);
  await expect(page.locator(".quiz-review")).toContainText("shape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, "missed-answer-review-phone");
  const beforeRetry = await store(page);
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  await expect(builder.getByLabel("Question format")).toHaveValue("fill-blank");
  await expect(builder.getByLabel("Questions in session")).toHaveValue("1");
  const progress = builder.getByRole("region", { name: "Selected topic progress" });
  await expect(progress).toContainText("1 missed last time");
  await builder.getByLabel("Practice history").selectOption("missed");
  await expect(builder.getByLabel("Question format").locator('option[value="fill-blank"]')).toHaveText(/\(1\)$/);
  await expect(builder.getByLabel("Question format").locator('option[value="numeric"]')).toHaveJSProperty("disabled", true);
  await expect(builder.getByRole("status").filter({ hasText: "matching reviewed" })).toContainText("1 matching reviewed question");
  await expect(page.getByRole("region", { name: "Due today" })).toContainText("Next question review");
  await saved(page);
  await page.clock.setFixedTime(new Date(Date.now() + 25 * 60 * 60 * 1000));
  await page.reload();
  await openSidebarPage(page, "Practice quizzes");
  // Customize stays open in this tab after a reload.
  await expect(page.locator("details.quiz-customize")).toHaveAttribute("open", "");
  await expect(builder.getByLabel("Practice history")).toHaveValue("missed");
  await expect(shuffle).not.toBeChecked();
  await expect(builder.getByLabel("Question format")).toHaveValue("fill-blank");
  record("The question builder restores its filters and count after citation return and reload, and a hidden test timer does not block practice");
  await expect(page.getByRole("button", { name: "Review due questions (1)" })).toBeVisible();
  await openSidebarPage(page, "Study");
  await page.getByRole("button", { name: "Review due questions (1)" }).click();
  await expect(page.locator(".quiz-card")).toContainText(prompt);
  await expect(page.getByLabel("Your answer", { exact: true })).toHaveValue("");
  await page.getByLabel("Your answer", { exact: true }).fill("color");
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(feedback.getByRole("heading")).toContainText("Correct · independent response");
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  const afterRetry = await store(page);
  expect(countKeys(afterRetry, "qattempt:")).toBe(2);
  for (const [key, value] of Object.entries(beforeRetry)) {
    if (key.startsWith("qattempt:") || key.startsWith("run:")) expect(afterRetry[key]).toEqual(value);
  }
  record("Phone-width miss, exact answer, source return, reload and later independent scheduled retry preserve both attempts");
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  await builder.getByLabel("Practice history").selectOption("correct");
  await expect(builder.getByRole("status").filter({ hasText: "matching reviewed" })).toContainText("1 matching reviewed question");
  await expect(progress).toContainText("100%");
  await builder.getByLabel("Practice history").selectOption("missed");
  await expect(builder.getByRole("status").filter({ hasText: "matching reviewed" })).toContainText("0 matching reviewed questions");
  await page.getByLabel("Exam profile").selectOption("emt");
  await page.getByLabel("Which questions").selectOption("correct");
  await expect(page.getByRole("status", {name: "Exam builder preview"})).toContainText("1 of 10");
  await page.getByLabel("Which questions").selectOption("missed");
  await expect(page.getByRole("button", {name: "Start quiz", exact:true})).toBeDisabled();
  await page.getByLabel("Quiz length").fill("2.5");
  await expect(page.getByRole("status", {name: "Exam builder preview"})).toContainText("whole number");
  await expect(page.getByRole("button", {name: /Start targeted practice/})).toBeDisabled();
  await expect(page.getByRole("button", {name: /Start chapter practice/})).toBeDisabled();
  await page.getByLabel("Quiz length").fill("10");
  await page.getByLabel("Mock exam length").fill("0");
  await expect(page.getByRole("button", {name: /Start mock exam/})).toBeDisabled();
  await expect(page.getByRole("alert").filter({hasText: "whole number"})).toBeVisible();
  record("Fractional practice lengths and out-of-range mock lengths cannot launch another exam mode");
  record("The exam builder previews the actual selection and respects the latest retry outcome before starting");
  record("Topic accuracy and latest-correct practice follow the independent retry while keeping the earlier miss in history");
  await ctx.close();
}

{
  const { ctx, page } = await fresh();
  await restore(page, `${FIX}/transfer-synthetic.lumen.zip`);
  await openSidebarPage(page, "Practice quizzes");
  await page.getByText("Past quizzes and results", { exact: true }).click();
  await page.getByRole("button", { name: "Review results: Synthetic transfer questions" }).click();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await page.getByRole("button", { name: /Practice .*Identify scene hazards/ }).click();
  await expect(page.locator(".quiz-card")).toContainText("A synthetic scene has an entry hazard.");
  await page.getByRole("button", { name: "Cross out option 2" }).click();
  await saved(page);
  await page.reload();
  if (!(await page.getByRole("button", { name: "Restore option 2" }).count())) {
    await openSidebarPage(page, "Practice quizzes");
    await page.getByRole("button", { name: /Resume .*Transfer practice/ }).click();
  }
  await expect(page.getByRole("button", { name: "Restore option 2" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Restore option 2" }).click();
  await page.getByText("Check hazards", { exact: true }).click();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await expect(page.locator(".quiz-result h3")).toContainText("Correct · independent response");
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  record("A missed result opens a different reviewed question for the same objective; crossed choices survive restart without affecting grading");
  await ctx.close();
}

// A due miss and one new reviewed question belong to the same course objective.
{
  const { ctx, page } = await fresh();
  await restore(page, `${FIX}/transfer-synthetic.lumen.zip`);
  async function openObjectivePractice() {
    await openSidebarPage(page, "Courses");
    await page.locator(".course-card").filter({ hasText: "Synthetic course" }).click();
    await page.getByRole("button", { name: "Quizzes", exact: true }).click();
  }
  await openObjectivePractice();
  const plan = page.getByRole("region", { name: "Recommended objective practice" });
  await expect(plan).toContainText("Identify scene hazards");
  await expect(plan).toContainText(/1 scheduled review due/);
  await expect(plan).toContainText(/1 current question not tried yet/);
  await plan.getByRole("button", { name: /^Start recommended practice/ }).click();
  await expect(page.getByRole("heading", { name: "Question 1 of 2" })).toBeVisible();
  await page.getByText("Check hazards", { exact: true }).click();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await page.getByRole("button", { name: /Read source/ }).click();
  await expect(page.getByRole("region", { name: "Cited passage" })).toBeVisible();
  const copiedCitation = page.url();
  await page.reload();
  await page.getByRole("button", { name: "Return to quiz" }).click();
  await expect(page).toHaveURL(/#page=courses&.*run=/);
  await expect(page.getByRole("heading", { name: "Question 1 of 2" })).toBeVisible();
  await expect(page.locator(".quiz-result")).toContainText("Correct");
  const copiedPage = await ctx.newPage();
  await copiedPage.goto(copiedCitation);
  await copiedPage.getByRole("button", { name: "Return to quiz" }).click();
  await expect(copiedPage).toHaveURL(/#page=courses&.*run=/);
  await expect(copiedPage.locator(".quiz-result")).toContainText("Correct");
  await copiedPage.close();
  record("Course citation returns to the checked course question after a reload or opening the copied citation");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Leave this quiz" }).click();
  await saved(page);
  await page.reload();
  await openObjectivePractice();
  await plan.getByRole("button", { name: "Resume course practice", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Question 2 of 2" })).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Question 2 of 2" })).toBeVisible();
  await page.getByText("Check hazards", { exact: true }).click();
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "2 of 2 correct" })).toBeVisible();
  await page.getByRole("button", { name: "Back to course practice" }).click();
  await expect(plan.getByRole("button", { name: /^Start recommended practice/ })).toHaveCount(0);
  const objectivePicker = page.getByLabel("Course practice objective");
  const hazards = objectivePicker.getByRole("option", { name: /Identify scene hazards/ });
  await objectivePicker.selectOption(await hazards.getAttribute("value"));
  await expect(page.getByRole("status", { name: "Latest-answer accuracy" })).toContainText("2/2");
  await page.getByLabel("Which linked questions").selectOption("correct");
  await expect(page.getByRole("button", { name: "Practice reviewed questions (2)" })).toBeEnabled();
  await page.getByLabel("Which linked questions").selectOption("missed");
  await expect(page.getByRole("button", { name: "Practice reviewed questions (0)" })).toBeDisabled();
  record("Course recommendation combines due and new reviewed questions, resumes after reload and clears after completion");
  await openSidebarPage(page, "Question collections");
  await page.getByRole("button", { name: /Synthetic transfer questions · test/ }).click();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await page.getByRole("button", { name: /Read source/ }).click();
  const collectionCitation = page.url();
  const collectionTab = await ctx.newPage();
  await collectionTab.goto(collectionCitation);
  await collectionTab.getByRole("button", { name: "Return to quiz" }).click();
  await expect(collectionTab).toHaveURL(/#page=questions&.*run=/);
  await expect(collectionTab.locator(".quiz-review")).toHaveCount(1);
  await collectionTab.getByRole("button", { name: "Back to question collections" }).click();
  await expect(collectionTab.getByRole("heading", { name: "Synthetic transfer questions", level: 2, exact: true })).toBeVisible();
  await collectionTab.close();
  record("A copied citation from collection results reopens the reviewed answer and returns to its collection");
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
const examQuestions = page.getByRole("list", { name: "Questions", exact: true });
await page.getByLabel("Exam review questions").selectOption("unanswered");
await expect(examQuestions.getByRole("button")).toHaveCount(3);
await page.getByLabel("Exam review questions").selectOption("flagged");
await expect(examQuestions.getByRole("button")).toHaveCount(1);
await examQuestions.getByRole("button", { name: "Question 1: answered, flagged" }).click();
await expect(page.getByRole("heading", { name: "Question 1 of 4" })).toBeFocused();
await page.getByRole("button", { name: "Review", exact: true }).click();
await page.getByLabel("Exam review questions").selectOption("all");
record("Before submission, a learner can find unanswered questions and return to a flagged answer without revealing its grade");
await shot(page, "emt-quiz-review-desktop");
record("Exam mode: timer, no check button, flag key, review screen counts");
await saved(page);
await saved(page); await page.reload(); await saved(page);
await expect(page.getByRole("heading", { name: /Question \d of 4|Review before/ })).toBeVisible();
record("An open exam reopens in the runner after reload (active test redirect)");
// A running exam owns the page: the Practice tabs are hidden, so the way back is the sidebar verb.
const practiceVerb = page.locator("#workspace-side").getByRole("button", { name: "Practice", exact: true });
if (await page.getByRole("button", { name: "Toggle navigation" }).isVisible()) await page.getByRole("button", { name: "Toggle navigation" }).click();
await practiceVerb.click();
await expect(page.getByRole("heading", { name: /Question \d of 4|Review before/ })).toBeVisible();
await expect(page.locator(".beside")).toHaveCount(0);
if (await page.getByRole("button", { name: "Review", exact: true }).count()) await page.getByRole("button", { name: "Review", exact: true }).click();
await page.getByRole("button", { name: "Submit exam" }).click();
await expect(page.getByRole("alertdialog", { name: "Submit with incomplete answers?" })).toBeVisible();
await page.getByRole("button", { name: "Submit incomplete exam", exact: true }).click();
await expect(page.getByRole("heading", { name: /of 4 correct/ })).toBeVisible();
await page.getByRole("button", { name: "Review unfinished responses (3)" }).click();
await expect(page.getByLabel("Result review filter")).toHaveValue("unfinished");
await expect(page.locator(".quiz-review")).toHaveCount(3);
await expect(page.getByRole("heading", { name: "Answer review" })).toBeFocused();
record("Submitted exam opens the three unfinished responses directly and preserves the original score");
await page.getByLabel("Result review filter").selectOption("all");
await expect(page.locator(".quiz-review").first()).toContainText("Correct answer");
record("Submit then review answers shows key and rationale per option");
await page.getByRole("button", { name: "Back to quizzes" }).click();
await nav(page, "Practice quizzes");
await page.getByLabel("Exam profile").selectOption("course");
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
expect(t).toMatch(/^(1:59:[0-5][0-9]|2:00:00)$/); // A 120-minute exam reads in hours.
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
await page.getByText("Full blueprint and format counts", { exact: true }).click();
await expect(page.getByRole("region", { name: "Coverage" })).toContainText("Virginia (outside NREMT)");
await expect(page.getByRole("region", { name: "Coverage" })).toContainText("30");
await shot(page, "emt-coverage-desktop");
record("Coverage grid lists domains with weights and keeps Virginia apart");
await page.getByRole("tab", { name: "Items" }).click();
const itemList = page.getByRole("region", { name: "Items", exact: true });
const itemRange = itemList.getByRole("status");
await expect(itemRange).toHaveText(/^Questions 1–40 of /);
const firstPrompt = await itemList.locator("article").first().innerText();
await itemList.getByRole("navigation", { name: "Question list pages", exact: true }).getByRole("button", { name: "Next questions" }).click();
await expect(itemRange).toHaveText(/^Questions 41–80 of /);
expect(await itemList.locator("article").first().innerText()).not.toBe(firstPrompt);
await itemList.getByRole("navigation", { name: "Question list pages, bottom" }).getByRole("button", { name: "Next questions" }).click();
await expect(itemList.getByRole("heading", { name: "Item status and audit" })).toBeFocused();
await expect(itemRange).toHaveText(/^Questions 81–120 of /);
await page.getByLabel("Search questions").fill("no-such-fixture-question");
await expect(itemRange).toHaveText("No questions match these filters.");
await page.getByLabel("Search questions").fill("");
await expect(itemRange).toHaveText(/^Questions 1–40 of /);
record("The question bank opens later pages and resets to the first page when a search clears");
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
// Drafts are discoverable immediately, ahead of author/import tools.
const drafts = page.locator("details", { hasText: "Manage unfinished drafts" });
await expect(drafts).toHaveAttribute("open", "");
const importedDraft = drafts.getByRole("button", { name: "Review SYNTHETIC import batch", exact: true });
await expect(importedDraft).toBeVisible();
await expect(importedDraft.locator("..")).toContainText("3 questions");
await expect(drafts).not.toContainText("Imported in background");
await importedDraft.click();
await expect(page.getByText("Advisory checks")).toBeVisible();
await page.getByRole("button", { name: "Save questions" }).click();
await expect(page.getByRole("alert")).toContainText(/draft/i);
record("Saving draft questions as a reviewed collection is refused until the learner promotes them");
await page.getByRole("button", {name: "Leave draft", exact: true}).click();
const template = JSON.parse(await readFile(`${FIX}/synthetic-import.draft.json`, "utf8"));
const batch = { ...template, id: "paged-authoring", title: "Synthetic paged draft", items:
  Array.from({length: 16}, (_, i) => ({ ...template.items[0], id: `author-paged-${i}`, prompt: `Synthetic draft question ${i + 1}.` })) };
const fileInput = page.getByLabel("Authoring draft file");
if (!await fileInput.isVisible()) await page.getByText("Import questions and reviewed collections", { exact:true }).click();
await fileInput.setInputFiles({ name: "synthetic-paged.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(batch)) });
await expect(page.getByRole("status").filter({hasText:"added as drafts"})).toContainText("16 question(s) added");
const pagedDraft = drafts.getByRole("button", {name: "Review Synthetic paged draft", exact:true});
await expect(pagedDraft).toBeVisible();
await expect(drafts.getByRole("button", { name: /^Review / }).first()).toHaveText("Review Synthetic paged draft");
await expect(pagedDraft.locator("..")).toContainText("16 questions");
record("Unfinished drafts are visible without expansion, newest first, with question counts and no false background provenance");
await pagedDraft.click();
await expect(page.getByLabel("Question prompt", {exact:true})).toHaveCount(8);
await page.getByRole("navigation", {name:"Draft question pages, bottom"}).getByRole("button", {name:"Next questions"}).click();
await expect(page.getByLabel("Question prompt", {exact:true}).first()).toHaveValue("Synthetic draft question 9.");
await page.getByText("Advisory checks", {exact: true}).click();
await expect(page.getByRole("list", {name:"Advisory checks"})).toContainText("Question 9");
await page.getByLabel("Question prompt", {exact:true}).first().fill("Synthetic edited on the second page.");
await page.getByRole("button", {name:"Recheck draft"}).click();
await expect(page.getByRole("list", {name:"Advisory checks"})).toBeVisible();
await page.getByRole("button", {name:"Add question", exact:true}).click();
await expect(page.getByRole("heading", {name:/Question 17/})).toBeFocused();
await expect(page.getByLabel("Question prompt", {exact:true})).toHaveCount(1);
await page.getByRole("button", {name:"Remove question 17"}).click();
await expect(page.getByLabel("Question prompt", {exact:true}).first()).toHaveValue("Synthetic edited on the second page.");
const authorState = await store(page);
const retained = Object.entries(authorState).find(([key, value]) => key.startsWith("draft:") && value.collectionId === batch.id);
expect(JSON.parse(retained[1].body).items.map(q => q.id)).toEqual(batch.items.map(q => q.id));
expect(JSON.parse(retained[1].body).items[8].prompt).toBe("Synthetic edited on the second page.");
record("Editing a 16-question draft mounts eight editors, opens the newly added question and preserves saved changes when its last page disappears");
// backup then restore into a fresh profile
await nav(page, "Settings & backup");
await expect(page.locator(".strip-pill")).toHaveAttribute("data-tip", /No backup recorded from this device yet/);
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download complete backup/ }).click()]);
await expect(page.locator(".strip-pill")).toHaveCount(0);
await expect(page.getByRole("status").filter({ hasText: "Backup download started today, but Lumen can't tell whether the file was kept" })).toBeVisible();
record("Backup nudge shows before the first backup and rests for the day after a download, which is not counted as kept");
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
  // Dark until the learner picks light, and the pick takes at once.
  await expect(c.page.locator("[data-theme=dark]").first()).toBeAttached();
  await c.page.getByRole("button", { name: "Check answer" }).click();
  await shot(c.page, "emt-quiz-dark-phone");
  await c.page.evaluate(() => document.querySelector('[aria-label="Toggle theme"]').click());
  await expect(c.page.locator("[data-theme=light]").first()).toBeAttached();
  await shot(c.page, "emt-quiz-light-phone");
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
  await expect(page.getByRole("button", { name: "Start quiz", exact: true })).toBeDisabled();
  await expect(page.getByRole("status", { name: "Exam builder preview" })).toContainText("No reviewed or verified questions match");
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
  const drafts = page.locator("details", { hasText: "Manage unfinished drafts" });
  await expect(drafts).toHaveAttribute("open", "");
  await drafts.getByRole("button", { name: "Review SYNTHETIC import batch", exact: true }).click();
  if (!await page.locator(".question-extras").first().getAttribute("open").then((v) => v !== null)) await page.locator(".question-extras > summary").first().click();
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
  const text = await readText(await dl.createReadStream());
  expect(text).toContain("#guid column:1");
  expect(text).toContain('"card-1"\t"Probe \\(x^2\\)"\t"Back ""quoted"""\t"lumen limits"');
  record("A set exports as an Anki text file with the card ID as GUID, converted math and quoted fields");
  await ctx.close();
}
expect(errors.filter((e) => !/favicon|ERR_FAILED|404 .*\/(favicon|icon|manifest)/.test(e))).toEqual([]);

export async function writeReport() {
  await writeFile(`${OUT}/emt-quiz-verification.json`, JSON.stringify({ date: new Date().toISOString(), origin: base, note: "Isolated in-memory Chrome contexts; synthetic data only; not human acceptance.", results }, null, 2));
  console.log("ALL PASSED", results.length);
}
