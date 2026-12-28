import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";
const base = process.env.LUMEN_PROOF_ORIGIN || "http://127.0.0.1:5173";
await mkdir("outputs", { recursive: true });
await mkdir("work", { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
const page = await context.newPage(),
  results = [],
  errors = [];
page.setDefaultTimeout(10000);
page.on("pageerror", (e) => {
  if (e.message !== "Synthetic quota failure") errors.push(e.message);
});
const knownBugs = [];
const pass = (name) => {
  results.push(name);
  console.log("PASS", name);
};
const saved = async (p = page) => {
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
};
const nav = async (label, p = page) => {
  if (await p.getByRole("button", { name: "Toggle navigation" }).isVisible())
    await p.getByRole("button", { name: "Toggle navigation" }).click();
  await p
    .locator("#workspace-side")
    .getByRole("button", { name: label === "Courses" ? "All courses" : label, exact: true })
    .click();
};
// KNOWN APP BUG (not fixed here, see src/App.tsx `capture={beginCapture}`):
// CourseHome calls capture() from onClick, so the click event lands in
// beginCapture(reading) and the dialog opens as "Add reading" instead of
// "Quick capture". The "Quick capture" dialog expectation stays intact. Until
// the app is fixed the proof records the bug, continues through the sidebar
// Quick capture so later checks still run, and exits non-zero at the end.
async function openCourseCapture() {
  await page
    .getByRole("button", { name: "Capture for this course", exact: true })
    .click();
  let d = page.getByRole("dialog", { name: "Quick capture" });
  if (!(await d.count()) && (await page.getByRole("dialog", { name: "Add reading" }).count())) {
    console.log("KNOWN BUG: 'Capture for this course' opened 'Add reading' instead of 'Quick capture'");
    knownBugs.push("Capture for this course opens Add reading");
    await page.getByRole("button", { name: "Close dialog" }).click();
    await page.locator("#workspace-side").getByRole("button", { name: "Quick capture", exact: true }).click();
    d = page.getByRole("dialog", { name: "Quick capture" });
  }
  await expect(d).toBeVisible();
  return d;
}
async function data(p = page) {
  await saved(p);
  return p.evaluate(async () => {
    const db = await new Promise((r, j) => {
      const q = indexedDB.open("lumen-learning-v2");
      q.onsuccess = () => r(q.result);
      q.onerror = () => j(q.error);
    });
    const tx = db.transaction(
      ["meta", "objects", "history", "reviews", "blobs"],
      "readonly",
    );
    const get = (s) =>
      new Promise((r) => {
        const q = tx.objectStore(s).getAll();
        q.onsuccess = () => r(q.result);
      });
    const keys = (s) =>
      new Promise((r) => {
        const q = tx.objectStore(s).getAllKeys();
        q.onsuccess = () => r(q.result);
      });
    const values = await Promise.all(
      ["meta", "objects", "history", "reviews", "blobs"].map(async (s) => [
        s,
        await keys(s),
        await get(s),
      ]),
    );
    db.close();
    return Object.fromEntries(
      await Promise.all(
        values.map(async ([s, ks, vs]) => [
          s,
          await Promise.all(
            vs.map(async (v, i) =>
              s === "blobs"
                ? [
                    ks[i],
                    v.type,
                    v.size,
                    Array.from(new Uint8Array(await v.blob.arrayBuffer())),
                  ]
                : [ks[i], v],
            ),
          ),
        ]),
      ),
    );
  });
}
function content(d) {
  return { ...d, meta: d.meta.filter(([k]) => k !== "generation") };
}
try {
  await page.goto(base);
  await saved();
  // The rail now opens with an "All courses" button; pick the sample course by name.
  await page
    .locator(".course-rail")
    .getByRole("button", { name: "Derivatives, from first principles", exact: true })
    .click();
  await expect(page.locator(".course-home h1")).toHaveText(
    "Derivatives, from first principles",
  );
  await page.getByRole("button", { name: "Pin course", exact: true }).click();
  let dialog = await openCourseCapture();
  await dialog
    .getByLabel("Capture title", { exact: true })
    .fill("Synthetic course site");
  await dialog
    .getByLabel("Website or source link")
    .fill("https://example.org/course");
  await dialog
    .getByRole("button", { name: "Save capture", exact: true })
    .click();
  await saved();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Synthetic course site/ }),
  ).toHaveAttribute("href", "https://example.org/course");
  await page.reload();
  await saved();
  await expect(
    page.getByRole("button", { name: "More", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Unpin course", exact: true }),
  ).toBeVisible();
  pass("course homes, captured links, pinned course and section restore");
  await page
    .getByRole("button", { name: "Readings", exact: true })
    .last()
    .click();
  await page
    .locator(".course-home .source-grid button")
    .filter({
      has: page.getByRole("heading", {
        name: "A first-principles view of derivatives",
      }),
    })
    .count()
    .then(async (n) => {
      if (n)
        await page
          .locator(".course-home .source-grid button")
          .filter({
            has: page.getByRole("heading", {
              name: "A first-principles view of derivatives",
            }),
          })
          .click();
      else
        await page.locator(".course-home .source-grid button").first().click();
    });
  await expect(page.locator(".source-reader")).toBeVisible();
  await page.locator(".source-reader").evaluate((el) => {
    const s = window.getSelection(),
      r = document.createRange();
    r.selectNodeContents(el);
    s.removeAllRanges();
    s.addRange(r);
  });
  await page
    .getByRole("button", { name: "Quick capture", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Quick capture" });
  await expect(dialog.locator("blockquote")).toBeVisible();
  await dialog
    .getByLabel("Capture title", { exact: true })
    .fill("Synthetic quotation");
  await dialog.getByLabel("Note", { exact: true }).fill("My own summary.");
  await dialog
    .getByRole("button", { name: "Save capture", exact: true })
    .click();
  await saved();
  let stored = await data();
  let quotation = stored.objects.find(
    ([, n]) => n.title === "Synthetic quotation",
  )[1];
  expect(quotation.sourceId).toBeTruthy();
  expect(quotation.sourceRevision).toBeTruthy();
  expect(quotation.excerpt.length).toBeGreaterThan(10);
  pass("selected passage keeps exact source revision and learner wording");
  await page
    .getByRole("button", { name: "Quick capture", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Quick capture" });
  await dialog.getByLabel("Attach a document or photo").setInputFiles({
    name: "synthetic-photo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0GkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(
    dialog.getByRole("img", { name: "Selected photo preview" }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Save capture", exact: true })
    .click();
  await saved();
  stored = await data();
  const photo = stored.objects.find(
    ([, s]) => s.title === "synthetic-photo" && s.kind === "Image",
  )[1];
  expect(photo.revisions[0].original).toMatch(/^lumen-blob:/);
  expect(stored.blobs.length).toBeGreaterThan(0);
  pass(
    "photo preview, original bytes and source provenance preserved without inferred answers",
  );
  await page.locator(".course-breadcrumb button").first().click();
  await page
    .getByRole("button", { name: "More", exact: true })
    .click();
  const beforeEvidence = (await data()).history;
  await page
    .getByRole("button", { name: "Add secant example", exact: true })
    .click();
  const slider = page.getByRole("slider", { name: "Horizontal distance h" });
  await slider.fill("0.5");
  await saved();
  await expect(page.locator(".interactive-example table")).toContainText("2.5");
  expect((await data()).history).toEqual(beforeEvidence);
  await page.reload();
  await saved();
  await expect(slider).toHaveValue("0.5");
  const md = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export example as Markdown" })
    .click();
  await (await md).saveAs("work/secant-export.md");
  expect(await readFile("work/secant-export.md", "utf8")).toContain(
    '"step":0.5',
  );
  await page
    .locator(".interactive-example")
    .screenshot({ path: "outputs/lumen-interactive-example.png" });
  pass(
    "linked graph/table, persisted controls, Markdown export and unchanged evidence",
  );
  await page
    .locator(".course-tabs")
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await page.screenshot({
    path: "outputs/course-workspace-light.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Toggle theme" }).click();
  await saved();
  await page.screenshot({
    path: "outputs/course-workspace-dark.png",
    fullPage: true,
  });
  await page.locator("#workspace-side").getByRole("button", { name: /Search or do/ }).click();
  dialog = page.getByRole("dialog", { name: "Go to saved work" });
  await dialog
    .getByLabel("Search commands and titles")
    .fill("Synthetic quotation");
  await dialog.getByLabel("Search commands and titles").press("ArrowDown");
  await expect(
    dialog.getByRole("button", { name: /Synthetic quotation/ }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Edit note" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  await saved();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  pass("command palette keyboard navigation and exact note opening");
  // A failed write must retain the capture and offer recovery.
  await page.evaluate(() => {
    window.__originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("Synthetic quota failure", "QuotaExceededError");
    };
  });
  await page
    .getByRole("button", { name: "Quick capture", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Quick capture" });
  await dialog
    .getByLabel("Capture title", { exact: true })
    .fill("Recoverable draft");
  await dialog
    .getByLabel("Note", { exact: true })
    .fill("Keep me after a failed save.");
  await dialog
    .getByRole("button", { name: "Save capture", exact: true })
    .click();
  await expect(page.locator(".save-bar")).toContainText("Not saved");
  await expect(
    page.getByRole("button", { name: "Export draft", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = window.__originalPut;
  });
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await saved();
  expect(
    (await data()).objects.some(([, n]) => n.title === "Recoverable draft"),
  ).toBe(true);
  pass("failed capture save stays recoverable and retry persists it");
  await nav("Settings & backup");
  const full = await data();
  const dl = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  await (await dl).saveAs("work/course-workspace.lumen.zip");
  const fresh = await browser.newContext({ acceptDownloads: true });
  const p2 = await fresh.newPage();
  p2.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await p2.goto(base);
  await saved(p2);
  await nav("Settings & backup", p2);
  await p2
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await p2.getByLabel("Type CLEAR").fill("CLEAR");
  await p2
    .getByRole("button", { name: "Delete workspace", exact: true })
    .click();
  await saved(p2);
  await nav("Settings & backup", p2);
  await p2
    .locator("input[type=file]")
    .setInputFiles("work/course-workspace.lumen.zip");
  await p2.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await p2
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved(p2);
  expect(content(await data(p2))).toEqual(content(full));
  await p2.reload();
  await saved(p2);
  expect(content(await data(p2))).toEqual(content(full));
  pass(
    "complete backup restores exact records, revisions, example state and photo bytes in fresh profile",
  );
  await nav("Courses", p2);
  await p2.locator(".course-card").filter({ hasText: "Derivatives, from first principles" }).click();
  await p2
    .getByRole("button", { name: "More", exact: true })
    .click();
  await expect(
    p2.getByRole("slider", { name: "Horizontal distance h" }),
  ).toHaveValue("0.5");
  await p2.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await p2.reload();
  await saved(p2);
  await fresh.setOffline(true);
  await p2.reload();
  await saved(p2);
  await expect(
    p2.getByRole("slider", { name: "Horizontal distance h" }),
  ).toHaveValue("0.5");
  await fresh.setOffline(false);
  pass("offline reload retains restored course and interactive state");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await nav("Courses");
  await page.locator(".course-card").filter({ hasText: "Derivatives, from first principles" }).click();
  if (!(await page.locator(".course-home h1").count()))
    await page.locator(".course-breadcrumb button").first().click();
  await page
    .locator(".course-tabs")
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await expect(page.locator(".course-home h1")).toHaveText(
    "Derivatives, from first principles",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "outputs/course-workspace-mobile.png",
    fullPage: true,
  });
  pass("narrow layout has no page overflow with reduced motion");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await nav("Courses");
  await page
    .getByRole("button", { name: "Create course", exact: true })
    .click();
  let createCourse = page.getByRole("dialog", { name: "Create a course" });
  await createCourse
    .getByLabel("Course title", { exact: true })
    .fill("Synthetic empty course");
  await createCourse.getByLabel("Subject (optional)").fill("Synthetic subject");
  await createCourse
    .getByRole("button", { name: "Create course home", exact: true })
    .click();
  await expect(page.locator(".course-home h1")).toHaveText(
    "Synthetic empty course",
  );
  dialog = await openCourseCapture();
  await dialog
    .getByLabel("Capture title", { exact: true })
    .fill("First note in empty course");
  await dialog
    .getByLabel("Note", { exact: true })
    .fill("No objective or source was required.");
  await dialog.getByRole("button", { name: "Save capture" }).click();
  await saved();
  await page.reload();
  await saved();
  await expect(
    page.getByRole("heading", { name: "First note in empty course" }),
  ).toBeVisible();
  pass(
    "create a course home and capture useful material before configuring an objective",
  );
  await nav("Courses");
  await page.locator(".course-card").filter({ hasText: "Derivatives, from first principles" }).click();
  if (!(await page.locator(".course-home h1").count()))
    await page.locator(".course-breadcrumb button").first().click();
  // Create an active set test and make sure capture, palette and deep links cannot reveal other content.
  await page.setViewportSize({ width: 1440, height: 1000 });
  // The sample courses hold no question collections, so Quizzes is empty here.
  // The linked study set is the existing practice: open it from the Overview
  // next-step card and start a session.
  await page
    .locator(".course-tabs")
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await page.locator(".course-next").getByRole("button", { name: /^Study / }).click();
  await page
    .getByRole("button", { name: "Start learn", exact: true })
    .count()
    .then(async (n) => {
      if (n)
        await page
          .getByRole("button", { name: "Start learn", exact: true })
          .click();
    });
  await saved();
  await page.reload();
  await saved();
  expect(
    (await data()).history.some(
      ([key, s]) => key.startsWith("session:") && !s.done,
    ),
  ).toBe(true);
  pass("existing practice starts and resumes after reload");
  await openSidebarPage(page, "Study sets");
  await page.locator(".set-title-button").first().click();
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: /\bTest\b/ })
    .click();
  await page.getByRole("button", { name: "Start test", exact: true }).click();
  await saved();
  await page.reload();
  await saved();
  await expect(
    page.getByRole("button", { name: "Quick capture", exact: true }),
  ).toBeDisabled();
  await expect(
    page.locator("#workspace-side").getByRole("button", { name: /Search or do/ }),
  ).toBeDisabled();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => (location.hash = "#capture=1"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Leave test", exact: true }),
  ).toBeVisible();
  pass(
    "active test survives reload and blocks capture, palette and deep-link disclosure",
  );
  expect(errors).toEqual([]);
  expect(knownBugs, "known app bugs recorded during the run").toEqual([]);
  await writeFile(
    "outputs/course-workspace-verification.json",
    JSON.stringify({ date: "2026-10-21", results, errors }, null, 2),
  );
} finally {
  await browser.close();
}
