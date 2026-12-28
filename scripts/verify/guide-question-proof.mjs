// Guide to question to miss map to rehearsal walkthrough (stage 3 S3 seam). A question drafted from
// a guide item must keep meta.guideRef through the real learner path: open the draft in Make
// questions, bind a passage, complete options and key, mark reviewed, save. Synthetic data only,
// isolated in-memory Chrome context. Serves dist/ on port 5215 unless LUMEN_URL is set. Run
// `npm run build` first. Output: work/proof-output/guide-question-*.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";

const OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output";
const SHEET = "studio/examples/number-theory-review.sheet.json";
const REVIEW = "studio/examples/number-theory-review.md";
/** A place opens where it was left, so the course may be open already. */
async function openGuideTab(page) {
  await openSidebarPage(page, "Courses"); await page.waitForTimeout(400);
  const card = page.locator(".course-card").filter({ hasText: "SYNTHETIC number theory" }), tab = page.locator(".beside").getByRole("button", { name: "Guide", exact: true });
  if (!await tab.count()) await card.click();
  await tab.click();
}
const PASSAGE = "Find the remainder when 17² is divided by 5.";
await mkdir(OUT, { recursive: true });
let server;
let base = process.env.LUMEN_URL;
if (!base) {
  const port = 5215;
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (server.exitCode !== null) throw new Error(`Preview exited early; is port ${port} in use?`);
    await sleep(200);
  }
}

