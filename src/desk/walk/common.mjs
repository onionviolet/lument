import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "../../../scripts/verify/sidebar-nav.mjs";

export { chromium };
export async function fresh(browser, base, viewport, backup = "work/stage3-proof/stage3.lumen.zip") {
  const ctx = await browser.newContext({ viewport, colorScheme: "light", timezoneId: "America/New_York" });
  const page = await ctx.newPage();
  await page.goto(base);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles(backup);
  const restore = page.getByRole("button", { name: "Restore validated backup", exact: true });
  await page.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await restore.click();
  await expect(restore).toHaveCount(0);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return { ctx, page };
}
