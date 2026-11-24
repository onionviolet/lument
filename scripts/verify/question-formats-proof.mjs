// Browser proof of authoring and grading the extended quiz formats.
// Run after npm run build. This uses a fresh Chrome profile and port 5196.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = 5196;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
let browser;
try {
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw Error("Preview exited");
    try { if ((await fetch(origin)).ok) break; } catch {}
    await sleep(150);
  }
  browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles("src/fixtures/old-v1-backup.json");
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await openSidebarPage(page, "Question collections");
  await page.getByRole("button", { name: /^Old collection ·?/ }).last().click();
  await page.getByRole("button", { name: "Edit questions and keys" }).click();
  await page.getByLabel("Collection title", { exact: true }).fill("Extended format proof");
  async function question(format, prompt) {
    await page.getByLabel("New question format").selectOption(format);
    await page.getByRole("button", { name: "Add question", exact: true }).click();
    const item = page.locator("article.panel").filter({ has: page.getByLabel("Question prompt") }).last();
    await item.getByLabel("Question prompt").fill(prompt);
    return item;
  }
  const spot = await question("hotspot", "Select the center of the synthetic image.");
  await spot.getByLabel("Question image file").setInputFiles({
    name: "synthetic-hotspot.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAIAAAC2BqGFAAAA9klEQVR4nO3QQQ2AMAAEwfrBEV7QyRsR/BFBQsN2khVwN+M6b33QmL5gkUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FeiFoffteN/0F6BBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRogf5FoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt3qAUglGYPjURQuAAAAAElFTkSuQmCC", "base64"),
  });
  await spot.getByLabel("Image alt text").fill("Synthetic square diagram with a center target.");
  await spot.getByLabel("Left edge (%)").fill("35");
  await spot.getByLabel("Top edge (%)").fill("35");
  await spot.getByLabel("Right edge (%)").fill("65");
  await spot.getByLabel("Bottom edge (%)").fill("65");
  await spot.getByLabel("Correct region description").fill("Central region");
  await expect(spot.locator(".diagram-region")).toBeVisible();

  const matrix = await question("matrix", "Enter the identity matrix.");
  for (const [cell, number] of [["1, column 1", "1"], ["1, column 2", "0"], ["2, column 1", "0"], ["2, column 2", "1"]]) {
    await matrix.getByLabel("Row " + cell, { exact: true }).fill(number);
  }
  const graph = await question("plot-points", "Plot the point (2, −1).");
  await graph.getByLabel("Point 1 X").fill("2");
  await graph.getByLabel("Point 1 Y").fill("-1");
  await expect(graph.locator(".coordinate-dot")).toHaveCount(1);
  const algebra = await question("polynomial", "Enter x squared minus one.");
  await algebra.getByLabel("Correct polynomial in x").fill("x^2-1");
  const numeric = await question("numeric", "Enter a length of 1.5 meters.");
  await numeric.getByLabel("Correct value").fill("1.5");
  await numeric.getByLabel("Unit", { exact: true }).fill("m");
  await numeric.getByLabel("Accept equivalent units").check();
  const written = await question("short-answer", "Explain why identity matrices are useful.");
  await written.getByLabel("Rubric point 1").fill("Says they leave the input unchanged.");
  await written.getByLabel("Explanation", { exact: true }).fill("The unique model answer leaves the input unchanged.");
  await page.getByRole("button", { name: "Save reviewed collection", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit questions and keys" })).toBeVisible();
  console.log("PASS authored all six question variants");

  await page.getByText("Choose a subset (empty = all)", { exact: true }).click();
  for (const prompt of ["Select the center of the synthetic image.", "Enter the identity matrix.", "Plot the point (2, −1).", "Enter x squared minus one.", "Enter a length of 1.5 meters.", "Explain why identity matrices are useful."]) {
    await page.getByRole("checkbox", { name: prompt, exact: true }).check();
  }
  await page.getByLabel("Shuffle questions").uncheck();
  await page.getByRole("button", { name: "Start test (6)", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
  const deviceImage = page.locator(".diagram-frame img");
  await expect(deviceImage).toBeVisible();
  const imageBox = await deviceImage.boundingBox();
  await deviceImage.click({ position: { x: imageBox.width / 2, y: imageBox.height / 2 } });
  await expect(page.getByLabel("% from left")).toHaveValue("50");
  await expect(page.locator(".diagram-region")).toHaveCount(0);
  await next();
  for (const [cell, number] of [["1, column 1", "+1.0"], ["1, column 2", "0"], ["2, column 1", "0"], ["2, column 2", "1"]]) {
    await page.getByLabel("Row " + cell, { exact: true }).fill(number);
  }
  await next();
  const grid = page.locator(".coordinate-grid");
  const gridBox = await grid.boundingBox();
  await grid.click({ position: { x: gridBox.width * 0.7, y: gridBox.height * 0.6 } });
  await expect(page.getByLabel("Point 1 X")).toHaveValue("2");
  await expect(page.getByLabel("Point 1 Y")).toHaveValue("-1");
  await next();
  await page.getByLabel("Your answer", { exact: true }).fill("(x+1)(x-1)");
  await next();
  await page.getByLabel("Your answer", { exact: true }).fill("150 cm");
  await next();
  await page.getByLabel("Your answer", { exact: true }).fill("They leave the input unchanged.");
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show model answer and mark" })).toHaveCount(0);
  await page.getByRole("button", { name: "Review and submit" }).click();
  await expect(page.getByText(/6 answered · 0 unanswered/)).toBeVisible();
  await page.getByRole("button", { name: "Submit exam", exact: true }).click();
  await expect(page.getByRole("heading", { name: "5 of 5 correct" })).toBeVisible();
  await expect(page.getByText("1 awaiting rubric marks")).toBeVisible();
  console.log("PASS phone-width test through submission with correct visual, math and unit answers");
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  await page.reload();
  await page.locator(".hub-tabs").getByRole("button", { name: "Practice quizzes", exact: true }).click();
  await page.getByText("Past quizzes and results", { exact: true }).click();
  await page.getByRole("button", { name: "Review results: Extended format proof", exact: true }).click();
  await expect(page.getByText("1 awaiting rubric marks")).toBeVisible();
  await page.getByRole("button", { name: "Mark written answers (1)" }).click();
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Says they leave the input unchanged." }).check();
  await page.getByRole("button", { name: "Save rubric mark" }).click();
  await expect(page.getByRole("heading", { name: "6 of 6 correct" })).toBeVisible();
  await expect(page.getByText("Central region", { exact: true })).toBeVisible();
  await expect(page.locator(".diagram-region")).toBeVisible();
  await expect(page.getByText("Rubric points met: 1 of 1", { exact: false }).first()).toBeVisible();
  expect(errors).toEqual([]);
  console.log("PASS written rubric updates score and visual results show the correct region");
} finally {
  await browser?.close();
  server.kill();
}
