// Run after npm run build. Isolated Chrome context, dedicated port 5271, synthetic sample deck only.
// Imports the sample recognition drill as a study file, answers by keyboard, checks that a missed
// type returns after two other stems, that fresh numbers show worked steps, and that answers persist.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { snapshotScript } from "./workspace-snapshot.mjs";

const port = 5271;
const origin = `http://127.0.0.1:${port}`;
const samplePath = "studio/examples/recognition-sample.drill.json";
const deck = JSON.parse(await readFile(samplePath, "utf8"));
const typeOfStem = (stem) => deck.units.flatMap((u) => u.types).find((t) => t.examples.some((e) => stem.includes(e.stem)));
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/recognition-drill-proof-"));
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
let browser;
const checks = [];
const pass = (value) => { checks.push(value); console.log("PASS", value); };

async function snapshot(page, attempts) {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  const read = async () => (await page.evaluate("(async()=>{" + snapshotScript + "})()")).workspace;
  // Saves are debounced: wait until the expected number of drill answers reached IndexedDB.
  if (attempts !== undefined) await expect.poll(async () => (await read()).drillAttempts?.length ?? 0, { timeout: 5000 }).toBe(attempts);
  return read();
}

try {
  for (let i = 0; i < 60; i++) {
    assert.equal(server.exitCode, null);
    if (await fetch(origin).then((r) => r.ok).catch(() => false)) break;
    if (i === 59) assert.fail("Preview server unavailable");
    await delay(100);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(origin + "/#page=sources");
  await page.getByLabel("Open a study file").setInputFiles(samplePath);
  const preview = page.getByRole("region", { name: "Study file preview" });
  await expect(preview).toContainText("Recognition drill · 3 units · 8 question types · 5 with fresh numbers");
  pass("the file picker reads the deck as a recognition drill and previews its units");
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  const drill = page.getByRole("region", { name: "Recognition drill" });
  await expect(drill.getByRole("button", { name: "Start recognition drill" })).toBeVisible();
  pass("the saved study file opens on the drill");

  // An undoable edit first: filing the deck into a course offers Undo.
  await page.getByLabel("File in course").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Attach study file", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo last change" })).toHaveCount(1);
  await drill.getByLabel("Unit").selectOption("counting");
  await drill.getByRole("button", { name: "Start recognition drill" }).click();
  const stem = drill.locator(".recognition-item > .panel");
  const options = drill.getByRole("group", { name: "Methods in Counting" }).getByRole("button");
  await expect(options).toHaveCount(3);
  const names = await options.allTextContents();
  const indexOf = (type) => names.findIndex((n) => n.endsWith(type.name));
  const answerByKey = async (index) => {
    await page.keyboard.press(String(index + 1));
    await expect(drill.getByRole("status")).toBeVisible();
  };

  const missed = typeOfStem(await stem.innerText());
  assert.ok(missed, "first stem comes from an authored example");
  const wrong = indexOf(missed) === 0 ? 1 : 0;
  await answerByKey(wrong);
  const feedback = drill.getByRole("status");
  await expect(feedback).toHaveClass(/wrong/);
  await expect(feedback).toContainText(`This is ${missed.name}. You chose`);
  await expect(feedback).toContainText(missed.cues[0]);
  await expect(feedback).toContainText(missed.method);
  pass("a wrong keyboard choice shows the cue, the chosen method's cue, the method and the worked answer");
  let w = await snapshot(page, 1);
  // An answer is learning history: filing left Undo available, the answer clears it.
  await expect(page.getByRole("button", { name: "Undo last change" })).toHaveCount(0);
  pass("an answer clears Undo, so the generic Undo cannot remove a recorded answer");
  assert.equal(w.drillAttempts[0].correct, false);
  assert.equal(w.drillAttempts[0].typeId, missed.id);

  // Enter on a disclosure row toggles it and does not advance the drill.
  const standing = drill.locator("summary", { hasText: "Standing by question type" });
  await standing.focus();
  await page.keyboard.press("Enter");
  await expect(drill.getByRole("status")).toHaveClass(/wrong/);
  await expect(drill.getByRole("columnheader", { name: "Often mistaken for" })).toBeVisible();
  pass("Enter on the standing row opens it without skipping the feedback");
  await drill.getByRole("status").focus();
  const seen = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Enter");
    await expect(drill.getByRole("status")).toHaveCount(0);
    const type = typeOfStem(await stem.innerText());
    assert.notEqual(type.id, missed.id, "the missed type waits out its gap");
    seen.push(type.id);
    await answerByKey(indexOf(type));
    await expect(drill.getByRole("status")).toHaveClass(/good/);
  }
  await page.keyboard.press("Enter");
  assert.equal(typeOfStem(await stem.innerText()).id, missed.id);
  pass(`the missed type returns after two other stems (${seen.join(", ")})`);
  await answerByKey(indexOf(missed));
  await expect(drill.getByRole("status")).toHaveClass(/good/);
  await page.screenshot({ path: join(output, "drill-feedback.png"), fullPage: true });

  await drill.getByLabel("Unit").selectOption("number-theory");
  await drill.getByLabel("Fresh numbers where available").check();
  await drill.getByRole("button", { name: "Start recognition drill" }).click();
  const freshStem = await stem.innerText();
  assert.equal(typeOfStem(freshStem), undefined, "fresh stems are generated, not authored");
  const ntNames = await drill.getByRole("group", { name: "Methods in Number theory" }).getByRole("button").allTextContents();
  await answerByKey(0);
  w = await snapshot(page, 5);
  const last = w.drillAttempts.at(-1);
  assert.ok("generator" in last.item && Number.isInteger(last.item.seed));
  await expect(drill.getByRole("status").locator("ol")).toHaveCount(2);
  pass(`a fresh stem records its generator and seed (${last.item.generator}) and shows worked steps; options were ${ntNames.length}`);
  await page.screenshot({ path: join(output, "drill-fresh.png"), fullPage: true });

  const fileId = w.studyFiles.find((f) => f.revisions[0].kind === "drill").id;
  await page.reload();
  await page.goto(origin + "/#page=sources&file=" + fileId);
  const reopened = page.getByRole("region", { name: "Recognition drill" });
  await expect(reopened).toContainText(`Most missed: ${missed.name} (1)`);
  w = await snapshot(page, 5);
  pass("answers survive a reload and the standing names the most missed type");
  await writeFile(join(output, "report.json"), JSON.stringify({ result: "passed", checks }, null, 2));
} catch (error) {
  await writeFile(join(output, "report.json"), JSON.stringify({ result: "failed", checks, error: String(error) }, null, 2));
  throw error;
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  console.log("Evidence retained in " + output);
}
