import { mkdir } from "node:fs/promises";
import { expect } from "@playwright/test";
import { preview } from "vite";
import { openSidebarPage } from "../../../scripts/verify/sidebar-nav.mjs";
import { chromium, fresh } from "./common.mjs";

const base = "http://127.0.0.1:5265/";
const out = "work/x2-captures";

// The standard backup has five domain banks and no course. File them exactly as a learner would.
async function fileFixture(page) {
  await openSidebarPage(page, "Courses");
  await page.getByRole("button", { name: "Create course", exact: true }).click();
  await page.getByLabel("Course title").fill("Synthetic EMT");
  await page.getByRole("button", { name: "Create course home" }).click();
  await openSidebarPage(page, "Question collections");
  const filing = page.locator(".file-collections");
  await filing.locator("summary").click();
  await filing.getByRole("checkbox", { name: "EMT (5)", exact: true }).check();
  const select = filing.getByRole("combobox");
  await select.selectOption({ label: "Synthetic EMT" });
  const courseId = await select.inputValue();
  await filing.getByRole("button", { name: "File 5 collections into Synthetic EMT" }).click();
  await expect(filing.getByRole("status")).toContainText("Filed 5 collections");
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return courseId;
}

async function walk(browser, viewport) {
  const { ctx, page } = await fresh(browser, base, viewport, "work/emt-proof/emt-synthetic.lumen.zip");
  try {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.waitForTimeout(3000);
    const course = await fileFixture(page);
    // Filing saves after the save bar changes; leaving at once loses it (see the restore note above).
    await page.waitForTimeout(3000);
    await page.goto("about:blank");
    await page.goto(base + "#desk&" + new URLSearchParams({ course }));
    const phone = viewport.width === 390;
    if (phone) await page.locator(".desk-shelf-toggle").click();
    const shelf = page.locator(".desk-shelf");
    const choice = shelf.getByRole("link", { name: /^Options table/ });
    await choice.click();
    const reader = page.locator(".desk-read");
    const panel = page.locator(".desk-panel");
    await expect(reader.getByRole("heading", { level: 1 })).toHaveText("Options table");
    await expect(reader.getByRole("heading", { name: "Complete each sentence" })).toBeVisible();
    await expect(reader.getByText(/Received completes the first sentence/)).toBeHidden();
    await page.evaluate(() => document.fonts.ready);
    const anchor = reader.locator("section").filter({ has: page.getByRole("heading", { name: "Complete each sentence" }) });
    await anchor.locator("summary").click();
    await expect(anchor.getByText(/Received completes the first sentence/)).toBeVisible();
    await anchor.evaluate(el => el.scrollIntoView({ block: "start" }));
    const before = (await anchor.boundingBox()).y;
    const scroll = await reader.evaluate(el => el.scrollTop);
    expect(scroll).toBeGreaterThan(0);
    const capture = state => page.screenshot({ path: `${out}/${viewport.width}-${state}.png` });
    await capture("reading");
    await page.evaluate(() => {
      window.clickCount = 0;
      document.addEventListener("click", () => window.clickCount++, true);
    });
    await panel.locator(phone ? ".desk-quick-drill" : ".desk-drill").click();
    await expect(page.locator(".desk.wide-drill .desk-panel .quiz-card")).toBeVisible();
    const clicks = await page.evaluate(() => window.clickCount);
    expect(clicks).toBe(1);
    await expect.poll(() => shelf.evaluate(el => getComputedStyle(el).opacity)).toBe("0.3");
    await expect(anchor.getByText(/Received completes the first sentence/)).toBeHidden();
    let answered = 0;
    for (let i = 0; i < 3; i++) {
      await panel.getByRole("radio", { name: /-A: Synthetic option \d+-1$/ }).check();
      await panel.getByRole("radio", { name: /-B: Synthetic option \d+-2$/ }).check();
      await panel.getByRole("button", { name: "Check answer", exact: true }).click();
      await expect(panel.locator(".quiz-result h3")).toContainText("Correct");
      answered++;
      if (i === 0) await capture("drill");
      await panel.locator(".quiz-bar").getByRole("button", { name: i === 2 ? "Finish" : "Next", exact: true }).click();
    }
    await expect(reader.getByRole("heading", { level: 1 })).toHaveText("Options table");
    await expect.poll(() => shelf.evaluate(el => getComputedStyle(el).opacity)).toBe("1");
    await expect(page.locator(".desk-save")).toHaveText("Saved on this device");
    const after = (await anchor.boundingBox()).y;
    const delta = Math.abs(before - after);
    expect(delta).toBeLessThanOrEqual(4);
    await expect(anchor.getByText(/Received completes the first sentence/)).toBeVisible();
    await capture("returned");
    await page.reload();
    await expect(reader.getByRole("heading", { level: 1 })).toHaveText("Options table");
    await expect(panel.locator(".desk-explore")).toContainText("3 tried");
    expect(errors).toEqual([]);
    console.log(JSON.stringify({ viewport, type: "options-table", clicks, answered, before, after, delta, triedAfterReload: 3 }));
  } finally {
    await ctx.close();
  }
}

await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 5265, strictPort: true } });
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
