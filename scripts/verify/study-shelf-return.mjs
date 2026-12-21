// After npm run build, generate an isolated course with the worked number-theory sheet:
// STAGE3_PROOF_OUT=work/shelf-return SHELF_LESSON_PROOF=1 npm test -- src/stage3-proof-fixture.test.ts
// node scripts/verify/study-shelf-return.mjs
import { chromium, fresh } from "../../src/desk/walk/common.mjs";
import { expect } from "@playwright/test";
import { preview } from "vite";
import { mkdir, writeFile } from "node:fs/promises";

const out = "work/shelf-return/after";
await mkdir(out, { recursive: true });
const port = 5296, base = `http://127.0.0.1:${port}/`;
const server = await preview({ preview: { host: "127.0.0.1", port, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = {};
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, animations: "disabled" });
async function open(file) {
  const { page } = await fresh(browser, base, { width: 1366, height: 768 }, file);
  page.setDefaultTimeout(8000);
  // Let the queued restore reach IndexedDB before navigating away from Settings.
  await page.waitForTimeout(500);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await page.goto("about:blank");
  await page.goto(base + "?shell=study");
  await page.locator("[aria-labelledby=shelf-courses] button", { hasText: "Number theory" }).first().click();
  await page.locator("#guide-item-Q2").waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}
async function measure(page, name, expected = "Q2") {
  await page.waitForTimeout(450); // Include scroll-follow and the layout updates.
  const m = await page.evaluate(() => {
    const box = s => document.querySelector(s).getBoundingClientRect();
    return {
      width: innerWidth, read: box(".desk-read").width, top: box(".desk-read").y,
      Q1: box("#guide-item-Q1").y, Q2: box("#guide-item-Q2").y,
      active: document.querySelector(".desk-shelf a[aria-current] b")?.textContent,
      over: document.documentElement.scrollHeight - innerHeight,
      horizontal: document.documentElement.scrollWidth - innerWidth,
    };
  });
  results[name] = m;
  console.log(name, m);
  expect(m.active).toBe(expected);
  expect(Math.abs(m[expected] - m.top)).toBeLessThan(24);
  expect(m.over).toBeLessThanOrEqual(2);
  expect(m.horizontal).toBe(0);
  return m;
}
try {
  const p = await open("work/shelf-return/stage3.lumen.zip");
  const opening = await measure(p, "open", "Q1");
  expect(opening.Q1).toBeLessThan(200);
  await expect(p.locator("#guide-item-Q1 input").first()).toBeInViewport();
  await shot(p, "open");
  await p.locator('.desk-shelf a[href="#guide-item-Q2"]').click();
  await measure(p, "jump");
  const notes = p.locator(".desk-shelf .desk-overview");
  await notes.click();
  await expect(p.locator(".guide-prov")).toBeInViewport();
  await expect(notes).toHaveText("Back to Q2");
  await notes.click();
  const read = await measure(p, "read");
  await shot(p, "read");
  await p.locator(".desk-explore .desk-drill").click();
  await expect(p.locator(".desk-drill-q")).toContainText("3¹⁴");
  await p.waitForTimeout(450);
  await shot(p, "practice");
  const primary = p.locator(".desk-drill-actions .primary");
  for (let i = 0; i < 3; i++) {
    await p.locator(".desk-option").nth(1).click();
    await primary.click();
    await expect(p.locator(".desk-feedback")).toContainText("Right.");
    if (!i) {
      await expect(p.locator(".desk-feedback")).toContainText("Dividing 9 by 7 leaves 2");
      await p.locator(".desk-feedback").scrollIntoViewIfNeeded();
      await shot(p, "feedback");
    }
    await primary.click();
  }
  const returned = await measure(p, "return");
  expect(Math.abs(returned.Q2 - read.Q2)).toBeLessThan(4);
  await expect(p.locator("#guide-item-Q2")).toHaveAttribute("data-drill", /3 of 3/);
  await shot(p, "return");
  let previous = 500;
  for (const width of [1280, 1366, 1440, 1536]) {
    await p.setViewportSize({ width, height: 900 });
    await p.locator("#guide-item-Q2").evaluate(el => el.scrollIntoView({ block: "start" }));
    const { read } = await measure(p, String(width));
    expect(read).toBeGreaterThan(previous);
    previous = read;
    if (width === 1440) await shot(p, "laptop");
  }
  await p.getByRole("button", { name: "Workshop" }).click();
  await p.getByRole("menuitem", { name: /Settings and backup/ }).click();
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Download complete backup" }).click(),
  ]);
  const copy = out + "/copy.lumen.zip";
  await download.saveAs(copy);
  await p.context().close();
  const q = await open(copy);
  await measure(q, "restore");
  await shot(q, "restored");
  await expect(q.locator(".desk-explore")).toContainText("Right last time");
  console.log("PASS");
} finally {
  await writeFile(out + "/result.json", JSON.stringify(results, null, 2));
  await browser.close();
  server.httpServer.closeAllConnections();
  await server.close();
}
