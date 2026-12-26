// The course page's "Open course desk" button opens the desk at the course, the way
// back works, and the desk reopens on the same item. Needs the stage3 fixture and a build.
import { expect } from "@playwright/test";
import { preview } from "vite";
import { chromium, fresh } from "./common.mjs";

const base = "http://127.0.0.1:5266/";
const server = await preview({ preview: { host: "127.0.0.1", port: 5266, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const { page } = await fresh(browser, base, { width: 1366, height: 768 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: /Number theory/ }).first().click();
  await page.getByRole("button", { name: "Guide", exact: true }).or(page.getByRole("link", { name: "Guide", exact: true })).first().click();
  const door = page.getByRole("button", { name: "Open course desk" });
  await door.click();
  const current = page.locator('.desk-shelf a[aria-current="true"] b');
  await expect(current).toBeAttached();
  await page.locator("#guide-item-Q2").evaluate(item => item.scrollIntoView({ block: "start" }));
  await expect(current).toHaveText("Q2");
  await page.getByRole("link", { name: "Open Lumen" }).click();
  await door.click();
  await expect(current).toHaveText("Q2");
  expect(errors).toEqual([]);
  console.log("PASS desk opens from the course, returns, and reopens on Q2");
} finally {
  await browser.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
