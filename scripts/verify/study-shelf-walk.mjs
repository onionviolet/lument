// Matched walk, classic vs study shelf, synthetic stage3 fixture, fresh Chrome context each.
// Usage: npm run build, then node scripts/verify/study-shelf-walk.mjs. Fails loudly on any wrong landing.
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { chromium, fresh } from "../../src/desk/walk/common.mjs";
import { preview } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("work/ui-rethink/before", { recursive: true }); await mkdir("work/ui-rethink/after", { recursive: true });
const port = 5291, base = `http://127.0.0.1:${port}/`;
const viewport = { width: 1440, height: 900 };
const server = await preview({ preview: { host: "127.0.0.1", port, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });
const result = { classic: {}, study: {} };
setTimeout(() => { console.log("watchdog", JSON.stringify(result)); process.exit(3); }, 540000);
const skim = p => p.locator(".rehearsal-card-bar p").innerText().then(t => t.replace(/\s+/g, " "));
async function settle(p) { await expect(p.locator(".save-bar")).toContainText("Saved on this device"); await p.evaluate(() => document.fonts.ready); }

// A genuine first launch: empty profile, built-in samples only, no restore.
async function firstLaunch(shell) {
  const ctx = await browser.newContext({ viewport, colorScheme: "light" });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  await p.goto(base + "?shell=" + shell); await settle(p);
  await expect(p.locator("main .page-loading")).toHaveCount(0);
  result[shell].firstLaunchH1 = await p.locator("main h1").first().innerText();
  await p.screenshot({ path: `work/ui-rethink/${shell === "study" ? "after" : "before"}/w-0-first-launch.png`, animations: "disabled" });
  await ctx.close();
}

async function run(shell) {
  const out = `work/ui-rethink/${shell === "study" ? "after" : "before"}`;
  const r = result[shell];
  const { ctx, page: first } = await fresh(browser, base, viewport);
  await first.waitForTimeout(3000); // let the restored workspace settle before leaving (desk-walk note)
  let p = first;
  const cold = async (url = base) => { const n = await ctx.newPage(); n.setDefaultTimeout(8000); await p.close(); p = n; await p.goto("about:blank"); await p.goto(url); await settle(p); };
  const shot = async n => { await expect(p.locator("main .page-loading")).toHaveCount(0); const d = p.getByRole("button", { name: "Dismiss message" }); if (await d.count()) await d.click(); await p.evaluate(() => window.scrollTo(0, 0));
    if (shell === "study") await expect(p.locator("#shelf-workshop")).toBeInViewport();
    await p.screenshot({ path: `${out}/w-${n}.png`, animations: "disabled" }); };
  const clicks = async () => p.evaluate(() => window.__clicks ?? 0);
  const countClicks = () => p.evaluate(() => { window.__clicks = 0; document.addEventListener("click", () => window.__clicks++, true); });
  await cold(base + (shell === "study" ? "?shell=study" : "?shell=classic"));
  await shot("1-launch");
  r.launchH1 = await p.locator("h1").first().innerText();
  r.launchControls = await p.evaluate(() => [...document.querySelectorAll("button, a[href], input, select")].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.height && b.top < innerHeight && b.bottom > 0; }).length);

  // W1 quick set to first flipped card (rote familiarization).
  await countClicks();
  if (shell === "study") {
    await p.getByRole("button", { name: "Flip cards in Organelles (synthetic)" }).click();
  } else {
    await p.locator(".sidebar").getByRole("button", { name: "Practice", exact: true }).click();
    await p.getByText("Organelles (synthetic)", { exact: true }).first().click();
    await p.getByRole("button", { name: /^Flashcards/ }).first().click();
    const startFlash = p.getByRole("button", { name: /^Start flashcards/ });
    if (await startFlash.count()) await startFlash.click();
  }
  await expect(p.locator(".flashcard").first()).toBeVisible();
  r.quickSetClicks = await clicks();
  await shot("2-quick-set-flip");
  if (shell === "study") {
    const firstSession = new URL(p.url()).hash;
    await p.locator(".flashcard").click();
    await p.locator(".shelf section[aria-labelledby=shelf-lessons]").getByRole("button", { name: "Study lab lessons" }).click();
    await p.getByRole("button", { name: "Flip cards in Organelles (synthetic)" }).click();
    await expect(p.locator(".flashcard")).toBeVisible();
    r.flipAgainSameSession = new URL(p.url()).hash === firstSession;
    expect(r.flipAgainSameSession).toBe(true);
  }

  // W2 file lesson: open, skim to item 3, visit settings (admin), cold relaunch.
  if (shell === "study") await p.locator(".shelf section[aria-labelledby=shelf-lessons]").getByRole("button", { name: "Study lab lessons" }).click();
  else { await p.locator(".sidebar").getByRole("button", { name: "Today", exact: true }).click(); await p.getByRole("button", { name: /Start file study|Resume file study/ }).click(); }
  await p.getByRole("button", { name: "Next" }).click(); await p.getByRole("button", { name: "Next" }).click();
  r.skimBefore = await skim(p);
  await shot("3-lesson");
  if (shell === "study") { await p.getByRole("button", { name: "Workshop" }).click(); await p.getByRole("menuitem", { name: /Settings and backup/ }).click(); }
  else await p.locator(".sidebar").getByRole("button", { name: "Settings & backup", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Settings & backup", level: 1 })).toBeVisible();
  await p.waitForTimeout(1200);
  await cold();
  r.coldLaunchAfterSettings = await p.locator("h1").first().innerText();
  await shot("4-relaunch-after-settings");
  if (shell === "classic") {
    // F6 on the classic route: download, restore into an empty profile, count sample courses.
    const [download] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Download complete backup" }).click()]);
    const file = "work/ui-rethink/roundtrip-classic.lumen.zip";
    await download.saveAs(file);
    const empty = await browser.newContext({ viewport, colorScheme: "light" });
    const q = await empty.newPage(); q.setDefaultTimeout(8000);
    await q.goto(base + "?shell=classic"); await settle(q);
    await q.locator(".sidebar").getByRole("button", { name: "Settings & backup", exact: true }).click();
    await q.locator("input[type=file]").first().setInputFiles(file);
    const restore = q.getByRole("button", { name: "Restore validated backup", exact: true });
    await restore.click(); await expect(restore).toHaveCount(0); await settle(q);
    await q.locator(".sidebar").getByRole("button", { name: "All courses", exact: true }).click();
    await expect(q.getByRole("heading", { level: 1, name: "Courses" })).toBeVisible();
    r.restoredCourseTitles = await q.locator("main h2, main h3").allInnerTexts();
    await empty.close();
  }
  if (shell === "study") {
    expect(r.coldLaunchAfterSettings).toBe("At the train station");
    r.skimAfterRelaunch = await skim(p);
    expect(r.skimAfterRelaunch).toBe(r.skimBefore);

    // W3 keyboard only: Workshop -> Settings -> Back, asserting focus at each step.
    await p.locator("#shelf-workshop").focus();
    await p.keyboard.press("Enter");
    r.focusAfterWorkshop = await p.evaluate(() => document.activeElement?.textContent?.trim());
    expect(r.focusAfterWorkshop).toMatch(/^Settings and backup/);
    await p.keyboard.press("ArrowDown");
    r.focusAfterArrow = await p.evaluate(() => document.activeElement?.textContent?.trim());
    await p.keyboard.press("ArrowUp"); await p.keyboard.press("Enter");
    await expect(p.getByRole("heading", { name: "Settings & backup", level: 1 })).toBeVisible();
    r.focusOnSettings = await p.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    await p.keyboard.press("Tab");
    r.focusNextTab = await p.evaluate(() => document.activeElement?.textContent?.trim());
    expect(r.focusNextTab).toBe("Back to Study lab lessons");
    await p.keyboard.press("Enter");
    await expect(p.getByRole("heading", { name: "At the train station", level: 1 })).toBeVisible();
    r.skimAfterKeyboardBack = await skim(p);
    expect(r.skimAfterKeyboardBack).toBe(r.skimBefore);
    await p.locator("#shelf-workshop").focus(); await p.keyboard.press("Enter"); await p.keyboard.press("Escape");
    r.focusAfterEscape = await p.evaluate(() => document.activeElement?.id);
    expect(r.focusAfterEscape).toBe("shelf-workshop");

    // W3b explore a variation, drill, leave through the shelf, come back via Continue.
    await p.getByRole("group", { name: "Course lessons" }).getByRole("button", { name: "Compare 才 and 就", exact: true }).click();
    await p.getByRole("button", { name: "Try multiple choice", exact: true }).click();
    await p.locator(".choice-lab input[type=radio]").first().check();
    await p.getByRole("button", { name: "Check answer", exact: true }).click();
    const verdict = (await p.locator(".choice-lab").innerText()).match(/Correct\.|doesn’t fit this case/)?.[0];
    expect(verdict).toBeTruthy();
    const stem = await p.locator(".choice-lab legend").innerText();
    await p.waitForTimeout(1200);
    await p.getByRole("button", { name: "Flip cards in Number theory terms (synthetic)" }).click();
    await expect(p.locator(".flashcard")).toBeVisible();
    await p.locator("[aria-labelledby=shelf-continue] .shelf-place", { hasText: "Study lab lessons" }).click();
    await expect(p.getByRole("heading", { level: 1, name: "Compare 才 and 就" })).toBeVisible();
    r.drillReturn = { stemSame: (await p.locator(".choice-lab legend").innerText()) === stem, verdictKept: (await p.locator(".choice-lab").innerText()).includes(verdict) };
    expect(r.drillReturn).toEqual({ stemSame: true, verdictKept: true });
    await shot("3b-drill-returned");
    await p.getByRole("group", { name: "Course lessons" }).getByRole("button", { name: "At the train station", exact: true }).click();

    // W3c keyboard only: from the page, Tab to Flip, Enter, Space flips, then Tab to the lesson and step with arrows.
    const tabTo = async (test, limit = 80) => {
      for (let i = 1; i <= limit; i++) {
        await p.keyboard.press("Tab");
        if (await p.evaluate(test)) return i;
      }
      throw new Error("Keyboard could not reach target");
    };
    await p.locator("#main-content").focus();
    r.keyboardTabsToFlip = await tabTo(() => document.activeElement?.getAttribute("aria-label") === "Flip cards in Organelles (synthetic)");
    await p.keyboard.press("Enter");
    await expect(p.locator(".flashcard")).toBeVisible();
    await p.locator("#main-content").focus();
    await p.keyboard.press("Space");
    r.keyboardTabsToLesson = await tabTo(() => document.activeElement?.textContent?.trim() === "Study lab lessons" && !!document.activeElement.closest("[aria-labelledby=shelf-lessons]"));
    await p.keyboard.press("Enter");
    await expect(p.getByRole("heading", { level: 1, name: "At the train station" })).toBeVisible();
    await p.locator("#main-content").focus();
    await p.keyboard.press("ArrowRight");
    r.keyboardSkimAfterArrow = await skim(p);
    expect(r.keyboardSkimAfterArrow).toBe("Skim 4 / 12");
    await p.keyboard.press("ArrowLeft");

    // Axe on the shelf with the Workshop menu open.
    await p.getByRole("button", { name: "Workshop" }).click();
    const axe = await new AxeBuilder({ page: p }).include(".shelf").analyze();
    r.axeShelf = axe.violations.map(v => v.id + ":" + v.nodes.length);
    expect(r.axeShelf).toEqual([]);
    await p.keyboard.press("Escape");

    // W4 adjacent: a quick set with no course resumes mid-flip after relaunch via Continue.
    await p.getByRole("button", { name: "Flip cards in Number theory terms (synthetic)" }).click();
    await expect(p.locator(".flashcard").first()).toBeVisible();
    await p.waitForTimeout(1200);
    await p.locator(".shelf section[aria-labelledby=shelf-lessons]").getByRole("button", { name: "Study lab lessons" }).click();
    await p.waitForTimeout(1200);
    await cold();
    r.continueList = await p.locator(".shelf section[aria-labelledby=shelf-continue] b").allInnerTexts();
    expect(r.continueList).not.toContain("Study lab lessons");
    await shot("5-continue-list");
    await p.locator("[aria-labelledby=shelf-continue] .shelf-place", { hasText: "Number theory terms" }).click();
    await expect(p.locator("main .flashcard")).toBeVisible();
    r.adjacentLanding = { url: p.url().split("#")[1], card: (await p.locator("main .flashcard").innerText()).slice(0, 40) };
    await shot("6-adjacent-set-resumed");

    // W5 recovery: download a complete backup through Workshop, restore it into an empty profile through Workshop.
    await p.getByRole("button", { name: "Workshop" }).click();
    await p.getByRole("menuitem", { name: /Settings and backup/ }).click();
    const [download] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Download complete backup" }).click()]);
    const file = "work/ui-rethink/roundtrip.lumen.zip";
    await download.saveAs(file);
    await settle(p);
    const empty = await browser.newContext({ viewport, colorScheme: "light" });
    const q = await empty.newPage(); q.setDefaultTimeout(8000);
    await q.goto(base + "?shell=study"); await settle(q);
    r.emptyProfileCourses = await q.locator(".shelf section[aria-labelledby=shelf-courses] li").allInnerTexts();
    await q.getByRole("button", { name: "Workshop" }).click();
    await q.getByRole("menuitem", { name: /Settings and backup/ }).click();
    await q.locator("input[type=file]").first().setInputFiles(file);
    const restore = q.getByRole("button", { name: "Restore validated backup", exact: true });
    await restore.click(); await expect(restore).toHaveCount(0);
    await settle(q);
    r.restoredCourses = await q.locator(".shelf section[aria-labelledby=shelf-courses] li").allInnerTexts();
    expect(r.restoredCourses).toContain("Cell biology (synthetic)");
    await q.locator(".shelf section[aria-labelledby=shelf-lessons]").getByRole("button", { name: "Study lab lessons" }).click();
    r.restoredSkim = await skim(q);
    expect(r.restoredSkim).toBe(r.skimBefore);
    await q.evaluate(() => window.scrollTo(0, 0));
    await q.screenshot({ path: `${out}/w-7-restored-into-empty-profile.png`, animations: "disabled" });
    await empty.close();
  }
  await ctx.close();
}
try {
  await firstLaunch("classic");
  await firstLaunch("study");
  await run("classic");
  await run("study");
  // Desk, the third surface, captured on its own document.
  const { ctx, page } = await fresh(browser, base, viewport);
  await page.waitForTimeout(3000);
  const d = await ctx.newPage(); await d.goto("about:blank"); await d.goto(base + "#desk&course=c-num");
  await expect(d.locator(".desk-shelf")).toBeVisible(); await expect(d.locator("#guide-item-Q2")).toBeAttached();
  await d.evaluate(() => document.fonts.ready);
  await d.screenshot({ path: "work/ui-rethink/before/w-desk.png", animations: "disabled" });
  await ctx.close();
  console.log("PASS");
} finally {
  await writeFile("work/ui-rethink/walk.json", JSON.stringify(result, null, 1));
  await browser.close(); server.httpServer.close();
}
process.exit(0);
