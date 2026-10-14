import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile, readFile } from "node:fs/promises";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 900 },
  acceptDownloads: true,
});
const p = await ctx.newPage();
p.on("dialog", (d) => (d.type() === "prompt" ? d.accept("CLEAR") : d.accept()));
const results = [];
async function saved() {
  await p.waitForTimeout(350);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function data() {
  await saved();
  return p.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("lumen-learning", 1);
        req.onsuccess = () => {
          const db = req.result;
          const r = db
            .transaction("workspace")
            .objectStore("workspace")
            .get("data");
          r.onsuccess = () => {
            resolve(r.result);
            db.close();
          };
        };
      }),
  );
}
async function nav(label) {
  await p
    .locator(".sidebar")
    .getByRole("button", { name: label, exact: true })
    .click();
}
try {
  await p.goto(`${LUMEN_ORIGIN}/`);
  await saved();
  await nav("Settings & backup");
  await p
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await saved();
  await nav("Settings & backup");
  await p
    .locator("input[type=file]")
    .setInputFiles("work/assessment-proof-backup.json");
  await p.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await p
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  await nav("Question collections");
  await p
    .getByRole("button")
    .filter({
      has: p.getByRole("heading", { name: "Authored signals", exact: true }),
    })
    .click();
  await p.getByLabel("Timer minutes (0 = none)", { exact: true }).fill("1");
  await p.getByRole("button", { name: "Start test (2)", exact: true }).click();
  await saved();
  await expect(
    p.getByRole("button", { name: "Undo last change", exact: true }),
  ).toHaveCount(0);
  const run = (await data()).assessmentRuns.at(-1);
  await p
    .locator(".assessment-question")
    .nth(0)
    .getByRole("radio", { name: "Blue", exact: true })
    .check();
  await saved();
  await p.reload();
  await saved();
  await expect(
    p
      .locator(".assessment-question")
      .nth(0)
      .getByRole("radio", { name: "Blue", exact: true }),
  ).toBeChecked();
  expect((await data()).assessmentRuns.at(-1).deadline).toBe(run.deadline);
  await expect(
    p.getByRole("heading", { name: "Correct key", exact: true }),
  ).toHaveCount(0);
  await p.clock.install({ time: run.deadline + 1000 });
  await p.reload();
  await saved();
  await expect(
    p.getByRole("heading", { name: "Raw score: 1 / 2", exact: true }),
  ).toBeVisible();
  const final = await data();
  expect(final.assessmentRuns.at(-1).submitted).toBeGreaterThanOrEqual(
    run.deadline,
  );
  expect(
    final.questionAttempts.slice(-2).map((a) => a.response.length),
  ).toEqual([1, 0]);
  await expect(
    p.getByRole("button", { name: "Undo last change", exact: true }),
  ).toHaveCount(0);
  results.push({
    name: "Timed test retained deadline/selections on reload, submitted saved/unanswered responses at expiration, and no history rollback Undo",
    status: "passed",
    runId: run.id,
  });
  await ctx.setOffline(true);
  await p.reload();
  await saved();
  expect(await data()).toEqual(final);
  results.push({
    name: "Final packaged candidate retains immutable timed result on offline reload",
    status: "passed",
  });
  await ctx.setOffline(false);
  await nav("Question collections");
  await p
    .getByRole("button", {
      name: /Authored signals · test · 1\/2/,
      exact: true,
    })
    .last()
    .click();
  await p
    .getByRole("button", { name: "Back to collections", exact: true })
    .click();
  await p
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  await p
    .getByLabel("Collection title", { exact: true })
    .fill("Resumable authoring draft");
  await saved();
  await p.reload();
  await nav("Question collections");
  await p
    .getByRole("button", {
      name: "Resume authoring draft · Resumable authoring draft",
      exact: true,
    })
    .click();
  await expect(p.getByLabel("Collection title", { exact: true })).toHaveValue(
    "Resumable authoring draft",
  );
  results.push({
    name: "Unfinished authoring draft resumes after reload without altering accepted collection",
    status: "passed",
  });
  // Capture a concise visible result, not a settings page.
  await p.getByRole("button", { name: "Leave draft", exact: true }).click();
  const resultButton = p.getByRole("button", {
    name: /Authored signals · test · 1\/2/,
    exact: true,
  });
  await resultButton.last().click();
  await p.screenshot({
    path: "outputs/lumen-assessment-desktop.png",
    fullPage: true,
  });
  // Fill the recovery evidence gap with a populated old v1 card session, not just demo content.
  await nav("Settings & backup");
  await p
    .locator("input[type=file]")
    .setInputFiles("work/assessment-baseline-backup.json");
  await p
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  const combined = await data();
  const old = JSON.parse(
    await readFile("work/assessment-baseline-backup.json", "utf8"),
  ).workspace;
  expect(
    combined.sessions.filter((s) => old.sessions.some((o) => o.id === s.id)),
  ).toEqual(old.sessions);
  expect(
    combined.reviews.filter((r) =>
      old.reviews.some((o) => o.cardId === r.cardId),
    ),
  ).toEqual(old.reviews);
  expect(
    old.sessions
      .flatMap((s) => s.attempts)
      .every((a) => a.assistance === undefined),
  ).toBe(true);
  const dl = p.waitForEvent("download");
  await p
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  await (await dl).saveAs("work/assessment-combined-backup.json");
  const fresh = await browser.newContext({ acceptDownloads: true });
  const restored = await fresh.newPage();
  restored.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await restored.goto(`${LUMEN_ORIGIN}/`);
  await restored
    .locator(".sidebar")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await restored
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await restored.waitForTimeout(400);
  await restored
    .locator(".sidebar")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await restored
    .locator("input[type=file]")
    .setInputFiles("work/assessment-combined-backup.json");
  await restored
    .getByRole("checkbox", { name: /Also use this backup/ })
    .check();
  await restored
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await restored.waitForTimeout(400);
  const restoredWorkspace = await restored.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("lumen-learning", 1);
        req.onsuccess = () => {
          const db = req.result;
          const r = db
            .transaction("workspace")
            .objectStore("workspace")
            .get("data");
          r.onsuccess = () => {
            resolve(r.result);
            db.close();
          };
        };
      }),
  );
  expect(restoredWorkspace).toEqual(combined);
  await fresh.close();
  results.push({
    name: "Populated old v1 card session/raw attempts/reviews merge with new assessment histories and authoring draft; actual combined backup restores exactly in fresh store",
    status: "passed",
    oldAttempts: old.sessions.flatMap((s) => s.attempts).length,
    legacyAssistance: "absent and unknown, not synthesized unaided",
  });
  console.log(results);
} catch (e) {
  results.push({ name: "failure", status: "failed", detail: e.stack });
  console.error(e);
  process.exitCode = 1;
} finally {
  await writeFile(
    "outputs/assessment-final-verification.json",
    JSON.stringify({ date: new Date().toISOString(), results }, null, 2),
  );
  await browser.close();
}
