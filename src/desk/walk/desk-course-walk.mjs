import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { expect } from "@playwright/test";
import { preview } from "vite";
import { chromium, fresh } from "./common.mjs";

// The new-user route: pack the example course folder, restore it beside the sample courses, then drill it.
const base = "http://127.0.0.1:5266/";
const out = "work/course-captures";
const zip = out + "/counting-basics.lumen.zip";

async function walk(browser, viewport) {
  const { ctx, page } = await fresh(browser, base, viewport, zip);
  try {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.waitForTimeout(3000);
    await page.goto("about:blank");
    await page.goto(base + "#desk&course=counting-basics&spot=Q2");
    const phone = viewport.width === 390;
    const panel = page.locator(".desk-panel");
    const item = page.locator("#guide-item-Q2");
    const capture = state => page.screenshot({ path: `${out}/${viewport.width}-${state}.png` });
    await expect(page.locator('.desk-shelf a[aria-current="true"] b')).toHaveText("Q2");
    const ways = panel.locator(".desk-explore > .desk-ways > li");
    await expect(ways).toHaveCount(2);
    await expect(ways.locator(".badge")).toHaveText(["AI-checked", "AI-checked"]);
    await page.evaluate(() => document.fonts.ready);
    await capture("open");
    const before = (await item.boundingBox()).y;
    await panel.locator(phone ? ".desk-quick-drill" : ".desk-explore > .desk-drill").click();

    // A typed answer drills beside the page, in the panel's ordinary width.
    await expect(panel.locator(".quiz-card .badge").first()).toContainText("Calculation with units");
    await expect(panel.locator(".quiz-card .badge").nth(1)).toHaveText("AI-checked");
    await expect(page.locator(".desk.wide-drill")).toHaveCount(0);
    await panel.getByRole("textbox", { name: "Your answer", exact: true }).fill("720");
    await panel.getByRole("button", { name: "Check answer", exact: true }).click();
    await expect(panel.locator(".quiz-result h3")).toContainText("✓ Correct");
    await capture("typed");
    await panel.locator(".quiz-bar").getByRole("button", { name: "Next", exact: true }).click();
    await panel.getByRole("radio", { name: /24$/ }).click();
    await panel.getByRole("button", { name: /^Check/ }).click();
    await expect(panel.locator(".desk-feedback")).toContainText("Right.");
    await panel.getByRole("button", { name: /^Finish/ }).click();
    await expect(item).toBeFocused();
    const delta = Math.abs((await item.boundingBox()).y - before);
    expect(delta).toBeLessThanOrEqual(4);
    await expect(page.locator(".desk-save")).toHaveText("Saved on this device");
    await page.reload();
    await expect(page.locator('.desk-shelf a[href="#guide-item-Q2"] .desk-dot')).toHaveClass("desk-dot ok");
    expect(errors).toEqual([]);
    console.log(JSON.stringify({ viewport, delta, drilled: 2 }));
  } finally {
    await ctx.close();
  }
}

await mkdir(out, { recursive: true });
execFileSync(process.execPath, ["scripts/course/build-course.mjs", "studio/examples/courses/counting-basics", "--out", zip], { stdio: "inherit" });
const server = await preview({ preview: { host: "127.0.0.1", port: 5266, strictPort: true } });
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
