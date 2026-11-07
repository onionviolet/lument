// Automated accessibility scan (axe-core) of the main pages, plus a keyboard-only quiz run.
// Synthetic data only, isolated in-memory Chrome contexts. Run with `npm run proof`, which
// serves a production build on its own port, or set LUMEN_URL. axe finds only part of what
// assistive technology users hit: a clean scan is not a screen-reader review.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile } from "node:fs/promises";

const base = (process.env.LUMEN_URL || "http://127.0.0.1:5192").replace(/\/$/, "");
const FIX = "work/emt-proof";
const OUT = process.env.LUMEN_PROOF_OUT || "work/proof-output";
const PAGES = [
  "Study",
  "Study sets",
  "Courses",
  "Practice quizzes",
  "Question collections",
  "Sources & notes",
  "Study activity",
  "Learning studio",
  "Settings & backup",
];
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const report = [];

async function saved(page) {
  await page.waitForTimeout(400);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function nav(page, label) {
  const t = page.getByRole("button", { name: "Toggle navigation" });
  if (await t.isVisible()) await t.click();
  await page.locator(".sidebar").getByRole("button", { name: label, exact: true }).click();
  if (label === "Practice quizzes") {
    const target = page.getByLabel("Practice target");
    await target.waitFor();
    await target.selectOption("emt");
  }
}
async function fresh(viewport, scheme) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, timezoneId: "America/New_York" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base);
  await saved(page);
  await nav(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles(`${FIX}/emt-synthetic.lumen.zip`);
  const also = page.getByRole("checkbox", { name: /Also use this backup/ });
  if (await also.count()) await also.check();
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await saved(page);
  return { ctx, page };
}

const layouts = [
  ["desktop-light", { width: 1280, height: 900 }, "light"],
  ["desktop-dark", { width: 1280, height: 900 }, "dark"],
  ["phone-light", { width: 375, height: 812 }, "light"],
];
for (const [name, viewport, scheme] of layouts) {
  const { ctx, page } = await fresh(viewport, scheme);
  for (const label of PAGES) {
    await nav(page, label);
    await page.waitForTimeout(300);
    const res = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of res.violations)
      report.push({
        layout: name,
        page: label,
        rule: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.length,
        sample: v.nodes[0]?.target?.join(" "),
      });
    console.log(`SCAN ${name} / ${label}: ${res.violations.length} rule(s) violated`);
  }
  await ctx.close();
}

// Keyboard-only: start a quiz, answer, check and move on without the mouse. The synthetic
// bank mixes formats and the draw is random, so try a few quizzes until one opens on a
// plain choice question; the other formats have their own keyboard paths (category sort
// has menus) and are covered by their own proofs.
{
  const { ctx, page } = await fresh({ width: 1280, height: 900 }, "light");
  let done = false;
  for (let attempt = 0; attempt < 6 && !done; attempt++) {
    await nav(page, "Practice quizzes");
    await page.getByLabel("Quiz length").fill("3");
    await page.getByRole("button", { name: "Start quiz", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /Question 1 of/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check answer" })).toBeVisible();
    for (const key of ["1", "2"]) {
      await page.keyboard.press(key); // option shortcut
      await page.keyboard.press("Enter"); // check answer
      if (!(await page.getByRole("button", { name: "Check answer" }).count())) {
        done = true;
        break;
      }
    }
    if (!done) await page.getByRole("button", { name: "Leave this quiz" }).click();
  }
  expect(done, "no keyboard-checkable choice question in 6 quizzes").toBe(true);
  console.log("KEYBOARD quiz: started, answered and checked without the mouse");
  await ctx.close();
}

await browser.close();
await writeFile(`${OUT}/a11y-report.json`, JSON.stringify({ date: new Date().toISOString(), origin: base, note: "axe-core automated scan only; not a screen-reader or human review", violations: report }, null, 2));
const serious = report.filter((r) => r.impact === "serious" || r.impact === "critical");
console.log(`axe: ${report.length} violations (${serious.length} serious or critical). Details in ${OUT}/a11y-report.json`);
for (const r of serious) console.log(` - [${r.impact}] ${r.rule} on ${r.page} (${r.layout}) x${r.nodes}: ${r.sample}`);
process.exit(serious.length ? 1 : 0);
