// Build first. Every journey uses a fresh Chrome context and an isolated preview origin.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { preview } from "vite";
import { fresh } from "../../src/desk/walk/common.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const root = "studio/examples/rehearsal";
const out = "work/rehearsal/p6";
const base = "http://127.0.0.1:5266/";
const viewport = { width: 1280, height: 850 };
const manifest = JSON.parse(await readFile(root + "/study-lab.course.json", "utf8"));
const [vocabulary] = manifest.lessons;
const lessonOf = id => manifest.lessons.find(l => l.id === id);
const timing = lessonOf("timing"), tickets = lessonOf("tickets");
const dispatch = await readFile(root + "/dispatch-handoff.md", "utf8");

await mkdir(out, { recursive: true });
const fixture = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/rehearsal/lesson.test.ts"], {
  stdio: "inherit", env: { ...process.env, REHEARSAL_PROOF_OUT: out },
});
if (fixture.status !== 0) throw new Error("Could not generate the matched Desk backup.");

const server = await preview({ preview: { host: "127.0.0.1", port: 5266, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });

const button = (page, name) => page.getByRole("button", { name, exact: true });
const card = page => page.getByRole("region", { name: "Current item" });
const cue = (page, term) => card(page).getByRole("heading", { name: term, exact: true });
const saved = page => expect(page.locator(".save-bar")).toContainText("Saved on this device");
const capture = (page, name) => page.screenshot({ path: out + "/" + name + ".png", animations: "disabled" });

async function controlled(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

async function openCourse(page, start = true) {
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await button(page, start ? "Start file study" : "Resume file study").click();
}

async function selectLesson(page, title) {
  await page.getByRole("group", { name: "Course lessons" }).getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function place(page, token, bin) {
  const sort = page.getByRole("region", { name: "Independent sort" });
  await sort.getByRole("button", { name: token, exact: true }).click();
  await sort.getByRole("button", { name: "Place selected token in " + bin, exact: true }).click();
  await expect(sort.getByRole("region", { name: bin, exact: true })).toContainText(token);
}

// Pick the keyed option for whatever case is on screen, found by its stem, then check it.
async function answerFromKey(page, lesson) {
  const stem = (await page.locator(".choice-lab legend").innerText()).trim();
  const q = lesson.questions.find(entry => entry.prompt === stem);
  if (!q) throw new Error("Unknown stem: " + stem);
  await page.getByRole("radio", { name: q.options.find(o => o.id === q.key).label }).check();
  await button(page, "Check answer").click();
  return q;
}

async function importFiles(page, files) {
  await page.locator(".rehearsal input[type=file]").setInputFiles(files);
}

async function upgradeJourney() {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const click = name => button(page, name).click();
  try {
    await openCourse(page);
    await expect(cue(page, "预订")).toBeVisible();
    const earlier = structuredClone(manifest);
    earlier.lessons = earlier.lessons.slice(0, 2);
    earlier.lessons[0].items[0].exampleMeaning = "My own wording.";
    const asFile = course => ({ name: "earlier.course.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(course)) });
    await importFiles(page, [asFile(earlier)]);
    await click("Save course revision");
    await click("Recall meaning");
    const draft = page.getByRole("textbox", { name: "What does this mean here?" });
    await draft.fill("reserve");
    await click("Review new sample lessons");
    await expect(page.locator(".rehearsal-review")).toContainText("2 added lessons");
    await click("Save course revision");
    await expect(draft).toHaveValue("reserve");
    await selectLesson(page, "Compare 才 and 就");
    await click("Try multiple choice");
    await page.getByRole("radio", { name: /就/ }).check();
    const edit = structuredClone(manifest);
    edit.lessons[2].questions[0].key = "cai";
    await importFiles(page, [asFile(edit)]);
    await expect(page.locator(".rehearsal-review")).toContainText("1 changed answer keys");
    await click("Save course revision");
    await expect(button(page, "Use latest revision")).toHaveCount(0);
    await click("Check answer");
    await expect(page.locator(".choice-lab")).toContainText("Correct. Answered without help.");
    await click("Use latest revision");
    await expect(page.locator(".choice-lab")).toContainText("0 checks on this revision");
    await selectLesson(page, "Draw two tickets");
    await click("Try multiple choice");
    await click("Review example with help");
    await importFiles(page, [asFile({ ...edit, title: "Local study examples revised" })]);
    await click("Save course revision");
    await click("Use latest revision");
    await click("Try multiple choice");
    await expect(page.locator(".choice-lab")).toContainText("Example or source opened · assisted");
    await selectLesson(page, "At the train station");
    await expect(draft).toHaveValue("reserve");
    console.log("PASS Earlier sample review, retained draft, answer checked against original key and fresh revision.");
  } finally { await context.close(); }
}

async function transferJourney() {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const click = name => button(page, name).click();
  const lab = page.locator(".choice-lab");
  const stem = () => page.locator(".choice-lab legend");
  const sameAs = prompt => prompt.normalize("NFKC").toLowerCase().replace(/[.,;:!?'"()]/g, "").replace(/\s+/g, " ");
  try {
    await openCourse(page);
    await controlled(page);
    await selectLesson(page, "Draw two tickets");
    // Explore the worked pair, then ask for help on the first case.
    await click("Put it back");
    await expect(lab).toContainText("4/25");
    await click("Keep the first out");
    await expect(lab).toContainText("2/20");
    await click("Put it back");
    await saved(page);
    await page.getByText("Today", { exact: true }).first().click();
    await expect(page.locator("#today-file-position")).toContainText("Worked example · ticket put back");
    await click("Resume file study");
    await expect(lab).toContainText("4/25");
    await click("Keep the first out");
    await expect(lab).toContainText("2/20");
    await click("Try multiple choice");
    const [keep] = tickets.questions;
    await expect(stem()).toHaveText(keep.prompt);
    await click("Review example with help");
    await expect(lab.getByRole("heading", { name: "Worked example" })).toBeVisible();
    await click("Try multiple choice");
    await expect(stem()).toHaveText(keep.prompt);
    await answerFromKey(page, tickets);
    await expect(lab).toContainText("Example or source opened · assisted");
    await expect(lab).toContainText("1 check on this revision · 1 assisted");
    await capture(page, "20-assisted-first-case");
    // Leave for Today and come back. The card says how far the drill got and how the last answer went.
    await saved(page);
    await page.getByText("Today", { exact: true }).first().click();
    await expect(page.locator("#today-file-position")).toContainText("Answer feedback · 1 of 6 cases checked · last answer correct");
    await click("Resume file study");
    await expect(lab).toContainText("Example or source opened · assisted");

    // The author renames the answered case (new ID, reordered options, new option IDs, lower case) and adds a case
    // that changes the deciding fact (nine tickets instead of six). The whole edit is accepted offline.
    const relabeled = {
      ...keep, id: "keep-renamed", prompt: keep.prompt.toLowerCase().replace("?", " ?"),
      options: [...keep.options].reverse().map(o => ({ ...o, id: "r-" + o.id })), key: "r-" + keep.key,
    };
    const nine = {
      id: "keep-nine", key: "keep", prompt: "Three of nine tickets have stars. You draw two without returning the first. Which calculation gives the chance of two stars?",
      options: [
        { id: "keep", label: "3/9 × 2/8", rationale: "After a first star, two stars remain among eight tickets.", setting: -1 },
        { id: "put", label: "3/9 × 3/9", rationale: "This works when you return the first ticket. Then all nine are available again.", setting: 1 },
        { id: "mix", label: "3/9 × 2/9", rationale: "Two stars is right, but nine tickets is not: the first ticket is gone." },
      ],
    };
    const edit = structuredClone(manifest);
    const lesson = edit.lessons.find(l => l.id === "tickets");
    lesson.questions = [relabeled, ...lesson.questions.slice(1), nine];
    await saved(page);
    await context.setOffline(true);
    await page.reload();
    await expect(lab).toContainText("Example or source opened · assisted");
    await importFiles(page, [{ name: "edit.course.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(edit)) }]);
    await click("Save course revision");
    await expect(page.getByText("This session is on an earlier course revision.")).toBeVisible();
    await expect(lab).toContainText("1 check on this revision");
    await click("Use latest revision");
    await expect(lab).toContainText("0 checks on this revision");

    // The renamed copy is not offered as new. The next case is a different, unseen one, and it is answered alone.
    await click("Try another case");
    await expect(stem()).not.toHaveText(relabeled.prompt);
    await expect(stem()).toHaveText(tickets.questions[1].prompt);
    await answerFromKey(page, tickets);
    await expect(lab).toContainText("Answered without help.");
    await capture(page, "21-unseen-after-help");
    await click("Return to example");

    // The case that changed the deciding fact counts as new. A wrong choice explains itself and links back to the example.
    const seen = [];
    for (let guard = 0; guard < 8; guard++) {
      await click("Try another case");
      const text = await stem().innerText();
      seen.push(text);
      if (text === nine.prompt) break;
      await answerFromKey(page, { questions: [...tickets.questions, nine] });
      await click("Return to example");
    }
    expect(seen.at(-1)).toBe(nine.prompt);
    expect(seen.map(sameAs)).not.toContain(sameAs(relabeled.prompt));
    await page.getByRole("radio", { name: "3/9 × 3/9" }).check();
    await click("Check answer");
    await expect(lab).toContainText("That choice doesn’t fit this case. Answered without help.");
    await expect(lab).toContainText("This works when you return the first ticket. Then all nine are available again.");
    await capture(page, "22-wrong-answer-reasoning");
    await click("Show when my choice fits");
    await expect(lab).toContainText("4/25");
    await expect(lab.getByRole("heading", { name: "Worked example" })).toBeVisible();

    // Everything is now seen once, so the next case is the renamed copy, and it is not independent evidence.
    await click("Repeat a case");
    await expect(stem()).toHaveText(relabeled.prompt);
    await page.getByRole("radio", { name: relabeled.options.find(o => o.id === relabeled.key).label }).check();
    await click("Check answer");
    await expect(lab).toContainText("Seen before, after help. Not counted as independent.");
    await expect(lab).not.toContainText("Answered without help");
    await capture(page, "23-renamed-copy-seen-before");
    // The footer tells the same story as the label: the help happened on an earlier revision.
    await expect(lab).toContainText("7 checks on this revision · 0 assisted · 1 earlier on other revision (1 assisted)");
    // The learner's own choice reads as selected in review, not only in the text.
    const mine = page.getByRole("radio", { name: relabeled.options.find(o => o.id === relabeled.key).label });
    await expect(mine).toBeChecked();
    expect(await mine.evaluate(el => getComputedStyle(el).backgroundImage)).toContain("radial-gradient");

    // A second edit under unchanged IDs. Capitals on one stem are cosmetic and stay seen. Another case keeps its ID but
    // changes its key and what it asks, so it is a new question.
    const second = structuredClone(edit);
    const again = second.lessons.find(l => l.id === "tickets").questions;
    const cosmetic = again.find(q => q.id === "return");
    cosmetic.prompt = cosmetic.prompt.toUpperCase();
    const reworded = again.find(q => q.id === "single");
    reworded.prompt = reworded.prompt.replace("only one has a star", "a single ticket has a star");
    const changed = again.find(q => q.id === "eight");
    changed.prompt = "A bag holds 8 tickets and 3 have stars. The first star is read and put back before the second draw. What is the chance of two stars?";
    changed.key = "put";
    changed.options.find(o => o.id === "put").rationale = "The ticket went back, so all eight tickets and all three stars are there again.";
    changed.options.find(o => o.id === "keep").rationale = "This is for keeping the first star out. Here it went back.";
    changed.options.find(o => o.id === "mix").rationale = "Seven tickets and three stars mixes the two rules.";
    await importFiles(page, [{ name: "second.course.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(second)) }]);
    await click("Save course revision");
    await click("Use latest revision");
    await click("Try another case");
    await expect(stem()).toHaveText(changed.prompt);
    await answerFromKey(page, { questions: again });
    await expect(lab).toContainText("Answered without help.");
    await capture(page, "24-changed-key-same-id-is-new");
    let reached = false;
    for (let guard = 0; guard < 8 && !reached; guard++) {
      await click("Return to example");
      await click("Repeat a case");
      reached = (await stem().innerText()) === cosmetic.prompt;
      await answerFromKey(page, { questions: again });
    }
    expect(reached).toBe(true);
    await expect(lab).toContainText("Seen before");
    await expect(lab).not.toContainText("Answered without help");
    await expect(lab).not.toContainText("Edited since you answered");
    await capture(page, "25-cosmetic-edit-same-id-stays-seen");
    // A reworded stem with the same options and key is also seen, and the page says it was edited instead of guessing.
    expect(reworded.prompt).not.toBe(tickets.questions.find(q => q.id === "single").prompt);
    for (let guard = 0, found = false; guard < 8 && !found; guard++) {
      await click("Return to example");
      await click("Repeat a case");
      found = (await stem().innerText()) === reworded.prompt;
      await answerFromKey(page, { questions: again });
    }
    await expect(lab).toContainText("Seen before");
    await expect(lab).toContainText("Edited since you answered. It counts as seen because its options and key are unchanged.");
    await capture(page, "26-reworded-stem-flagged-edited");
    await context.setOffline(false);
    // A complete backup restored into an empty profile keeps the revisions, the checks and the seen-before reasoning.
    await saved(page);
    const frame = await lab.innerText();
    await openSidebarPage(page, "Settings & backup");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download complete backup" }).click()]);
    const backupPath = out + "/choice-backup.lumen.zip";
    await download.saveAs(backupPath);
    const empty = await browser.newContext({ viewport });
    try {
      const later = await empty.newPage();
      later.setDefaultTimeout(10_000);
      await later.goto(base);
      await openSidebarPage(later, "Settings & backup");
      await later.locator("input[type=file]").first().setInputFiles(backupPath);
      await button(later, "Restore validated backup").click();
      await saved(later);
      await later.getByText("Today", { exact: true }).first().click();
      await expect(later.locator("#today-file-position")).toContainText("cases checked");
      await button(later, "Resume file study").click();
      const restored = later.locator(".choice-lab");
      await expect(restored).toContainText("Seen before");
      await expect(restored).toContainText("Edited since you answered");
      expect(await restored.innerText()).toBe(frame);
      await later.screenshot({ path: out + "/28-restored-from-backup.png", animations: "disabled" });
    } finally { await empty.close(); }
    console.log("PASS Worked pair, help, offline edit with a renamed copy and a changed-fact case, unseen item after help, wrong-answer reasoning, seen-before and edited labels, and a complete backup restored into an empty profile with the same frame.");
  } finally { await context.close(); }
}

async function phoneReachJourney() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const inView = name => expect(button(page, name)).toBeInViewport({ ratio: 1 });
  try {
    await openCourse(page);
    await selectLesson(page, "Compare 才 and 就");
    await page.evaluate(() => window.scrollTo(0, 0));
    await inView("Try multiple choice");
    // The lab holds the hour fixed and the selected 8:00 says it is both the actual and the expected time.
    await page.getByRole("button", { name: /^8:00/ }).tap();
    await expect(page.getByRole("button", { name: "8:00 Actual · Expected" })).toBeVisible();
    await button(page, "Try multiple choice").tap();
    await page.evaluate(() => window.scrollTo(0, 0));
    await inView("Check answer");
    // Each radio sits beside its option text, not above it, so three options leave the action in reach.
    const radio = await page.getByRole("radio").first().boundingBox();
    const text = await page.locator(".choice-lab label span").first().boundingBox();
    expect(text.x).toBeGreaterThan(radio.x + radio.width - 1);
    expect(text.y).toBeLessThan(radio.y + radio.height);
    await page.getByRole("radio").first().check();
    await inView("Check answer");
    await button(page, "Check answer").tap();
    await page.evaluate(() => window.scrollTo(0, 0));
    await inView("Return to example");
    await capture(page, "27-phone-actions-within-reach");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    console.log("PASS Phone: Try multiple choice, Check answer and Return to example are on screen without scrolling; 8:00 reads Actual and Expected.");
  } finally { await context.close(); }
}

async function choiceJourney() {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const click = name => button(page, name).click();
  const lab = page.locator(".choice-lab");
  async function scan() {
    const { violations } = await new AxeBuilder({ page }).include(".choice-lab").analyze();
    expect(violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])])).toEqual([]);
  }
  try {
    await openCourse(page);
    await controlled(page);
    await click("Mark for repeat");
    await click("Repeat marked (1)");
    await selectLesson(page, "Compare 才 and 就");
    await expect(lab).toContainText("我八点才到");
    await click("9:00");
    await expect(lab).toContainText("我八点就到了");
    await saved(page);
    await capture(page, "10-timing");
    await scan();
    await click("Try multiple choice");
    await expect(lab.locator(".timing-line")).toHaveCount(0);
    await page.getByRole("radio", { name: /才/ }).check();
    await click("Original source");
    await expect(page.locator("#rehearsal-source-timing")).toBeFocused();
    await page.keyboard.press("Escape");
    await saved(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("radio", { name: /才/ })).toBeChecked();
    await click("Check answer");
    await expect(lab).toContainText("kept us waiting");
    await expect(lab).toContainText("1 assisted");
    await click("Show when my choice fits");
    await expect(lab).toContainText("我八点才到");
    await click("Try another case");
    await page.getByRole("radio", { name: /才/ }).check();
    await click("Check answer");
    await expect(lab).toContainText("Correct. Answered without help.");
    // Answer every remaining case. The offered order and each option position are shuffled, so read the key from the stem.
    for (let left = timing.questions.length - 2; left > 0; left--) {
      await click("Return to example");
      await click("Try another case");
      await answerFromKey(page, timing);
      await expect(lab).toContainText("Answered without help.");
    }
    await click("Return to example");
    await expect(button(page, "Repeat a case")).toBeVisible();
    await click("Repeat a case");
    await page.getByRole("radio", { name: /才/ }).check();
    await click("Check answer");
    await expect(lab).toContainText("Seen before");
    await expect(lab).toContainText("Not counted as independent");
    await expect(lab).not.toContainText("Answered without help");
    await click("Return to example");
    await selectLesson(page, "At the train station");
    await expect(cue(page, "预订")).toBeVisible();
    await expect(page.locator(".rehearsal-list li")).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await selectLesson(page, "Draw two tickets");
    await expect(lab).toContainText("2/20");
    await click("Put it back");
    await expect(lab).toContainText("4/25");
    await page.getByRole("slider", { name: "Inspect pair" }).press("End");
    await expect(lab).toContainText("Pair 100");
    await capture(page, "11-tickets-phone");
    await scan();
    await click("Try multiple choice");
    await page.getByRole("radio", {name: "3/6 × 2/5"}).check();
    await click("Check answer");
    await scan();
    await expect(lab).toContainText("Correct. Answered without help.");
    await click("Return to example");
    await expect(lab).toContainText("Pair 100");
    await expect(lab).toContainText("4/25");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    console.log("PASS Timing, assisted offline resume, contrasting case, repeat queue, paired draws, keyboard and phone return.");
  } finally {
    await context.close();
  }
}

async function journey() {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(10_000);
  const errors = [], localRequests = [];
  context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
  context.on("request", request => localRequests.push(request.url()));
  let page = await context.newPage();
  const progress = () => page.getByRole("region", { name: "Lesson progress" });
  try {
    await openCourse(page);
    await expect(cue(page, "预订")).toBeVisible();
    await controlled(page);
    await capture(page, "01-skim-from-today");
    for (const [index, word] of vocabulary.items.entries()) {
      await expect(cue(page, word.hanzi)).toBeVisible();
      await expect(card(page)).toContainText(word.meaning);
      if (["cai", "jiu"].includes(word.id)) await button(page, "Mark for repeat").click();
      if (index < vocabulary.items.length - 1) await page.keyboard.press("ArrowRight");
    }
    await expect(progress()).toContainText("12 of 12 seen");
    await expect(progress()).not.toContainText("unaided matches");
    await button(page, "Repeat marked (2)").click();
    await expect(cue(page, "才")).toBeVisible();
    await expect(page.locator(".rehearsal-list li")).toHaveCount(2);
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog").locator("#rehearsal-source-cai")).toBeFocused();
    await capture(page, "02-original-source");
    await page.keyboard.press("Escape");
    await expect(button(page, "Original source")).toBeFocused();
    await expect(cue(page, "才")).toBeVisible();
    await button(page, "Recall meaning").click();
    await expect(card(page).getByText("only then", { exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "What does this mean here?" }).fill("Not until");
    await button(page, "Check meaning").click();
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await button(page, "Next").click();
    await page.getByRole("textbox", { name: "What does this mean here?" }).fill("Already");
    await saved(page);
    await selectLesson(page, "Sort a dispatch handoff");
    await selectLesson(page, "At the train station");
    await expect(page.getByRole("textbox", { name: "What does this mean here?" })).toHaveValue("Already");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog").locator("#rehearsal-source-jiu")).toBeFocused();
    await button(page, "Back to study").click();
    await expect(page.getByRole("textbox", { name: "What does this mean here?" })).toHaveValue("Already");
    await button(page, "Check meaning").click();
    await expect(progress()).toContainText("1 assisted reveal");
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await saved(page);

    await selectLesson(page, "Sort a dispatch handoff");
    const bin = name => page.locator(".rehearsal-bins").getByRole("region", { name, exact: true });
    await expect(bin("North bin")).toContainText("Blue bag tag");
    await expect(bin("South bin")).toContainText("Gold tube tag");
    await button(page, "Gold tag").click();
    await expect(bin("North bin")).not.toContainText("bag");
    await expect(bin("South bin")).toContainText("Gold bag tag");
    await expect(bin("South bin")).toContainText("Gold tube tag");
    await expect(progress()).toContainText("2 of 2 worked examples seen");
    await capture(page, "03-change-one-tag");
    await button(page, "Try an independent sort").click();
    await expect(page.getByText("Gold bag tag", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Answer key", { exact: true })).toHaveCount(0);
    await place(page, "Blue case tag", "North bin");
    await expect(button(page, "Check placements")).toBeDisabled();
    await saved(page);
    await openSidebarPage(page, "Study");
    await expect(button(page, "Resume file study")).toBeVisible();
    await page.close();

    const changed = structuredClone(manifest);
    const altered = changed.lessons[0].items.find(word => word.id === "cai");
    const originalCopy = altered.exampleMeaning;
    altered.exampleMeaning = "It wasn’t until eight that I found the ticket gate.";
    changed.lessons[1].challenge.tokens.find(token => token.id === "case").label = "Gold case tag";
    changed.lessons[1].challenge.placements.case = "south";
    changed.lessons[1].challenge.reason = "All three tags are gold in this handoff, so everything goes South.";
    const malformed = structuredClone(changed);
    malformed.lessons[1].source = "dispatch-handoff.md#missing";
    const coursePath = out + "/study-lab.course.json";
    const sourcePath = out + "/dispatch-handoff.md";
    const invalidPath = out + "/invalid.course.json";
    await writeFile(coursePath, JSON.stringify(changed, null, 2) + "\n");
    await writeFile(sourcePath, dispatch + "\nRevision note: the second case now uses a gold tag.\n");
    await writeFile(invalidPath, JSON.stringify(malformed));
    await writeFile(out + "/file-change.txt", `Vocabulary copy changed\n- ${originalCopy}\n+ ${altered.exampleMeaning}\n\nIndependent case switched from blue/North to gold/South and the source gained the corresponding note.\n`);

    await context.setOffline(true);
    page = await context.newPage();
    await openCourse(page, false);
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
    await importFiles(page, [invalidPath, sourcePath]);
    await expect(page.locator(".rehearsal").getByRole("alert")).toContainText("Missing source dispatch-handoff.md#missing");
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await importFiles(page, [coursePath, sourcePath]);
    await expect(page.getByRole("region", { name: "Review course revision" })).toContainText("1 changed answer keys");
    await capture(page, "04-review-edit-offline");
    await button(page, "Save course revision").click();
    await expect(page.getByText(/finishing a sort on its original course revision/)).toBeVisible();
    await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
    await saved(page);
    await page.close();

    page = await context.newPage();
    await page.goto(base);
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await expect(page.getByText(/finishing a sort on its original course revision/)).toBeVisible();
    await expect(page.getByText("Answer key", { exact: true })).toHaveCount(0);
    await capture(page, "05-resume-original-sort-offline");
    await place(page, "Gold envelope tag", "South bin");
    await place(page, "Gold parcel tag", "South bin");
    await button(page, "Check placements").click();
    await expect(page.getByText(/All placements matched before help/)).toBeVisible();
    await expect(progress()).toContainText("1 of 1 unaided sorts matched");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog")).not.toContainText("Revision note");
    await page.keyboard.press("Escape");
    await button(page, "Return to worked example").click();
    await expect(button(page, "Gold tag")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Use latest revision").click();
    await expect(button(page, "Gold tag")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog")).toContainText("Revision note");
    await page.keyboard.press("Escape");
    await button(page, "Try an independent sort").click();
    await expect(button(page, "Gold case tag")).toBeVisible();
    await expect(page.getByText("0 of 3 tokens placed.")).toBeVisible();
    await button(page, "Original source").click();
    await button(page, "Back to study").click();
    await place(page, "Gold case tag", "South bin");
    await place(page, "Gold envelope tag", "South bin");
    await place(page, "Gold parcel tag", "South bin");
    await button(page, "Check placements").click();
    await expect(progress()).toContainText("1 assisted sort");
    await expect(progress()).toContainText("Earlier checks · 1");
    await expect(progress()).not.toContainText("unaided sorts matched");
    await button(page, "Toggle theme").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const dark = await new AxeBuilder({ page }).include(".rehearsal").analyze();
    expect(dark.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
    await button(page, "Toggle theme").click();

    await selectLesson(page, "At the train station");
    await expect(cue(page, "就")).toBeVisible();
    await expect(card(page)).toContainText("Answer revealed · assisted");
    await button(page, "Back to skim").click();
    await button(page, "Previous").click();
    await expect(card(page)).toContainText(altered.exampleMeaning);
    await expect(progress()).toContainText("12 of 12 seen");
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await capture(page, "06-edited-vocabulary-offline");
    await openSidebarPage(page, "Study sets");
    await expect(page.getByRole("heading", { name: "Derivatives, from first principles" })).toBeVisible();
    expect(errors).toEqual([]);
    expect(localRequests.every(url => url.startsWith(base) || url.startsWith("blob:"))).toBe(true);
    console.log("PASS Today → vocabulary → repeat two → original citation and focus return → unaided, assisted and draft recovery.");
    console.log("PASS Worked tag change → partial sort → invalid import rejected → offline edit + reopen → old key/source → newer key/source + assisted sibling.");
    console.log("PASS Same vocabulary queue and results after editorial edit; existing study-set route is reachable. No remote requests.");
  } finally {
    await context.close();
  }
}

async function compareDesk() {
  const { ctx, page } = await fresh(browser, base, viewport, out + "/rehearsal-desk.lumen.zip");
  try {
    await controlled(page);
    await page.waitForTimeout(3000);
    await page.goto("about:blank");
    await page.goto(base + "#desk&course=mandarin-train-station&spot=cai");
    await expect(page.locator(".desk-explore h2")).toContainText("才");
    await capture(page, "baseline-desk");
    await page.locator(".desk-shelf a[href='#guide-item-jiu']").click();
    await page.locator(".desk-drill").click();
    await expect(page.locator(".desk-drill-q")).toContainText("就");
    await expect(page.locator(".desk-drill-head")).toContainText("1 of 3");
    await page.getByRole("radio", { name: /already by then/ }).click();
    const bookmarked = page.url();
    await page.close();
    await ctx.setOffline(true);
    const reopened = await ctx.newPage();
    await reopened.goto(bookmarked);
    await expect(reopened.locator(".desk-explore h2")).toContainText("就");
    await expect(reopened.locator(".desk-drillbox")).toHaveCount(0);
    console.log("PASS Matched Desk reopened the guide spot and dropped the unsubmitted drill UI.");
  } finally {
    await ctx.close();
  }
}

async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await openCourse(page);
    await expect(cue(page, "预订")).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Original source")).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Next")).toBeInViewport({ ratio: 1 });
    await capture(page, "07-phone-first-use");
    await button(page, "Mark for repeat").click();
    await button(page, "Next").click();
    await button(page, "Mark for repeat").click();
    await expect(button(page, "Repeat marked (2)")).toBeInViewport({ ratio: 1 });
    await button(page, "Repeat marked (2)").click();
    await expect(page.locator(".rehearsal-list li")).toHaveCount(2);
    for (const state of ["skim", "source", "sort"]) {
      if (state === "source") await button(page, "Original source").click();
      if (state === "sort") {
        await button(page, "Back to study").click();
        await selectLesson(page, "Sort a dispatch handoff");
        await button(page, "Try an independent sort").click();
        await page.evaluate(() => window.scrollTo(0, 0));
        const move = name => page.getByRole("combobox", { name: "Category for " + name, exact: true });
        await expect(move("Gold envelope tag")).toBeInViewport({ ratio: 1 });
        await move("Blue case tag").selectOption("north");
        await expect(move("Gold envelope tag")).toBeFocused();
        await saved(page);
        await openSidebarPage(page, "Study");
        const resume = button(page, "Resume file study");
        await expect(resume).toBeInViewport({ ratio: 1 });
        await expect(resume).toHaveAccessibleDescription(/Sort a dispatch handoff.*1 of 3 placed/);
        await capture(page, "08-phone-today-partial");
        await resume.click();
        await expect(move("Gold envelope tag")).toBeInViewport({ ratio: 1 });
        await expect(button(page, "Original source")).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
        await capture(page, "09-phone-resume-before-scroll");
        await page.evaluate(() => window.scrollTo(0, 180));
        const scroll = await page.evaluate(() => window.scrollY);
        expect(scroll).toBeGreaterThan(0);
        await button(page, "Original source").click();
        await expect(page.getByRole("dialog").locator("#rehearsal-source-tag-rule")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(button(page, "Original source")).toBeFocused();
        expect(Math.abs(await page.evaluate(() => window.scrollY) - scroll)).toBeLessThanOrEqual(2);
        await expect(move("Blue case tag")).toHaveValue("north");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      const { violations } = await new AxeBuilder({ page }).include(".rehearsal").analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]), state).toEqual([]);
    }
    console.log("PASS Phone shows saved work on Today, resumes with a usable move before scroll, and returns from the source with the same focus, scroll and answer. Axe passed skim, source and sort.");

    const authored = structuredClone(manifest);
    authored.id = "authoring-check";
    authored.title = "Authored check course";
    authored.provenance = "authored";
    authored.lessons.push(
      { ...authored.lessons[0], id: "station-copy", title: "Station vocabulary recap" },
      { ...authored.lessons[1], id: "sort-copy", title: "Dispatch recap" },
    );
    const authoredPath = out + "/authoring-check.course.json";
    await writeFile(authoredPath, JSON.stringify(authored, null, 2) + "\n");
    await importFiles(page, [authoredPath, root + "/train-station.md", root + "/dispatch-handoff.md", root + "/tickets.md"]);
    await expect(page.getByRole("region", { name: "Review course revision" })).toContainText("6 lessons · 3 validated source files");
    await button(page, "Save course revision").click();
    const lessonPicker = page.getByRole("combobox", { name: "Course lesson", exact: true });
    await expect(lessonPicker).toBeVisible();
    await lessonPicker.selectOption("sort-copy");
    await expect(page.getByRole("heading", { name: "Dispatch recap", exact: true })).toBeVisible();
    await page.getByText("Course authoring files", { exact: true }).click();
    const download = page.waitForEvent("download");
    await button(page, "Download course JSON").click();
    expect((await download).suggestedFilename()).toBe("authoring-check.course.json");
    await page.getByRole("combobox", { name: "Course", exact: true }).selectOption("study-lab");
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    console.log("PASS New authored course with six lessons uses compact selection, downloads its own manifest and preserves the sample course's partial sort.");
  } finally {
    await context.close();
  }
}

try {
  await choiceJourney();
  await transferJourney();
  await phoneReachJourney();
  await upgradeJourney();
  await journey();
  await compareDesk();
  await phone();
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
