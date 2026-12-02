// Run after npm run build. Uses an isolated Chrome context and a dedicated port.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const origin = "http://127.0.0.1:5269";
await mkdir("work", { recursive: true });
const output = await mkdtemp(resolve("work/file-first-browser-"));
const folder = join(output, "materials");
await mkdir(folder);
const sheet = JSON.parse(await readFile("studio/examples/counting-demo.sheet.json", "utf8"));
const original = join(folder, "count.sheet.json");
const moved = join(folder, "renamed.sheet.json");
await writeFile(original, JSON.stringify(sheet));
const markdown = join(folder, "symbols.md");
await writeFile(markdown, "<!-- lumen-id: symbols-proof -->\n# Symbol retrieval\n\n## Terms\n- α | alpha | first letter\n- β | beta | second letter\n");
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "5269", "--strictPort"], { stdio: "ignore" });
let browser;
const checks = [];
const pass = (value) => { checks.push(value); console.log("PASS", value); };

async function snapshot(page) {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  return (await page.evaluate("(async()=>{" + snapshotScript + "})()")).workspace;
}

try {
  for (let i = 0; i < 60; i++) {
    assert.equal(server.exitCode, null);
    if (await fetch(origin).then((r) => r.ok).catch(() => false)) break;
    if (i === 59) assert.fail("Preview server unavailable");
    await delay(100);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto(origin + "/#page=sources");
  const input = page.getByLabel("Open a study file");
  await expect(input).toBeVisible();
  const baseline = await snapshot(page);
  const [course] = baseline.courses;
  const [source] = baseline.sources;
  const revision = source.revisions.find((item) => item.id === source.current);
  const passage = revision.text.trim().split("\n").find((line) => line.trim()).trim();
  await input.setInputFiles(original);
  await page.getByLabel("Cited source").selectOption(source.id);
  await page.getByLabel("Exact passage").fill(passage);
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved citation" })).toContainText(passage);
  const film = (await snapshot(page)).studyFiles[0];
  assert.equal(film.courseId, undefined);

  await page.getByLabel("File in course").selectOption(course.id);
  await page.getByRole("button", { name: "Attach study file", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).studyFiles[0].courseId).toBe(course.id);
  const filed = (await snapshot(page)).studyFiles[0];
  assert.equal(filed.id, film.id);
  assert.equal(filed.courseId, course.id);
  assert.equal(filed.revisions.length, 1);
  await page.goto(origin + "/#page=courses&course=" + course.id);
  await page.getByRole("button", { name: "Lessons & artifacts", exact: true }).click();
  await page.getByRole("button", { name: "Open " + sheet.title, exact: true }).click();
  await expect(page.getByRole("region", { name: "Study sheet" })).toBeVisible();
  pass("manual sheet intake preserves citation and standalone identity when filed into the real course route");

  await page.getByRole("button", { name: "Back to saved study files" }).click();
  await rename(original, moved);
  await input.setInputFiles(moved);
  await expect(page.getByText("The content matches a saved file at a different name.")).toBeVisible();
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  assert.equal((await snapshot(page)).studyFiles[0].revisions.length, 1);
  await page.getByRole("button", { name: "Back to saved study files" }).click();
  await writeFile(moved, JSON.stringify({ ...sheet, title: sheet.title + " revised" }));
  await input.setInputFiles(moved);
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  await expect(page.getByLabel("Saved revision")).toBeVisible();
  const updated = (await snapshot(page)).studyFiles[0];
  assert.equal(updated.id, film.id);
  assert.equal(updated.revisions.length, 2);
  const oldHash = "/#page=sources&file=" + film.id + "&fileRevision=" + film.revisions[0].id;
  await page.goto(origin + oldHash);
  await expect(page.getByLabel("Saved revision")).toHaveValue(film.revisions[0].id);
  await expect(page.getByRole("region", { name: "Saved citation" })).toContainText(passage);
  pass("relocating and revising one study file keeps the old accepted revision addressable");

  await page.getByRole("button", { name: "Back to saved study files" }).click();
  await page.getByText("Browse a study folder", { exact: true }).click();
  await page.getByLabel("Choose a study folder").setInputFiles(folder);
  await page.getByLabel("File to preview").selectOption("materials/symbols.md");
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  await page.getByRole("button", { name: "Create retrieval set", exact: true }).click();
  const lesson = (await snapshot(page)).studyFiles.find((file) => file.name === "symbols.md");
  const set = (await snapshot(page)).sets.find((item) => item.id === "lesson-retrieval:" + lesson.revisions[0].id);
  assert.equal(set.cards[0].sourceRevision, lesson.revisions[0].id);
  assert.equal(set.cards[0].term, "α");
  pass("folder selection routes a Markdown lesson through the same preview and into a revision-linked retrieval set");

  await page.getByRole("button", { name: /^Write/ }).click();
  await page.getByRole("button", { name: "Start write" }).click();
  await page.getByLabel("Your answer").fill("alpha");
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Your answer")).toBeEnabled();
  await expect.poll(async () => (await snapshot(page)).sessions.find((item) => item.setIds.includes(set.id))?.index).toBe(1);
  const session = (await snapshot(page)).sessions.find((item) => item.setIds.includes(set.id));
  assert.equal(session.attempts[0].cardId, set.cards[0].id);
  assert.equal(session.attempts[0].correct, true);
  const lessonUrl = origin + "/#page=sources&file=" + lesson.id;
  const courseUrl = origin + "/#page=courses&course=" + course.id;

  await page.goto(lessonUrl);
  await page.getByLabel("File in course").selectOption(course.id);
  await page.getByRole("button", { name: "Attach study file", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).studyFiles.find((file) => file.id === lesson.id).courseId).toBe(course.id);
  await page.goto(courseUrl);
  await page.getByRole("button", { name: "Practice & questions", exact: true }).click();
  await expect(page.getByRole("button", { name: /Symbol retrieval/ })).toBeVisible({ timeout: 3000 });
  await page.reload();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Resume Write", exact: true }).click();
  await expect(page.getByLabel("Your answer")).toBeEnabled();
  assert.match(page.url(), new RegExp("session=" + session.id));
  assert.deepEqual((await snapshot(page)).sessions.find((item) => item.id === session.id), session);
  pass("filing after an answer exposes the original set in Course Practice and preserves the attempt and position after restart");

  await page.goto(courseUrl);
  await page.getByRole("button", { name: "Practice & questions", exact: true }).click();
  await page.getByText("Link existing study sets", { exact: true }).click();
  await page.getByRole("button", { name: "Unlink Symbol retrieval" }).click();
  await expect.poll(async () => (await snapshot(page)).courses.find((item) => item.id === course.id).studySetIds.includes(set.id)).toBe(false);
  await page.goto(lessonUrl);
  await page.getByRole("button", { name: "Open retrieval set" }).click();
  await expect(page.getByRole("heading", { name: "Symbol retrieval", exact: true })).toBeVisible();
  assert.ok(!(await snapshot(page)).courses.find((item) => item.id === course.id).studySetIds.includes(set.id));
  pass("reopening the lesson uses the original set without undoing a deliberate course unlink");

  await page.goto(origin + "/#page=sources");
  await input.setInputFiles(markdown);
  await expect(page.getByLabel("Save to")).toHaveValue(course.id);
  await page.getByRole("button", { name: "Save study file", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open retrieval set" })).toBeVisible();
  assert.ok(!(await snapshot(page)).courses.find((item) => item.id === course.id).studySetIds.includes(set.id));
  pass("reimport of an already filed lesson also respects the deliberate unlink");

  await openSidebarPage(page, "Settings & backup");
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download complete backup" }).click();
  const archive = join(output, "offline.lumen.zip");
  await (await downloaded).saveAs(archive);
  await rename(folder, join(output, "disconnected-materials"));

  const clean = await browser.newContext({ serviceWorkers: "block" });
  const reopened = await clean.newPage();
  await reopened.goto(origin + "/#page=settings");
  await reopened.getByRole("button", { name: "Clear local data" }).click();
  await reopened.getByLabel("Type CLEAR").fill("CLEAR");
  await reopened.getByRole("button", { name: "Delete workspace" }).click();
  await openSidebarPage(reopened, "Settings & backup");
  await reopened.getByLabel("Open backup for validation").setInputFiles(archive);
  await reopened.getByRole("button", { name: "Restore validated backup" }).click();
  await snapshot(reopened);
  await reopened.goto(origin + oldHash);
  await expect(reopened.getByLabel("Saved revision")).toHaveValue(film.revisions[0].id);
  await expect(reopened.getByRole("region", { name: "Saved citation" })).toContainText(passage);
  assert.deepEqual((await snapshot(reopened)).sessions.find((item) => item.id === session.id), JSON.parse(JSON.stringify(session)));
  pass("real version 9 backup restores the old sheet and citation in another profile with no authoring folder");
  await writeFile(join(output, "report.json"), JSON.stringify({
    result: "passed", checks, lessonId: lesson.id, lessonRevisionId: lesson.revisions[0].id,
    setId: set.id, cardId: set.cards[0].id, attemptId: session.attempts[0].id, sessionId: session.id,
  }, null, 2));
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
