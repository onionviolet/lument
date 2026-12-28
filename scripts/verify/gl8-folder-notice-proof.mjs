// GL8 proof: a detection-only notice for new files in a folder linked to a course.
// Run `npm run build` first. Serves dist/ on port 5246 (never 5173) in isolated in-memory
// Chrome contexts. The desktop reader bridge is a stub that returns synthetic names and times
// and counts every call. Not the native check: the real folder dialog and macOS Documents
// access still need the owner's machine.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = 5246;
const origin = `http://127.0.0.1:${port}`;
const out = "work/proof-output/gl8";
const FOLDER = "/synthetic/Class notes";
const COURSE = "Derivatives, from first principles";
await mkdir(out, { recursive: true });

let passed = 0;
const step = async (label, fn) => { await fn(); passed++; console.log("PASS", label); };

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
let code = 1;

async function openCourse(page) {
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await page.getByRole("region", { name: "Your courses" }).getByRole("button", { name: COURSE, exact: true }).click();
  await page.locator(".course-home h1").waitFor();
}
const openToday = async (page) => {
  await openSidebarPage(page, "Study");
  await page.locator(".today h1").waitFor();
};

async function scenario(tag, viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await page.locator(".save-bar").waitFor({ state: "attached" });

  await step(`${tag}: no linked folder and no bridge shows no notice`, async () => {
    await openCourse(page);
    assert.equal(await page.locator(".folder-notice").count(), 0);
    await openToday(page);
    assert.equal(await page.locator(".today-folder").count(), 0);
  });

  // Already imported: save a real study file named like a file in the folder.
  await openSidebarPage(page, "Sources & notes");
  await page.locator("input[type=file][accept*='.md']").first().setInputFiles({
    name: "imported-lesson.md", mimeType: "text/markdown",
    buffer: Buffer.from("# Imported lesson\n\nSYNTHETIC text already saved."),
  });
  await page.getByRole("button", { name: "Save study file" }).click();
  await page.getByRole("button", { name: "Back to saved study files" }).waitFor();

  await openCourse(page);
  const courseId = await page.evaluate(() => decodeURIComponent((location.hash.match(/course=([^&]+)/) || [])[1] || ""));
  assert.ok(courseId, "course id in the hash: " + (await page.evaluate(() => location.hash)));

  // Bridge stub. Calls go to Node so the counts survive reloads.
  const since = Date.now() - 60_000;
  const entries = [
    { name: "before-link.md", modified: since - 5000 },
    { name: "imported-lesson.md", modified: since + 1500 },
    { name: "week2-notes.md", modified: since + 2000 },
    { name: "quiz-bank.sheet.json", modified: since + 3000 },
  ];
  const calls = [];
  await ctx.exposeFunction("__bridge", (name, args) => {
    calls.push({ name, args });
    if (name === "scan") return entries;
    if (name === "readStudyFile") return "# Week 2 notes\n\nSYNTHETIC lesson text read after Import.";
    if (name === "state") return { folder: null, last: null, recent: [] };
    return null;
  });
  await ctx.addInitScript(() => {
    const call = (name) => (...args) => window.__bridge(name, args);
    const off = () => () => {};
    window.lumenDesktop = {
      ready: call("ready"), info: call("info"), setGlobalCapture: call("setGlobalCapture"), revealData: call("revealData"),
      onCapture: off, onFile: off,
      reader: {
        state: call("state"), choose: call("choose"), list: call("list"), open: call("open"), read: call("read"),
        scan: call("scan"), readStudyFile: call("readStudyFile"), onOpen: off, onError: off,
      },
    };
  });
  await page.evaluate(({ courseId, since, folder }) => {
    localStorage.setItem("lumen.navigation.v1", JSON.stringify({
      pins: [], tabs: {}, positions: {}, lessonFolders: { [courseId]: folder },
      folderNotice: { [courseId]: { since, dismissed: [] } },
    }));
  }, { courseId, since, folder: FOLDER });
  await page.goto(origin + "/#course=" + encodeURIComponent(courseId));
  await page.reload();
  await page.locator(".course-home h1").waitFor();
  const notice = page.locator(".folder-notice");
  const names = async () => (await notice.locator(".folder-notice-name").allTextContents()).sort();
  const count = (name) => calls.filter((c) => c.name === name).length;

  await step(`${tag}: notice lists only new, unknown files`, async () => {
    await notice.waitFor();
    assert.deepEqual(await names(), ["quiz-bank.sheet.json", "week2-notes.md"]);
    assert.match(await notice.locator("h2").innerText(), /^2 new files in Class notes$/);
    assert.ok(count("scan") >= 1);
    await page.screenshot({ path: `${out}/${tag}-course-notice.png` });
  });

  await step(`${tag}: nothing is read before Import`, async () => {
    for (const name of ["read", "readStudyFile", "list", "open", "choose"]) assert.equal(count(name), 0, name);
  });

  await step(`${tag}: Today shows one count line linking to the course`, async () => {
    await openToday(page);
    const line = page.locator(".today-folder");
    await line.waitFor();
    assert.match(await line.innerText(), /^2 new files in linked folders\./);
    await page.screenshot({ path: `${out}/${tag}-today-count.png` });
    await line.getByRole("button", { name: /Review 2 in/ }).click();
    await notice.waitFor();
  });

  await step(`${tag}: Dismiss hides one file and persists across reload`, async () => {
    await notice.getByRole("button", { name: "Dismiss quiz-bank.sheet.json" }).click();
    assert.deepEqual(await names(), ["week2-notes.md"]);
    await page.reload();
    await page.locator(".course-home h1").waitFor();
    await notice.waitFor();
    assert.deepEqual(await names(), ["week2-notes.md"]);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("lumen.navigation.v1")).folderNotice);
    assert.deepEqual(saved[courseId].dismissed, ["quiz-bank.sheet.json"]);
    assert.equal(saved[courseId].since, since);
    assert.equal(count("readStudyFile"), 0);
  });

  await step(`${tag}: Import opens the intake preview and only then reads the file`, async () => {
    await notice.getByRole("button", { name: "Import week2-notes.md" }).click();
    const preview = page.getByRole("region", { name: "Study file preview" });
    await preview.waitFor();
    assert.match(await preview.innerText(), /week2-notes\.md/);
    assert.match(await preview.innerText(), /SYNTHETIC lesson text read after Import/);
    assert.equal(count("readStudyFile"), 1);
    assert.deepEqual(calls.find((c) => c.name === "readStudyFile").args, [FOLDER, "week2-notes.md"]);
    for (const name of ["read", "list", "open"]) assert.equal(count(name), 0, name);
    await page.screenshot({ path: `${out}/${tag}-import-preview.png` });
  });

  assert.deepEqual(errors, []);
  await ctx.close();
}

try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(origin)).ok) break; } catch {}
    if (server.exitCode !== null) throw new Error(`Preview exited early; is port ${port} in use?`);
    await sleep(200);
  }
  await scenario("desktop-1280x900", { width: 1280, height: 900 });
  await scenario("phone-390x844", { width: 390, height: 844 });
  console.log(`GL8 folder notice proof: ${passed} checks passed.`);
  code = 0;
} catch (error) {
  console.error(error);
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
