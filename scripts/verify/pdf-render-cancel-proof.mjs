import { pdf } from "./pdf-fixture.mjs";
// Browser proof for the original-PDF view's render status: a progress line in a
// polite live region, Stop rendering by keyboard, drawn pages kept with their count,
// Render the rest, and the extracted-text fallback. Run `npm run build` first.
// Serves dist/ on port 5244 (never 5173) in isolated in-memory Chrome contexts with a
// synthetic 36-page PDF. Throttles the CPU through CDP so rendering is slow enough
// to stop. Captures go to work/proof-output/pdf-render-cancel/. Not human acceptance.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PROOF_PORT || 5244);
if ([5173, 5192, 5195].includes(port)) throw new Error(`Refusing reserved port ${port}.`);
const origin = `http://127.0.0.1:${port}`;
const out = "work/proof-output/pdf-render-cancel";
const PAGES = 36;
await mkdir(out, { recursive: true });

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
  const buffer = pdf(Array.from({ length: PAGES }, (_, i) => `Cancel fixture page ${i + 1}`));
  for (const [name, viewport] of [
    ["desktop", { width: 1280, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const cdp = await ctx.newCDPSession(page);
    await page.goto(origin);
    await openSidebarPage(page, "Sources & notes");
    await page.getByRole("button", { name: "Add source", exact: true }).click();
    await page.locator(".modal input[type=file]").first().setInputFiles({
      name: "Cancel fixture.pdf",
      mimeType: "application/pdf",
      buffer,
    });
    await page.getByRole("button", { name: "Preserve document source" }).click();
    const bar = page.getByRole("group", { name: "Reading layout" });
    await expect(bar).toBeVisible();
    const status = page.locator(".pdf-render-status [role=status]");
    const stop = page.getByRole("button", { name: "Stop rendering" });
    const rest = page.getByRole("button", { name: "Render the rest" });
    const viewer = page.locator(".pdf-scroll-viewport");
    const canvases = () => page.locator(".pdfViewer .canvasWrapper canvas").count();
    const drawnFromStatus = async () =>
      Number(/Stopped\. (\d+) of 36 pages drawn\./.exec((await status.textContent()) ?? "")?.[1]);
    const keepBusy = () => {
      const timer = setInterval(
        () => void viewer.evaluate((el) => (el.scrollTop += 500)).catch(() => {}),
        150,
      );
      return () => clearInterval(timer);
    };
    const stopByKeyboard = async () => {
      const done = keepBusy();
      try {
        await expect(stop).toBeVisible({ timeout: 30000 });
        await stop.focus();
        await expect(stop).toBeFocused();
        await page.keyboard.press("Enter");
      } finally {
        done();
      }
    };

    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 40 });
    await bar.getByRole("button", { name: "Original page", exact: true }).click();

    await step(`${name}: status region is mounted and a progress line appears`, async () => {
      await expect(status).toHaveAttribute("aria-live", "polite");
      await expect(status).toHaveText("");
      const done = keepBusy();
      try {
        await expect(status).toHaveText(new RegExp(`Rendering page \\d+ of ${PAGES}\\.`), { timeout: 30000 });
      } finally {
        done();
      }
    });

    await step(`${name}: Stop rendering is reached and pressed by keyboard`, async () => {
      await stopByKeyboard();
      await expect(status).toHaveText(/Stopped\. \d+ of 36 pages drawn\./);
    });

    let drawn = 0;
    await step(`${name}: drawn pages stay and the count matches`, async () => {
      // A page that was already finishing when Stop landed may still count once;
      // after that the count must hold.
      await sleep(800);
      drawn = await drawnFromStatus();
      assert.ok(drawn >= 1 && drawn < PAGES, `drawn ${drawn}`);
      await sleep(800);
      assert.equal(await drawnFromStatus(), drawn);
      // A page abandoned mid-draw can leave an empty canvas, so drawn pages are a floor.
      assert.ok((await canvases()) >= drawn, "every drawn page keeps its canvas");
      await expect(rest).toBeVisible();
      await expect(stop).toHaveCount(0);
      await page.screenshot({ path: `${out}/${name}-stopped.png` });
    });

    await step(`${name}: scrolling while stopped draws nothing more`, async () => {
      const before = await canvases();
      await viewer.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await sleep(1500);
      assert.equal(await canvases(), before);
      assert.equal(await drawnFromStatus(), drawn);
      await viewer.evaluate((el) => (el.scrollTop = 0));
    });

    await step(`${name}: the text fallback is offered`, async () => {
      await expect(page.getByRole("button", { name: "Read extracted text" })).toBeVisible();
    });

    await step(`${name}: Render the rest by keyboard draws more and the status clears`, async () => {
      await rest.focus();
      await page.keyboard.press("Enter");
      await expect(status).not.toHaveText(/Stopped/);
      // Pages near the top are already drawn; move on to ones that are not.
      await viewer.evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
      await expect.poll(canvases, { timeout: 30000 }).toBeGreaterThan(drawn);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await expect(status).toHaveText("", { timeout: 30000 });
      await expect(stop).toHaveCount(0);
      await expect(rest).toHaveCount(0);
    });

    await step(`${name}: the last page draws once scrolled to`, async () => {
      await viewer.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await expect(page.locator('.pdfViewer .page[data-page-number="36"] canvas')).toHaveCount(1, {
        timeout: 30000,
      });
      await expect(status).toHaveText("", { timeout: 30000 });
      await page.screenshot({ path: `${out}/${name}-complete.png` });
    });

    await step(`${name}: the extracted text opens from the fallback after a stop`, async () => {
      await viewer.evaluate((el) => (el.scrollTop = 0));
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 40 });
      await stopByKeyboard();
      await page.getByRole("button", { name: "Read extracted text" }).click();
      await expect(bar.getByRole("button", { name: "Reading text" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".document-text")).toContainText("Cancel fixture page");
    });
    await ctx.close();
  }
  console.log(`${passed} checks passed`);
  code = 0;
} catch (error) {
  console.error(error);
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
