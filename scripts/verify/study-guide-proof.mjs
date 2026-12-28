// Guide gate walkthrough for interactive study guides (docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md),
// minus the code check and variants, which a later slice owns. Synthetic example only, isolated
// in-memory Chrome contexts. Serves dist/ on port 5194 (never 5173 or the 5192 proof port)
// unless LUMEN_URL is set. Run `npm run build` first. Output: work/proof-output/study-guide-*.
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import AxeBuilder from "@axe-core/playwright";

const OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output";
const SHEET = "studio/examples/number-theory-review.sheet.json";
const REVIEW = "studio/examples/number-theory-review.md";
await mkdir(OUT, { recursive: true });
let server;
let base = process.env.LUMEN_URL;
if (!base) {
  const port = 5194;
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
const browser = await chromium.launch({ headless: true, channel: process.env.LUMEN_CHROME_CHANNEL || "chrome" });
async function saved(page) {
  await page.waitForTimeout(400);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base);
  await saved(page);
  return { ctx, page };
}
const item = (page, id) => page.locator(`#guide-item-${id}`);
async function openGuide(page) {
  await openSidebarPage(page, "Study guides");
  await page.locator("main").getByRole("button", { name: /Unit 4 review, worked and checkable/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Unit 4 review, worked and checkable" })).toBeVisible();
}
async function importFiles(page, sheet, review) {
  await openSidebarPage(page, "Study guides");
  if (await page.getByRole("button", { name: "← All study guides" }).count()) await page.getByRole("button", { name: "← All study guides" }).click();
  await page.getByLabel("Guide file").setInputFiles(sheet);
  if (review) await page.getByLabel("Original review file").setInputFiles(review);
  await page.getByRole("button", { name: "Import study guide" }).click();
}
const section = (page, name) => page.locator(`section.guide-style[aria-label="${name}"]`);
async function showSection(page, name) {
  const b = page.getByRole("button", { name: `Show section: ${name}` });
  if (await b.count()) await b.click();
}
async function answer(page, id, text) {
  const card = item(page, id);
  await card.getByLabel(`Your answer to ${id}`).fill(text);
  await card.getByRole("button", { name: "Check answer" }).click();
  return card.locator(".guide-check [role=status]");
}

let code = 0;
try {
  // 1. Import the example review and its guide.
  const a = await fresh();
  let page = a.page;
  await importFiles(page, SHEET, REVIEW);
  await expect(page.locator(".study-guides > p[role=status]")).toContainText('Imported "Unit 4 review');
  await expect(item(page, "Q1").locator(".guide-ref")).toHaveText("Source 1 · p. 1");
  await expect(item(page, "X1").locator(".guide-ref")).toHaveText("Draft: no source location");
  ok("imported the synthetic review; items keep the review's numbering and an item with no location is a draft");

  // 2. Explanation first: every step readable without attempting.
  await expect(item(page, "Q1").getByLabel("Your answer to Q1")).toHaveValue("");
  await item(page, "Q2").getByRole("button", { name: "Show step 1 of 3" }).click();
  await expect(item(page, "Q2").locator(".guide-step")).toHaveCount(1);
  await item(page, "Q2").getByRole("button", { name: "Show step 2 of 3" }).click();
  await item(page, "Q2").getByRole("button", { name: "Show step 3 of 3" }).click();
  await expect(item(page, "Q2").locator(".guide-teach")).toContainText("Teach:");
  await expect(item(page, "Q2")).toContainText("Key: 4 · printed key");
  ok("worked steps reveal one at a time and the full explanation shows with no attempt");

  // 3. Checks: numeric, expression, short text.
  await expect(await answer(page, "Q1", "5")).toContainText("Not yet");
  await expect(await answer(page, "Q1", "4")).toContainText("Correct, by the computed key");
  await expect(await answer(page, "Q5", "x^2 - 3x - 10")).toContainText("Correct");
  await expect(await answer(page, "Q6", "x^3-3x^2-3x-1")).toContainText("Not yet");
  await expect(await answer(page, "Q9", "euclid's algorithm")).toContainText("Correct");
  ok("numeric, expression and short-text checks grade through the existing formats");

  // 4. Fillable Euclid table (SG5 math widget).
  const table = item(page, "Q3");
  const values = ["1", "54", "54", "3", "36", "1", "18", "2", "0"];
  const inputs = table.locator(".guide-table input");
  for (let i = 0; i < values.length; i++) await inputs.nth(i).fill(i === 4 ? "35" : values[i]);
  await table.getByRole("button", { name: "Check table for Q3" }).click();
  await expect(table.locator(".guide-table [role=status]")).toContainText("1 of 9 cells do not match");
  await inputs.nth(4).fill("36");
  await table.getByRole("button", { name: "Check table for Q3" }).click();
  await expect(table.locator(".guide-table [role=status]")).toContainText("Every cell matches the key");
  await expect(await answer(page, "Q3", "18")).toContainText("Correct");
  ok("Euclid fill table marks the wrong cell, then accepts the corrected table");

  // 5. Disputed and collected items.
  await expect(item(page, "Q7").locator(".guide-chip")).toHaveText("Disputed");
  await expect(item(page, "Q7").getByLabel("Your answer to Q7")).toHaveCount(0);
  await item(page, "Q7").getByRole("button", { name: "Use reading: Exclusive: strictly between" }).click();
  await expect(await answer(page, "Q7", "8")).toContainText("Correct");
  await expect(item(page, "Q8")).toContainText("Lumen does not solve, key or check it");
  await expect(item(page, "Q8").locator("input, .guide-steps")).toHaveCount(0);
  await item(page, "Q4").getByRole("button", { name: "Mark Q4 as collected work" }).click();
  await expect(item(page, "Q4")).toContainText("Lumen does not solve, key or check it");
  await item(page, "Q4").getByRole("button", { name: "Unmark Q4 as collected work" }).click();
  ok("disputed item has no check until a reading is chosen; collected items show no steps, key or input");

  // 6. Try it first, then reload.
  await page.getByLabel("Try it first: hide worked steps until I attempt or ask").check();
  await expect(item(page, "Q4").getByRole("button", { name: "Show worked steps for Q4" })).toBeVisible();
  // 6b. SG6: weak spots gather latest misses; a miss then a correct answer clears it.
  const weak = page.getByRole("button", { name: /^Weak spots \(/ });
  await expect(weak).toHaveText("Weak spots (1)");
  await expect(await answer(page, "Q4", "6")).toContainText("Not yet");
  await expect(weak).toHaveText("Weak spots (2)");
  await expect(await answer(page, "Q4", "7")).toContainText("Correct");
  await expect(weak).toHaveText("Weak spots (1)");
  await weak.click();
  await expect(page.getByRole("button", { name: /Showing weak spots \(1\)/ })).toHaveAttribute("aria-pressed", "true");
  await expect(item(page, "Q6")).toBeVisible();
  await expect(item(page, "Q1")).toHaveCount(0);
  await expect(item(page, "Q7")).toHaveCount(0);
  await expect(item(page, "Q8")).toHaveCount(0);
  await page.getByRole("button", { name: /show all items/ }).click();
  await expect(item(page, "Q1")).toBeVisible();
  // Answering in a section this session does not collapse it under the learner.
  await expect(item(page, "Q4")).toBeVisible();
  ok("weak spots counts only latest misses (disputed and collected excluded), filters to them and returns to all items");

  await saved(page);
  await page.screenshot({ path: `${OUT}/study-guide-before-reload.png`, fullPage: true });
  await page.reload();
  await saved(page);
  await openGuide(page);
  // SG6: on this return, sections answered correctly throughout collapse to one line.
  await expect(item(page, "Q4")).toHaveCount(0);
  await expect(section(page, "Trial division")).toContainText("Done: 1 of 1 correct on the latest try.");
  await expect(section(page, "The Euclidean algorithm")).toContainText("Done: 2 of 2 correct on the latest try.");
  await expect(item(page, "Q3")).toHaveCount(0);
  await expect(item(page, "Q1")).toBeVisible();
  await expect(item(page, "Q6")).toBeVisible();
  await expect(section(page, "Remainders without the big number")).not.toContainText("Done:");
  await expect(section(page, "Expand a product of brackets")).not.toContainText("Done:");
  const trial = page.getByRole("button", { name: "Show section: Trial division" });
  await expect(trial).toHaveAttribute("aria-expanded", "false");
  await trial.focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Q4")).toBeVisible();
  await expect(item(page, "Q4").locator(".guide-item-foot")).toContainText("2 attempts on this revision · last correct");
  await showSection(page, "The Euclidean algorithm");
  await showSection(page, "Count the multiples in a range");
  ok("after a miss then a correct return, the section collapses to one line and expands from the keyboard");
  await expect(item(page, "Q1").locator(".guide-item-foot")).toContainText("2 attempts on this revision · last correct (computed key)");
  await expect(item(page, "Q3").locator(".guide-table input").nth(4)).toHaveValue("36");
  await expect(item(page, "Q7")).toContainText("Reading chosen: Exclusive");
  await expect(item(page, "Q2").locator(".guide-step")).toHaveCount(3);
  await expect(page.getByLabel("Try it first: hide worked steps until I attempt or ask")).toBeChecked();
  ok("after reload: attempts, table entries, chosen reading, revealed steps and Try it first all persist");

  // Picture and print frames are sandboxed without scripts, so axe cannot enter them and waits
  // forever. Their markup is the static sheet render; scan the page without them, then reload.
  await page.evaluate(() => document.querySelectorAll("iframe").forEach((f) => f.remove()));
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  await writeFile(`${OUT}/study-guide-axe.json`, JSON.stringify(axe.violations, null, 2));
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  ok("axe (WCAG 2 A/AA) finds no violations on the open guide (frames excluded)");
  await page.reload();
  await saved(page);
  await openGuide(page);

  // 7. Same file twice is idempotent.
  await importFiles(page, SHEET, REVIEW);
  await expect(page.locator(".study-guides > p[role=status]")).toContainText("already here with this exact content");
  ok("importing the same guide again adds nothing");

  // 7b. Progress lists the guide's standing and opens it at the first miss.
  await openSidebarPage(page, "Progress");
  const guideTable = page.getByRole("region", { name: "Study guides", exact: true });
  const row = guideTable.getByRole("row", { name: /Unit 4 review, worked and checkable/ });
  await expect(row.getByRole("cell").nth(1)).toHaveText("1");
  await row.getByRole("button", { name: /Open first miss in Unit 4 review/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Unit 4 review, worked and checkable" })).toBeVisible();
  await expect(item(page, "Q6")).toBeInViewport();
  ok("Progress shows the guide's misses and opens the guide at its first miss");

  // 8. Exam window locks the guide.
  await page.locator(".guide-policy summary").click();
  const pad = (n) => String(n).padStart(2, "0");
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  await page.getByLabel("Label").fill("Synthetic final");
  await page.getByLabel("Starts").fill(local(new Date(Date.now() - 3600e3)));
  await page.getByLabel("Ends").fill(local(new Date(Date.now() + 3600e3)));
  await page.getByRole("button", { name: "Add exam window" }).click();
  await expect(page.getByRole("alert")).toContainText("locked for Synthetic final");
  await expect(item(page, "Q1")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove Synthetic final" }).click();
  await expect(item(page, "Q1")).toBeVisible();
  ok("an exam window locks the guide and removing it reopens it");

  // 9. Complete backup, restored into an empty profile.
  await openSidebarPage(page, "Settings & backup");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download complete backup" }).click()]);
  const backupPath = `${OUT}/study-guide-backup.lumen.zip`;
  await download.saveAs(backupPath);
  await a.ctx.close();
  const b = await fresh();
  page = b.page;
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backupPath);
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  await openGuide(page);
  await showSection(page, "The Euclidean algorithm");
  await showSection(page, "Count the multiples in a range");
  await expect(item(page, "Q1").locator(".guide-item-foot")).toContainText("2 attempts on this revision");
  await expect(item(page, "Q3").locator(".guide-table input").nth(4)).toHaveValue("36");
  await expect(item(page, "Q7")).toContainText("Reading chosen: Exclusive");
  ok("a complete backup restores the guide, attempts, widget state and reading into an empty profile");

  // The changed revision used by the next two steps.
  const changed = JSON.parse(await readFile(SHEET, "utf8"));
  const q1 = changed.questions.find((q) => q.id === "Q1");
  q1.prompt = "Find the remainder when 19² is divided by 5.";
  q1.steps = ["19 = 3·5 + 4, so 19 leaves 4.", "4² = 16 leaves **1**.", "Check: 361 = 72·5 + 1."];
  q1.check = { kind: "numeric", answer: 1, key: "computed" };
  changed.questions = changed.questions.filter((q) => q.id !== "Q9");
  changed.questions.push({ ...changed.questions.find((q) => q.id === "Q4"), id: "Q10", ref: { label: "10", page: 2 }, prompt: "What is the smallest prime factor of 143?", steps: ["143 = 11·13, and 2, 3, 5, 7 do not divide it, so **11**."], check: { kind: "numeric", answer: 11, key: "computed" } });
  const changedPath = `${OUT}/study-guide-rev2.sheet.json`;
  await writeFile(changedPath, JSON.stringify(changed, null, 2));

  // 9b. Two days on, Today offers a return to the guide's miss and opens it there.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.clock.install({ time: Date.now() + 2 * 86_400_000 });
    const later = await ctx.newPage();
    later.setDefaultTimeout(10000);
    await later.goto(base);
    await saved(later);
    await openSidebarPage(later, "Settings & backup");
    await later.locator("input[type=file]").first().setInputFiles(backupPath);
    await later.getByRole("button", { name: "Restore validated backup", exact: true }).click();
    await saved(later);
    await openSidebarPage(later, "Study");
    const retry = later.getByRole("button", { name: /^Retry 1 missed item in Unit 4 review/ });
    await retry.click();
    await expect(later.getByRole("heading", { level: 1, name: "Unit 4 review, worked and checkable" })).toBeVisible();
    await expect(item(later, "Q6")).toBeInViewport();
    ok("two days later, Today lists the guide's miss and opens the guide at it");
    await showSection(later, "Trial division");
    await answer(later, "Q4", "7");
    await saved(later);
    await openSidebarPage(later, "Study");
    await expect(retry).toBeVisible();
    ok("practicing another item today leaves the older miss on Today");
    await importFiles(later, changedPath);
    await expect(item(later, "Q6").locator(".guide-item-foot")).toContainText("on this item · last missed");
    await openSidebarPage(later, "Study");
    await retry.click();
    await expect(item(later, "Q6")).toBeInViewport();
    await later.screenshot({ path: `${OUT}/study-guide-return-after-edit.png` });
    await ctx.close();
    ok("after an edit elsewhere in the guide, Today still returns to the miss");
  }

  // 10. Re-import a changed revision: diff shown, attempts kept.
  await importFiles(page, changedPath);
  await expect(page.locator(".study-guides > p[role=status]")).toContainText("1 added, 1 changed, 1 removed");
  await expect(page.getByLabel("Changes from the previous revision")).toContainText("1 new, 1 changed, 1 removed");
  await expect(page.getByLabel("Changes from the previous revision")).toContainText("Removed: Q9:");
  await expect(item(page, "Q10").getByText("New in this revision")).toBeVisible();
  await expect(item(page, "Q1").getByText("Changed in this revision")).toBeVisible();
  await expect(page.getByLabel("Changes from the previous revision")).toContainText("attempts on earlier revisions kept");
  await expect(item(page, "Q1").locator(".guide-item-foot")).toContainText("No attempts yet");
  await page.screenshot({ path: `${OUT}/study-guide-revision.png`, fullPage: true });
  ok("a changed guide imports as a new revision with its diff; earlier attempts stay with the old revision");
  await b.ctx.close();
} catch (e) {
  code = 1;
  console.error(e);
} finally {
  await browser.close();
  server?.kill();
}
await writeFile(`${OUT}/study-guide-proof.json`, JSON.stringify({ base, passed: checks, failed: code !== 0, notCovered: ["code check (deferred)", "variant request (deferred)"] }, null, 2));
console.log(code ? "Study guide proof FAILED" : `Study guide proof passed ${checks.length} checks`);
process.exit(code);
