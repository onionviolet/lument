// U4: behavior owned by useWorkspace/useCountdown on the isolated server (demo data).
// Timed set test auto-submits at its deadline; edits are undoable; evidence clears undo.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";
const base = process.env.LUMEN_URL || "http://127.0.0.1:5181/";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const p = await (await browser.newContext()).newPage();
p.on("dialog", (d) => d.accept());
const passed = [];
const note = (s) => {
  passed.push(s);
  console.log("✓", s);
};
const saved = async () => {
  await p.waitForTimeout(350);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
};
const nav = (name) => openSidebarPage(p, name);
const undo = () =>
  p.getByRole("button", { name: "Undo last change", exact: true });
const openSet = async (title) => {
  await nav("Study sets");
  await p
    .locator(".set-title-button")
    .filter({ has: p.getByRole("heading", { name: title, exact: true }) })
    .click();
};
try {
  await p.clock.install();
  await p.goto(base);
  await saved();
  await nav("Study sets");
  const title = await p.locator(".set-title-button h3").first().textContent();
  // Undoable edit: change a card term, then undo it.
  await openSet(title);
  await p.getByRole("button", { name: "Edit set" }).click();
  const term = p.getByLabel("term 1", { exact: true });
  const original = await term.inputValue();
  await term.fill(original + " edited");
  await saved();
  await expect(undo()).toBeVisible();
  await undo().click();
  await saved();
  await expect(term).toHaveValue(original);
  note("card edit is undoable and Undo restores the term");
  // Evidence clears undo: edit, then record a Write answer.
  await term.fill(original + " again");
  await saved();
  await expect(undo()).toBeVisible();
  await openSet(title);
  await p.locator(".mode-grid").getByRole("button", { name: "Write" }).click();
  await p.getByRole("button", { name: "Start write", exact: true }).click();
  await p.getByLabel("Your answer", { exact: true }).fill("not it");
  await p.getByRole("button", { name: "Check answer", exact: true }).click();
  await saved();
  await expect(undo()).toHaveCount(0);
  note("recording an answer clears the undo snapshot");
  // Timed set test: no answers, fast-forward past the 1-minute deadline.
  await openSet(title);
  await p.locator(".mode-grid").getByRole("button", { name: "Test" }).click();
  await p.getByLabel("Timer in minutes (0 = no timer)").fill("1");
  await p.getByRole("button", { name: /^Start test/ }).click();
  await expect(p.getByRole("timer")).toContainText("s remaining");
  const first = Number(
    (await p.getByRole("timer").textContent()).match(/\d+/)[0],
  );
  await p.clock.runFor(5000);
  const later = Number(
    (await p.getByRole("timer").textContent()).match(/\d+/)[0],
  );
  expect(first - later).toBeGreaterThanOrEqual(4);
  note(`countdown ticks while timed (${first}s → ${later}s)`);
  await p.clock.runFor(60000);
  await expect(p.locator(".result-hero")).toBeVisible();
  await expect(p.getByText("SESSION SAVED")).toBeVisible();
  await expect(p.getByRole("timer")).toHaveCount(0);
  await saved();
  note("timed set test auto-submits at its deadline and the timer disappears");
  await writeFile(
    "outputs/workspace-hook-verification.json",
    JSON.stringify({ date: new Date().toISOString(), base, passed }, null, 2) +
      "\n",
  );
} catch (e) {
  await p.screenshot({ path: "work/workspace-hook-failure.png" });
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
