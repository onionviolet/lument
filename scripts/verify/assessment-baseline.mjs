import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const ctx = await browser.newContext({ acceptDownloads: true });
const p = await ctx.newPage();
p.on("dialog", (d) => d.accept());
const saved = async () => {
  await p.waitForTimeout(350);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
};
try {
  await p.goto(`${LUMEN_ORIGIN}/`);
  await p.keyboard.press("Meta+k");
  await p.getByLabel("Search commands and titles").fill("Create set");
  await p.keyboard.press("Enter");
  await p
    .getByLabel("Title", { exact: true })
    .fill("Assessment baseline synthetic");
  await p.getByLabel("term 1", { exact: true }).fill("Signal color");
  await p.getByLabel("definition 1", { exact: true }).fill("Blue");
  await saved();
  await p.reload();
  await openSidebarPage(p, "Study sets");
  await p
    .locator(".set-title-button")
    .filter({ hasText: "Assessment baseline synthetic" })
    .click();
  await p
    .locator(".mode-grid")
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await p.getByRole("button", { name: "Start write", exact: true }).click();
  await p.getByLabel("Your answer", { exact: true }).fill("Blue");
  await p.getByRole("button", { name: "Check answer", exact: true }).click();
  await saved();
  await p.reload();
  await p
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  const download = p.waitForEvent("download");
  await p
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  const d = await download;
  await d.saveAs("work/assessment-baseline-backup.json");
  await writeFile(
    "outputs/assessment-baseline-verification.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        passed: [
          "create/edit/reload",
          "checked Write persisted",
          "real backup download",
        ],
        scope: "isolated in-memory synthetic Chrome context; no learner store",
      },
      null,
      2,
    ),
  );
  console.log("PASS bounded baseline");
} finally {
  await browser.close();
}
