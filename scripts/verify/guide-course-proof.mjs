// Run after npm run build. GD1a: a study guide's course can be changed from the guide page.
// A guide imported into course A moves to B by keyboard, saves through the workspace path,
// lists under B after a reload with its attempts, Undo last change restores A, and importing the
// same sheet into another course says it is already imported and points to the Course control.
// Synthetic backup restored through the UI. Port 5249 (never 5173, 5192, 5195). Output:
// work/proof-output/guide-course/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_GUIDE_COURSE_PORT || 5249);
assert.ok(![5173, 5192, 5195].includes(port), "Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
const SHEET = "studio/examples/number-theory-review.sheet.json";
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/guide-course");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/guide-course-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "guide-course-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { readFileSync } from 'node:fs';
    import { blank } from './src/model';
    import { importGuide, itemView, policyFor, progressFor, recordAttempt, currentRevision } from './src/guide';
    import { exportBackup } from './src/backup';
    const sheet = JSON.parse(readFileSync('${SHEET}', 'utf8'));
    let w = blank();
    w.courses = [
      { id: 'course-a', title: 'SYN 1000 · Alpha course', subject: 'x', description: '', objectives: [], questionCollectionIds: [] },
      { id: 'course-b', title: 'SYN 2000 · Beta course', subject: 'x', description: '', objectives: [], questionCollectionIds: [] },
    ];
    w = importGuide(w, sheet, { now: 1, courseId: 'course-a' }).workspace;
    const g = w.guides[0];
    const q = currentRevision(g).sheet.questions.find((x) => x.id === 'Q1');
    w = recordAttempt(w, g, g.current, itemView(g, g.current, q, policyFor(w, g), progressFor(w, g)), { part: 'check', response: ['0'], correct: false, mark: 'computed-key', now: 2 });
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false, external: ["node:*"] });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const backup = join(tmp, "synthetic-guide-course.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture()).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const [tag, width, height] of [["desktop", 1280, 900], ["phone", 390, 844]]) {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" })).newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
    const shot = (name) => page.screenshot({ path: join(OUT, `${tag}-${name}.png`) });
    await page.goto(origin); await saved();
    await openSidebarPage(page, "Settings & backup");
    await page.locator("input[type=file]").first().setInputFiles(backup);
    await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();
    await page.goto(origin); await saved();

    const select = page.locator(".guide-course select");
    // Keyboard only: focus the select and type the option's name (type-ahead); if the platform opens the
    // picker instead, Enter confirms the highlighted option.
    const chooseByKeys = async (label, want) => {
      await select.focus();
      await page.keyboard.type(label, { delay: 30 });
      await page.waitForTimeout(200);
      if ((await select.inputValue()) !== want) await page.keyboard.press("Enter");
    };
    const attemptLine = page.locator("#guide-item-Q1").getByText("1 attempt on this revision");
    const openFromList = async () => {
      await openSidebarPage(page, "Study guides");
      await page.getByRole("button", { name: /Unit 4 review, worked and checkable/ }).click();
      await expect(page.getByRole("heading", { name: "Unit 4 review, worked and checkable" }).first()).toBeVisible();
    };

    // 1. The guide opens on course A's Guide tab with the Course control set to A and its attempt.
    await openFromList();
    await expect(select).toHaveValue("course-a");
    await expect(attemptLine).toBeVisible();
    await shot("1-in-course-a");
    pass(`${tag}: the guide opens in course A with its attempt and a Course control`);

    // 2. Move to B by keyboard.
    await chooseByKeys("SYN 2000", "course-b");
    await expect(select).toHaveValue("course-b");
    await saved();
    await expect(page.getByRole("button", { name: "Undo last change" })).toBeVisible();
    await expect(page.locator(".guide-prov")).toContainText("SYN 2000 · Beta course");
    await expect(attemptLine).toBeVisible();
    await shot("2-moved-to-b");
    pass(`${tag}: typing B's name on the Course control moves the guide to B, saved, with Undo and the attempt intact`);

    // 3. Undo restores A (and the page follows the guide back to course A).
    await page.getByRole("button", { name: "Undo last change" }).click();
    await expect(select).toHaveValue("course-a");
    await expect(page.locator(".guide-prov")).toContainText("SYN 1000 · Alpha course");
    await expect(attemptLine).toBeVisible();
    pass(`${tag}: Undo last change puts the guide back in A`);

    // 4. Move again, reload, and the guide lists under B with its attempt.
    await chooseByKeys("SYN 2000", "course-b");
    await expect(select).toHaveValue("course-b");
    await saved();
    await page.goto(origin); await saved();
    await openSidebarPage(page, "Study guides");
    const inCourses = page.getByRole("list", { name: "Study guides in courses" });
    await expect(inCourses.getByRole("button", { name: /Unit 4 review/ })).toContainText("SYN 2000 · Beta course");
    await expect(page.getByRole("list", { name: "Your study guides" })).toHaveCount(0);
    await shot("3-list-under-b");
    await inCourses.getByRole("button", { name: /Unit 4 review/ }).click();
    await expect(select).toHaveValue("course-b");
    await expect(attemptLine).toBeVisible();
    pass(`${tag}: after a reload the guide lists under B and keeps its attempt`);

    // 5. Re-importing the same sheet into course A says where it is and points to the control.
    await openSidebarPage(page, "Study guides");
    if (await page.getByRole("button", { name: "← All study guides" }).count()) await page.getByRole("button", { name: "← All study guides" }).click();
    await page.getByLabel("Guide file").setInputFiles(SHEET);
    await page.locator(".guide-import select").last().selectOption("course-a");
    await page.getByRole("button", { name: "Import study guide" }).click();
    const note = page.locator("section.study-guides p[role=status]").first();
    await expect(note).toContainText("already imported");
    await expect(note).toContainText("SYN 2000 · Beta course");
    await expect(note).toContainText("Course control");
    await expect(note).not.toContainText("Nothing was added");
    await shot("4-reimport-message");
    pass(`${tag}: re-importing into another course says so and points to the Course control`);

    // 6. A move to no course lists it under no course.
    await chooseByKeys("No course", "");
    await expect(select).toHaveValue("");
    await saved();
    await page.getByRole("button", { name: "← All study guides" }).click();
    await expect(page.getByRole("list", { name: "Your study guides" }).getByRole("button", { name: /Unit 4 review/ })).toBeVisible();
    pass(`${tag}: "No course" moves it to the loose list`);
  }
  assert.deepEqual(errors, [], "page errors: " + errors.join("; "));
  console.log(`\n${checks.length} checks passed`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
}
