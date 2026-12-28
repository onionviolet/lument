import { _electron as electron } from "playwright";
import { expect } from "@playwright/test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
const profile = path.resolve("work/desktop-proof-profile");
await rm(profile, { recursive: true, force: true });
await mkdir("outputs", { recursive: true });
const executablePath = path.resolve(
  "work/desktop-packages/Lumen-darwin-arm64/Lumen.app/Contents/MacOS/Lumen",
);
const options = {
  executablePath,
  env: {
    ...process.env,
    LUMEN_DESKTOP_PROFILE: profile,
    LUMEN_DESKTOP_TEST: "1",
  },
};
const results = [],
  errors = [];
let app;
const pass = (s) => {
  results.push(s);
  console.log("PASS", s);
};
async function saved(page) {
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
try {
  app = await electron.launch(options);
  let page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("dialog", (d) =>
    (d.type() === "prompt" ? d.accept("CLEAR") : d.accept()).catch((error) => {
      if (!error.message.includes("No dialog is showing")) throw error;
    }),
  );
  page.on("pageerror", (e) => errors.push(e.message));
  await saved(page);
  expect(page.url()).toBe("lumen://app/");
  await expect(page.locator(".desktop-profile-note")).toContainText(
    "separate from browser data",
  );
  expect(await page.evaluate(() => typeof require)).toBe("undefined");
  const isolation = await app.evaluate(({ BrowserWindow }) => {
    const p =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      sandbox: p.sandbox,
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
    };
  });
  expect(isolation).toEqual({
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  });
  pass(
    "packaged arm64 app boots from local assets with isolated sandboxed renderer",
  );
  await page
    .getByRole("button", { name: "Create folder", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "New folder" })
    .getByLabel("Name", { exact: true })
    .fill("Native folder");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await saved(page);
  await expect(
    page.locator(".folder-link").filter({ hasText: "Native folder" }),
  ).toBeVisible();
  pass("native folder naming uses an app dialog");

  await page.locator(".course-rail button").first().click();
  await page
    .getByRole("button", { name: "Capture for this course", exact: true })
    .click();
  let d = page.getByRole("dialog", { name: "Quick capture" });
  await d
    .getByLabel("Capture title", { exact: true })
    .fill("Desktop-only synthetic note");
  await d
    .getByLabel("Note", { exact: true })
    .fill("Written in the isolated desktop profile.");
  await d.getByRole("button", { name: "Save capture", exact: true }).click();
  await saved(page);
  await page
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  const preference = page.getByRole("checkbox", {
    name: /Enable global quick capture/,
  });
  await expect(preference).not.toBeChecked();
  await preference.check();
  await expect
    .poll(async () => page.evaluate(() => window.lumenDesktop.info()))
    .toMatchObject({ globalCapture: true, shortcutAvailable: true });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send("lumen:capture"),
  );
  await expect(
    page.getByRole("dialog", { name: "Quick capture" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel capture" }).click();
  await page.screenshot({ path: "outputs/lumen-desktop-settings.png" });
  pass("opt-in global shortcut registration and native capture event work");
  await app.close();
  app = undefined;
  app = await electron.launch(options);
  page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) =>
    (d.type() === "prompt" ? d.accept("CLEAR") : d.accept()).catch((error) => {
      if (!error.message.includes("No dialog is showing")) throw error;
    }),
  );
  await saved(page);
  await page
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await expect(
    page.getByRole("checkbox", { name: /Enable global quick capture/ }),
  ).toBeChecked();
  await page
    .getByRole("checkbox", { name: /Enable global quick capture/ })
    .uncheck();
  await page.getByRole("button", { name: "Open command palette" }).click();
  d = page.getByRole("dialog", { name: "Go to saved work" });
  await d
    .getByLabel("Search commands and titles")
    .fill("Desktop-only synthetic note");
  await d.getByLabel("Search commands and titles").press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Edit note" }).getByLabel("Your note"),
  ).toContainText("Written in the isolated desktop profile.");
  await page.getByRole("button", { name: "Close dialog" }).click();
  pass("quit and relaunch preserve learner content and desktop preference");
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send("lumen:file", {
      name: "native-open.txt",
      bytes: new Uint8Array(Buffer.from("Synthetic native-open source.")),
    }),
  );
  d = page.getByRole("dialog", { name: "Quick capture" });
  await expect(d.locator(".capture-preview")).toContainText(
    "Synthetic native-open source.",
  );
  await d.getByRole("button", { name: "Save capture" }).click();
  await saved(page);
  pass(
    "native file handoff reaches reviewable capture and preserves selected bytes",
  );
  await page
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await page.getByLabel("Type CLEAR").fill("CLEAR");
  await page
    .getByRole("button", { name: "Delete workspace", exact: true })
    .click();
  await expect(page.locator(".course-rail button")).toHaveCount(0);
  await saved(page);
  await page
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await page
    .locator("input[type=file]")
    .setInputFiles("work/course-workspace.lumen.zip");
  await page.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved(page);
  await page.getByRole("button", { name: "Open command palette" }).click();
  d = page.getByRole("dialog", { name: "Go to saved work" });
  await d.getByLabel("Search commands and titles").fill("Recoverable draft");
  await d.getByLabel("Search commands and titles").press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Edit note" }).getByLabel("Your note"),
  ).toContainText("Keep me after a failed save.");
  await page.getByRole("button", { name: "Close dialog" }).click();
  pass(
    "explicit browser backup transfer restores notes and media into desktop profile",
  );
  await saved(page);
  await page.context().setOffline(true);
  await page.reload();
  await saved(page);
  await expect(page.locator(".desktop-profile-note")).toBeVisible();
  await page.context().setOffline(false);
  pass("packaged app reloads offline without the preview server");
  expect(errors).toEqual([]);
  await writeFile(
    "outputs/desktop-verification.json",
    JSON.stringify(
      { date: "2026-10-21", executablePath, profile, results, errors },
      null,
      2,
    ),
  );
} finally {
  if (app) await app.close();
}
