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
    await capture("2-reading");
    const before = (await q2.boundingBox()).y;
    const wasRight = await dot.evaluate(el => el.classList.contains("ok"));
    const button = viewport.width === 390 ? page.locator(".desk-quick-drill") : page.locator(".desk-drill");
    await button.click();
    await expect(page.locator(".desk-drillbox .desk-way-head")).toContainText("from Q2");
    const navClicks = await page.evaluate(() => window.walkClicks);
    expect(navClicks).toBe(1);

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
    await expect(q2).toBeFocused();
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
