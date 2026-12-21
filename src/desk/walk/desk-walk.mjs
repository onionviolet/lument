import { mkdir } from "node:fs/promises";
import { expect } from "@playwright/test";
import { preview } from "vite";
import { chromium, fresh } from "./common.mjs";

const base = "http://127.0.0.1:5262/";
const out = "work/n3-captures";

async function walk(browser, viewport) {
  const { ctx, page } = await fresh(browser, base, viewport);
  try {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const capture = state => page.screenshot({ path: out + "/after-" + state + "-" + viewport.width + ".png" });
    // The default shell chooses its entry on load. Use a fresh document at the same origin.
    const q2 = page.locator("#guide-item-Q2");
    // Leaving the shell at once after a restore loses the restored workspace even though the
    // save bar already says "Saved" (finding for the shell, outside the desk). Let it settle.
    await page.waitForTimeout(3000);
    await page.goto("about:blank");
    await page.goto(base + "#desk&course=c-num");
    const current = page.locator('.desk-shelf a[aria-current="true"] b');
    const dot = page.locator('.desk-shelf a[href="#guide-item-Q2"] .desk-dot');
    await expect(q2).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    await capture("1-open");

    // Count every click from open until the first drill question appears, including phone controls.
    await page.evaluate(() => {
      window.walkClicks = 0;
      document.addEventListener("click", () => window.walkClicks++, true);
    });
    await q2.evaluate(item => item.scrollIntoView({ block: "start" }));
    await expect(current).toHaveText("Q2");
    // Open every worked step first, so the drill has an answer on the page to hide.
    await q2.getByRole("button", { name: "Show all steps" }).click();
    await q2.evaluate(item => item.scrollIntoView({ block: "start" }));
    await page.evaluate(() => { window.walkClicks = 0; });
    const step = q2.locator(".guide-step").first();
    await expect(step).toBeVisible();
    await expect(q2.locator(".guide-item-foot")).toContainText(/Not checked on this page · Drill: (right|missed) last time/);
    // Q2 has one question of its own. Q1's and Q3's stay under Nearby.
    await expect(page.locator(".desk-explore > .desk-ways > li")).toHaveCount(1);
    await expect(page.locator(".desk-nearby > summary")).toHaveText("Nearby · 2 from Q1 and Q3");
    await capture("2-reading");
    const before = (await q2.boundingBox()).y;
    const wasRight = await dot.evaluate(el => el.classList.contains("ok"));
    const button = viewport.width === 390 ? page.locator(".desk-quick-drill") : page.locator(".desk-explore > .desk-drill");
    await button.click();
    await expect(page.locator(".desk-drillbox .desk-way-head")).toContainText("from Q2");
    const navClicks = await page.evaluate(() => window.walkClicks);
    expect(navClicks).toBe(1);
    await expect(step).toBeHidden();
    await expect(page.locator(".guide-lesson p").first()).toBeHidden();
    await expect(q2.locator(".guide-prompt")).toBeVisible();

    // Flip Q2's pre-existing dot. An unchanged fixture or an old attempt cannot pass this check.
    const firstChoice = wasRight ? 0 : 1;
    const feedback = page.locator(".desk-feedback");
    let answered = 0;
    for (;;) {
      await page.locator(".desk-option").nth(answered === 0 ? firstChoice : 0).click();
      await page.locator(".desk-drill-actions .primary", { hasText: "Check" }).click();
      await expect(feedback).toBeVisible();
      if (!answered) {
        await expect(feedback).toContainText(wasRight ? "Not quite." : "Right.");
        await capture("3-drill");
      }
      answered++;
      const action = page.locator(".desk-drill-actions .primary");
      const finish = (await action.innerText()).includes("Finish");
      await action.click();
      if (finish) break;
      expect(answered).toBeLessThan(5);
    }
    expect(answered).toBe(1);
    await expect(q2).toBeFocused();
    await expect(step).toBeVisible();
    await expect(q2.locator(".guide-item-foot")).toContainText("Drill: " + (wasRight ? "missed" : "right") + " last time");
    await expect(current).toHaveText("Q2");
    await expect(page.locator(".desk-save")).toHaveText("Saved on this device");
    const after = (await q2.boundingBox()).y;
    const delta = Math.abs(after - before);
    expect(delta).toBeLessThanOrEqual(4);
    // Wait for the drill dimming to fade out, so the capture shows the settled page.
    await expect.poll(() => page.locator(".desk-shelf").evaluate(el => getComputedStyle(el).opacity)).toBe("1");
    await capture("5-return");
    await page.reload();
    await expect(current).toHaveText("Q2");
    const shelfState = wasRight ? "miss" : "ok";
    await expect(dot).toHaveClass("desk-dot " + shelfState);
    // The neighbours drill separately and say so.
    if (viewport.width !== 390) {
      await page.locator(".desk-nearby > summary").click();
      await page.locator(".desk-nearby .desk-drill").click();
      await expect(page.locator(".desk-drill-head")).toContainText("near Q2");
      await expect(page.locator(".desk-drill-head")).toContainText("1 of 2");
      await page.keyboard.press("Escape");
      await expect(q2).toBeFocused();
    }
    expect(errors).toEqual([]);
    console.log(JSON.stringify({ viewport, navClicks, answered, q2Before: before, q2After: after, delta, shelfAfterReload: shelfState }));
  } finally {
    await ctx.close();
  }
}

await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 5262, strictPort: true } });
try {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const viewport of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) await walk(browser, viewport);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
