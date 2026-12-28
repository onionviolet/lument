// Isolated smoke proof for note organization and the Mandarin reading aid.
// Uses a temporary Vite server on 127.0.0.1:5193 and a fresh Playwright context.
// No real learner origin, profile, source file, or learner data is accessed.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PORT || 5193);
const base = `http://127.0.0.1:${port}/`;
const root = process.cwd();
const tempProfile = await mkdtemp(path.join(tmpdir(), "lumen-notes-proof-"));
const results = [];
const errors = [];
const pass = (name) => {
  results.push(name);
  console.log("PASS", name);
};
const server = spawn(
  process.execPath,
  [path.join(root, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
);
let serverOutput = "";
server.stdout.on("data", (b) => (serverOutput += b.toString()));
server.stderr.on("data", (b) => (serverOutput += b.toString()));
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null)
      throw new Error(`Vite exited early:\n${serverOutput}`);
    try {
      const response = await fetch(base);
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(100);
  }
  if (!ready) throw new Error(`Vite did not start:\n${serverOutput}`);

  const context = await chromium.launchPersistentContext(tempProfile, {
    headless: true,
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  browser = context;
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (request) => errors.push(`request failed ${request.url()}: ${request.failure()?.errorText}`));

  await page.goto(base);
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await openSidebarPage(page, "Sources & notes");
  await page.getByRole("button", { name: "New note", exact: true }).first().click();
  const dialog = page.locator(".modal");
  await dialog.getByLabel("Note title").fill("Synthetic Mandarin note");
  await dialog.locator("textarea.note-editor").fill("{{银行|yín háng|bank}} and 学习");
  await dialog.getByRole("tab", { name: "Preview" }).click();
  await dialog.getByRole("button", { name: "Chinese reading aid", exact: true }).click();
  const words = dialog.locator(".chinese-word");
  await expect(words).toHaveCount(2);
  await expect(words.nth(0)).toHaveAttribute("data-reading-source", "annotation");
  await expect(words.nth(0)).toHaveAttribute("aria-label", /yín háng/);
  await expect(words.nth(0)).toHaveAttribute("aria-label", /bank/);
  const dictionaryWord = words.filter({ hasText: "学习" });
  await expect(dictionaryWord).toHaveAttribute("data-reading-source", "dictionary");
  await expect(dictionaryWord).toHaveAttribute("aria-label", /xué xí/);
  await expect(dictionaryWord).toHaveAttribute("aria-label", /to study|study/);
  await expect(dictionaryWord).toHaveAttribute("aria-label", /CC-CEDICT/);
  await words.nth(0).focus();
  await expect(words.nth(0)).toHaveAttribute("aria-expanded", "false");
  await words.nth(0).press("Enter");
  await expect(words.nth(0)).toHaveAttribute("aria-expanded", "true");
  await words.nth(0).press("Escape");
  await expect(words.nth(0)).toHaveAttribute("aria-expanded", "false");
  await expect(dialog).toBeVisible();
  pass("explicit annotation and automatic pinyin render with distinct provenance and meanings");
  pass("local dictionary meaning loads and Escape dismisses only the hint");

  await dialog.getByLabel("Add to a course").selectOption({ label: "Everyday Chinese" });
  await expect(dialog.getByLabel("Linked courses")).toContainText("Everyday Chinese");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: /^Notes ·/ }).click();
  await expect(page.getByRole("heading", { name: "Your notes" })).toBeVisible();
  await expect(page.locator(".note-row-title")).toContainText("Synthetic Mandarin note");

  await page.locator("#workspace-side").getByRole("button", { name: "Everyday Chinese", exact: true }).click();
  await expect(page.locator(".course-home h1")).toHaveText("Everyday Chinese");
  await expect(page.locator(".course-home").getByRole("heading", { name: "Recent notes" })).toBeVisible();
  await expect(page.locator(".course-home").getByRole("heading", { name: "Synthetic Mandarin note" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".course-home h1")).toHaveText("Everyday Chinese");
  await expect(page.locator(".course-home").getByRole("heading", { name: "Synthetic Mandarin note" })).toBeVisible();
  pass("course-linked note appears on its course home and remains linked after reload");

  await openSidebarPage(page, "Sources & notes");
  await page.getByRole("button", { name: /^Notes ·/ }).click();
  await page.locator(".note-library-tools").getByLabel("Course").selectOption("inbox");
  await expect(page.getByText("No notes match")).toBeVisible();
  await page.locator(".note-library-tools").getByLabel("Course").selectOption({ label: "Everyday Chinese" });
  await expect(page.locator(".note-row-title")).toContainText("Synthetic Mandarin note");
  await page.getByLabel("Sort notes").selectOption("title");
  await page.getByLabel("Find a note").fill("not-a-match");
  await expect(page.getByText("No notes match")).toBeVisible();
  await page.getByLabel("Find a note").fill("bank");
  await expect(page.locator(".note-row-title")).toContainText("Synthetic Mandarin note");
  pass("course filter, title sorting, search and empty results work for linked synthetic notes");

  await page.getByLabel("Find a note").fill("not-a-match");
  await expect(page.getByText("No notes match")).toBeVisible();
  await page.getByLabel("Find a note").fill("bank");
  await expect(page.locator(".note-row-title")).toContainText("Synthetic Mandarin note");
  pass("note search matches annotation text and handles empty results");

  if (errors.length) throw new Error(`Unexpected page errors: ${errors.join(" | ")}`);
  console.log(JSON.stringify({ date: new Date().toISOString(), base, profile: tempProfile, results, errors }, null, 2));
  await context.close();
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  await new Promise((resolve) => {
    if (server.exitCode !== null) return resolve();
    server.once("exit", resolve);
    setTimeout(resolve, 2000).unref();
  });
  await rm(tempProfile, { recursive: true, force: true });
}