const checks = [];
const ok = (name) => { checks.push(name); console.log("✓", name); };
const browser = await chromium.launch({ headless: true, channel: "chrome" });
async function saved(page) {
  await page.waitForTimeout(400);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
const snapshot = async (page) => { await saved(page); return page.evaluate(`(async()=>{${snapshotScript}})()`); };

// Objects the app stores under a prefix ("guide", "course-policy", "exam-profile"), read from IndexedDB.
const objects = (page, prefix) => page.evaluate((prefix) => new Promise((resolve, reject) => {
  const r = indexedDB.open("lumen-learning-v2");
  r.onerror = () => reject(r.error);
  r.onsuccess = () => {
    const db = r.result, s = db.transaction("objects", "readonly").objectStore("objects");
    const keys = s.getAllKeys(), vals = s.getAll();
    vals.onsuccess = () => { db.close(); resolve(keys.result.map((k, i) => [String(k), vals.result[i]]).filter(([k]) => k.startsWith(prefix + ":")).map(([, v]) => v)); };
  };
}), prefix);

let code = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => { throw e; });
  await page.goto(base);
  await saved(page);

  // 1. Course, then the guide imported into it.
  await openSidebarPage(page, "Courses");
  await page.getByRole("button", { name: "Create course" }).click();
  await page.getByLabel("Course title").fill("SYNTHETIC number theory");
  await page.getByRole("button", { name: /^Create/ }).last().click();
  await saved(page);
  await openSidebarPage(page, "Study guides");
  await page.getByLabel("Guide file").setInputFiles(SHEET);
  await page.getByLabel("Original review file").setInputFiles(REVIEW);
  await page.locator(".guide-import select").last().selectOption({ label: "SYNTHETIC number theory" });
  await page.getByRole("button", { name: "Import study guide" }).click();
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "Unit 4 review');
  await saved(page);
  ok("created a course and imported the synthetic guide and review into it");
  // 2. Course Guide tab: draft a question from Q1.
  await openGuideTab(page);
  const q1 = page.locator("#guide-item-Q1");
  await expect(q1).toBeVisible();
  await q1.getByRole("button", { name: "Draft a question from Q1" }).click();
  await expect(q1.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
  await saved(page);
  ok("the course Guide tab drafts a question from Q1");

  // 3. Make questions: open the unfinished draft.
  await openSidebarPage(page, "Make questions");
  await page.getByRole("button", { name: /^Review Unit 4 review.*Q1/ }).click();
  await expect(page.getByRole("heading", { name: "New questions" })).toBeVisible();
  const item = page.locator("article.panel").filter({ has: page.getByRole("heading", { name: /^Question 1/ }) });
  await expect(item.getByRole("heading", { name: /draft$/ })).toBeVisible();
  await expect(item.getByLabel("Question prompt")).toHaveValue(PASSAGE);
  await item.getByLabel("Option text 1").fill("2");
  await item.getByLabel("Option text 2").fill("4");
  await item.getByLabel("Option 2 is correct").check();
  await item.getByLabel("Option rationale 1").fill("17 leaves 2, but the square 289 leaves 4, not 2.");
  await item.getByLabel("Option rationale 2").fill("289 = 57 * 5 + 4, so the remainder is 4.");
  await item.getByLabel("Explanation", { exact: true }).fill("Square 17 to get 289, then divide by 5: the remainder is 4.");
  await item.getByLabel("Exact source passage").fill(PASSAGE);
  await item.locator("summary", { hasText: "Status, blueprint and audit" }).click();
  await item.getByLabel("Item status").selectOption("reviewed");
  await expect(item.getByRole("heading", { name: /reviewed$/ })).toBeVisible();
  await page.getByRole("button", { name: "Save questions" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await saved(page);
  ok("the draft is completed through Make questions (passage, options, key, rationale, reviewed) and saved");

  // 4. The saved collection item still carries guideRef.
  const snap = await snapshot(page);
  const collection = snap.workspace.questionCollections.find((c) => c.items.some((q) => q.prompt === PASSAGE));
  expect(collection, "reviewed collection saved").toBeTruthy();
  expect(snap.workspace.questionDrafts ?? []).toHaveLength(0);
  const saved1 = collection.items[0];
  const [guide] = await objects(page, "guide");
  expect(guide.id).toBe("number-theory-review");
  const revisionId = guide.current ?? guide.revisions.at(-1).id;
  expect(saved1.meta.guideRef).toEqual({ guideId: guide.id, revisionId, itemId: "Q1" });
  expect(saved1.meta.status).toBe("reviewed");
  ok("the saved reviewed collection item keeps meta.guideRef (guide id, current revision id, item id)");

  // 5. Practice > Questions
  await openSidebarPage(page, "Questions");
  await page.getByRole("button", { name: "Start new questions (1)" }).click();
  await page.getByRole("radio", { name: /^2\b/ }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByText("Practice finished", { exact: true })).toBeVisible();
  await page.waitForTimeout(800);
  const miss = page.locator(".miss-map");
  await expect(miss.getByRole("heading", { name: "Misses by guide section" })).toBeVisible();
  const link = miss.getByRole("link", { name: new RegExp(PASSAGE.replace(/[².]/g, "\\$&")) });
  await expect(link).toHaveAttribute("href", /guide=number-theory-review&block=Q1$/);
  await link.click();
  await expect(q1).toBeVisible();
  await expect(q1).toBeFocused();
  await expect(page.locator(".beside").getByRole("button", { name: "Guide", exact: true })).toBeVisible();
  ok("a wrong answer shows Misses by guide section, and its link focuses guide item Q1 in the course Guide tab");

  // 6. Exam profile with one single-choice part of one question.
  await openSidebarPage(page, "Questions");
  await page.getByRole("button", { name: "New exam profile" }).click();
  await page.getByLabel("Exam name").fill("SYNTHETIC unit exam");
  // Scoped to the guide's course: a question drafted from the course's guide belongs to it.
  const courseSelect = page.locator(".exam-profile-new select");
  const courseLabel = (await courseSelect.locator("option").allTextContents()).find((t) => /SYNTHETIC number theory/.test(t));
  await courseSelect.selectOption({ label: courseLabel });
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.locator(".exam-profile summary").click();
  await page.getByRole("button", { name: "Edit exam details" }).click();
  const edit = page.locator("form.exam-profile-edit");
  for (const name of ["Part 1 format", "Part 1 questions"]) await edit.getByRole("group", { name, exact: true }).getByLabel("Unknown").uncheck();
  await edit.getByLabel("Part 1 format value").selectOption("single-choice");
  await edit.getByLabel("Part 1 format source").fill("Synthetic syllabus");
  await edit.getByLabel("Part 1 questions value").fill("1");
  await edit.getByLabel("Part 1 questions source").fill("Synthetic syllabus");
  await edit.getByRole("button", { name: "Save exam details" }).click();
  await saved(page);
  const rehearsal = page.getByRole("region", { name: "Exam rehearsal" });
  await expect(rehearsal.getByRole("row", { name: /Part 1/ })).toContainText("1 of 1");
  await expect(rehearsal.getByRole("button", { name: "Start rehearsal (1)" })).toBeEnabled();
  ok("a course-scoped exam profile with one single-choice part of one question draws the question drafted from the course guide");

  // 6b. Rehearse it, miss it, and the miss names the exam part.
  await rehearsal.getByRole("button", { name: "Start rehearsal (1)" }).click();
  await expect(page.locator(".quiz-part")).toContainText("Part 1: question 1 of 1");
  await page.getByRole("radio", { name: /^2\b/ }).check();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Submit exam" }).click();
  await expect(page.getByRole("table", { name: "Results by part" })).toContainText("0 of 1");
  await expect(page.locator(".miss-map")).toContainText("missed in Part 1");
  ok("the course rehearsal shows the part while answering, and its miss names the part in the miss map");

  // 7. Mark Q1 collected in the guide; the rehearsal stops counting it.
  await openGuideTab(page);
  await q1.getByRole("button", { name: "Mark Q1 as collected work" }).click();
  await expect(q1).toContainText("Lumen does not solve, key or check it");
  await saved(page);
  const [policy] = await objects(page, "course-policy");
  expect(policy.collected).toContain("number-theory-review/Q1");
  await openSidebarPage(page, "Questions");
  await expect(rehearsal.getByRole("row", { name: /Part 1/ })).toContainText("0 of 1");
  await expect(rehearsal.getByRole("button", { name: "Start rehearsal (0)" })).toBeDisabled();
  await expect(rehearsal.getByRole("button", { name: "Start rehearsal (1)" })).toHaveCount(0);
  ok("marking Q1 collected in the guide removes its linked question from the rehearsal (0 of 1)");
  await page.screenshot({ path: `${OUT}/guide-question-rehearsal.png`, fullPage: true });
  await ctx.close();
} catch (e) {
  code = 1;
  console.error(e);
} finally {
  await browser.close();
  server?.kill();
}
await writeFile(`${OUT}/guide-question-proof.json`, JSON.stringify({ base, passed: checks, failed: code !== 0 }, null, 2));
console.log(code ? "Guide question proof FAILED" : `Guide question proof passed ${checks.length} checks`);
process.exit(code);
