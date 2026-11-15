// Browser proof for the source reader: reader bar, PDF page jump, menu dismissal,
// focus view, Chinese word card pin and Escape, and Cmd/Ctrl +/- zoom.
// Run `npm run build` first. Serves dist/ on port 5195 (never 5173) in an isolated
// in-memory Chrome context with synthetic sources only. Not human acceptance.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PROOF_PORT || 5195);
if (port === 5173) throw new Error("Refusing to use the real-data origin port 5173.");
const origin = `http://127.0.0.1:${port}`;
const mod = process.platform === "darwin" ? "Meta" : "Control";

function pdf(pageTexts) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageTexts.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pageTexts.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let i = 0; i < pageTexts.length; i++) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    const stream = `BT /F1 16 Tf 50 700 Td (${pageTexts[i]}) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  let text = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(text));
    text += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(text);
}

let passed = 0;
async function step(label, fn) {
  await fn();
  passed++;
  console.log("PASS", label);
}

const server = spawn(
  "npx",
  ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: "ignore" },
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
let code = 1;
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (server.exitCode !== null) throw new Error(`Preview exited early; is port ${port} in use?`);
    await sleep(200);
  }
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin);
  const sidebar = page.locator(".sidebar");
  const openSources = () => openSidebarPage(page, "Sources & notes");

  // Synthetic sources: a four-page PDF and a short Chinese text.
  await openSources();
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page.locator("input[type=file]").first().setInputFiles({
    name: "Reader fixture.pdf",
    mimeType: "application/pdf",
    buffer: pdf(["Reader page 1", "Reader page 2", "Reader page 3", "Reader page 4"]),
  });
  await page.getByRole("button", { name: "Preserve document source" }).click();
  const bar = page.getByRole("group", { name: "Reading layout" });

  await step("reader bar shows view, page and size controls for a PDF", async () => {
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "Reading text" })).toBeVisible();
    await expect(bar.getByLabel("PDF page", { exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Increase source text size" })).toBeVisible();
  });

  await step("page jump: select, next and previous", async () => {
    const select = bar.getByLabel("PDF page", { exact: true });
    await select.selectOption("3");
    await expect(page.getByText("Reader page 3")).toBeVisible();
    await bar.getByRole("button", { name: "Next page" }).click();
    await expect(select).toHaveValue("4");
    await expect(bar.getByRole("button", { name: "Next page" })).toBeDisabled();
    await bar.getByRole("button", { name: "Previous page" }).click();
    await expect(select).toHaveValue("3");
  });

  await step("More menu closes on an outside press and on Escape", async () => {
    const more = page.locator(".reader-bar details.reader-more");
    await more.locator("summary").click();
    await expect(more).toHaveAttribute("open", "");
    await page.locator("h1, h2").first().click({ force: true });
    await expect(more).not.toHaveAttribute("open", "");
    await more.locator("summary").click();
    await expect(more).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(more).not.toHaveAttribute("open", "");
  });

  await step("Page layout menu in the original PDF view closes on Escape", async () => {
    await bar.getByRole("button", { name: "Original page", exact: true }).click();
    const layout = page.locator(".pdf-original details.reader-more, details.reader-more:has(> summary:text('Page layout'))").first();
    await layout.locator("summary").click();
    await expect(layout).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(layout).not.toHaveAttribute("open", "");
    await page.mouse.click(5, 5);
    await bar.getByRole("button", { name: "Reading text" }).click();
  });

  await step("focus view hides chrome; Escape with a menu open closes only the menu", async () => {
    await bar.getByRole("button", { name: "Focus view" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await expect(sidebar).toBeHidden();
    await expect(page.locator(".source-back")).toBeHidden();
    const more = page.locator(".reader-bar details.reader-more");
    await more.locator("summary").click();
    await page.keyboard.press("Escape");
    await expect(more).not.toHaveAttribute("open", "");
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
    await expect(sidebar).toBeVisible();
  });

  await step("leaving a source in focus view does not carry focus to the next source", async () => {
    await bar.getByRole("button", { name: "Focus view" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.goBack();
    await expect(page.locator(".source-back")).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
    await page.locator(".source-card", { hasText: "Reader fixture" }).first().click();
    await expect(bar).toBeVisible();
    await expect(page.locator(".source-back")).toBeVisible();
    await expect(bar.getByRole("button", { name: "Focus view" })).toHaveAttribute("aria-pressed", "false");
  });

  // Chinese text source.
  await page.locator(".source-back").click();
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page.getByLabel("Title").fill("Reader Chinese fixture");
  await page.getByLabel("Original text").fill("我们学习中文。今天天气很好。");
  await page.getByRole("button", { name: "Preserve text source" }).click();

  await step("word card: hover glance, click pins, Escape closes without leaving focus view", async () => {
    await bar.getByRole("button", { name: "Chinese reading aid" }).click();
    const word = page.locator(".chinese-word").first();
    await expect(word).toBeVisible();
    await bar.getByRole("button", { name: "Focus view" }).click();
    await word.hover();
    await expect(page.locator(".word-card")).toBeVisible();
    await word.click();
    await expect(page.locator(".word-card[data-pinned]")).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(page.locator(".word-card[data-pinned]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".word-card")).toHaveCount(0);
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
  });

  await step("Cmd/Ctrl +/- and 0 change the reading size", async () => {
    const size = () =>
      page.locator(".chinese-word").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    await page.locator(".chinese-word").first().click();
    await page.keyboard.press("Escape");
    const start = await size();
    await page.keyboard.press(`${mod}+=`);
    await expect.poll(size).toBeGreaterThan(start);
    await page.keyboard.press(`${mod}+-`);
    await page.keyboard.press(`${mod}+-`);
    await expect.poll(size).toBeLessThan(start);
    await page.keyboard.press(`${mod}+0`);
    await expect.poll(size).toBe(start);
  });

  await step("word card colours follow the dark theme", async () => {
    const colours = async () => {
      await page.locator(".chinese-word").first().click();
      const bg = await page.locator(".word-card").evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.keyboard.press("Escape");
      return bg;
    };
    const light = await colours();
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    const dark = await colours();
    assert.notEqual(light, dark);
  });

  console.log(`${passed} reader checks passed`);
  code = 0;
} catch (error) {
  console.error("FAIL", error);
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
