import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
await rm("work/ai-real-model-profile", { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(
  resolve("work/ai-real-model-profile"),
  {
    headless: true,
    executablePath:
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    viewport: { width: 1440, height: 1000 },
  },
);
const page = await ctx.newPage();
page.setDefaultTimeout(200000);
const result = {
  date: new Date().toISOString(),
  provider: "Existing local Ollama",
  model: "qwen3.5:4b",
  material: "Original synthetic Lumen demo only",
  status: "pending",
};
try {
  await page.goto(`${LUMEN_ORIGIN}/`);
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await page.getByLabel("Enable AI assistance").check();
  await page
    .getByRole("button", { name: "Configure Local model", exact: true })
    .click();
  await page.getByLabel("Model identifier").fill("qwen3.5:4b");
  await page.getByLabel("Reasoning", { exact: true }).selectOption("false");
  await page
    .getByLabel("Request timeout (seconds)", { exact: true })
    .fill("180");
  await page
    .getByLabel("Endpoint", { exact: true })
    .fill("http://127.0.0.1:11434/api/chat");
  await page.getByRole("button", { name: "Save model configuration" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Learning studio", exact: true })
    .click();
  await page.getByLabel("Search your saved material").fill("derivative");
  await page
    .getByRole("button", { name: "Include this passage", exact: true })
    .nth(1)
    .click();
  await page
    .getByLabel("Your request", { exact: true })
    .fill(
      "Explain this passage in two short sentences for a beginner. No long derivation.",
    );
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  const payload = JSON.parse(
    await page.getByRole("dialog").locator("pre").innerText(),
  );
  result.payload = payload;
  const start = Date.now();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send this request", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByText("Model claims and citations are unverified.", {
        exact: false,
      }),
  ).toBeVisible({ timeout: 185000 });
  const body = await page.getByLabel("Editable draft").inputValue();
  expect(body.trim().length).toBeGreaterThan(10);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Accept into workspace", exact: true })
    .click();
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await page.waitForTimeout(500);
  await page.reload();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Learning studio", exact: true })
    .click();
  await expect(page.locator(".note-card").first()).toContainText("accepted");
  result.status = "passed";
  result.elapsedMs = Date.now() - start;
  result.payload = payload;
  result.output = body;
  result.scope =
    "Real local explanation generated through browser, reviewed, accepted and reopened. Output is not a grading or learning-efficacy assessment.";
  console.log(
    "PASS real local model browser generation, acceptance and reload",
  );
} catch (e) {
  result.status = "blocked";
  result.error =
    (await page
      .getByRole("dialog")
      .getByRole("alert")
      .first()
      .textContent()
      .catch(() => null)) || String(e.message).slice(0, 1000);
  console.log("LOCAL MODEL BLOCKED", result.error);
} finally {
  await writeFile(
    "outputs/ai-local-model-verification.json",
    JSON.stringify(result, null, 2),
  );
  await ctx.close();
}
