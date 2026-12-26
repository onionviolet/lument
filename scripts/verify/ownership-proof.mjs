import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { useAI } from "./use-ai.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const origin = LUMEN_ORIGIN,
  results = [],
  errors = [];
const path = resolve("work/ownership-profile");
await rm(path, { recursive: true, force: true });
await rm("work/selected-root", { recursive: true, force: true });
let requestBody;
const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  let body = "";
  for await (const part of req) body += part;
  requestBody = JSON.parse(body);
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      message: {
        content:
          "# Contract-test explanation\n\nThe selected source discusses rate of change. This is a fixed adapter test response, not output from a language model.\n\nUnsupported claims remain uncertain.",
      },
    }),
  );
});
await new Promise((r) => server.listen(11435, "127.0.0.1", r));
let context = await chromium.launchPersistentContext(path, {
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  viewport: { width: 1360, height: 950 },
  timezoneId: "America/New_York",
});
let page = await context.newPage();
page.setDefaultTimeout(10000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) =>
  d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
);
const pass = (name, detail = "") => {
  console.log("PASS", name, detail);
  results.push({ name, status: "passed", detail });
};
async function saved() {
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function db() {
  await saved();
  return (await page.evaluate("(async () => {" + snapshotScript + "})()")).workspace;
}
async function nav(name) {
  await openSidebarPage(page, name);
  if (name === "Sources & notes")
    await page.getByRole("button", { name: /^Sources ·/ }).click();
}
try {
  await page.goto(origin);
  await saved();
  await nav("Settings & backup");
  await useAI(page);
  await page
    .getByRole("button", { name: "Configure Local model", exact: true })
    .click();
  await page
    .getByLabel("Endpoint", { exact: true })
    .fill("http://127.0.0.1:11435/api/chat");
  await page.getByLabel("Model identifier").fill("fixture-not-a-model");
  await page
    .getByRole("button", { name: "Save model configuration", exact: true })
    .click();
  await saved();
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  await page
    .getByRole("button", { name: "Explore with AI", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  const preview = JSON.parse(
    await page.locator(".context-preview").innerText(),
  );
  await page
    .getByRole("button", { name: "Send this request", exact: true })
    .click();
  await page.getByLabel("Editable draft").waitFor();
  expect(requestBody).toEqual(preview);
  await saved();
  expect((await db()).artifacts.at(-1).status).toBe("generated");
  await page
    .getByLabel("Editable draft")
    .fill("Edited adapter-test explanation in learner wording.");
  await page
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Accept into workspace", exact: true })
    .click();
  await saved();
  const note = (await db()).notes.at(-1);
  expect(note.authorship).toBe("AI draft");
  expect(note.reviewed).toBe(true);
  expect(note.sourceRevision).toBeTruthy();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.reload();
  await saved();
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  const entry = page
    .locator(".source-note-entry")
    .filter({ hasText: "Edited adapter-test explanation" });
  await entry.locator("summary").click();
  await entry.getByRole("button", { name: "Open note", exact: true }).click();
  await expect(page.getByLabel("Your note")).toHaveValue(
    "Edited adapter-test explanation in learner wording.",
  );
  await page
    .getByRole("button", { name: "Create a card from this note", exact: true })
    .click();
  await saved();
  const card = (await db()).sets.at(-1).cards[0];
  expect(card.noteId).toBe(note.id);
  expect(card.authorship).toBe("AI draft");
  expect(card.sourceRevision).toBe(note.sourceRevision);
  pass(
    "Local provider adapter: exact request preview, editable artifact, explicit acceptance, reopen and source-linked card",
    "A loopback HTTP fixture tested the adapter contract. No genuine language-model generation is claimed.",
  );
  // The selected-root inventory does not ingest every file or touch the folder.
  await mkdir("work/selected-root", { recursive: true });
  const bytes = Buffer.from(
    "# Selected original\r\n\r\nOriginal bytes: 你好\r\n",
  );
  await writeFile("work/selected-root/original.md", bytes);
  await writeFile("work/selected-root/leave-alone.txt", "Do not import me.");
  await writeFile("work/selected-root/unsupported.bin", "binary");
  await nav("Sources & notes");
  const count = (await db()).sources.length;
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page
    .locator(".modal input[webkitdirectory]")
    .setInputFiles(resolve("work/selected-root"));
  await expect(page.locator(".preview-list")).toContainText(
    "2 supported files",
  );
  expect((await db()).sources).toHaveLength(count);
  await page
    .locator(".preview-list")
    .getByRole("button", { name: /original.md/ })
    .click();
  await saved();
  const source = (await db()).sources.at(-1);
  expect(source.location).toBe("selected-root/original.md");
  expect(source.revisions[0].original).toBe(
    "lumen-blob:" + createHash("sha256").update(bytes).digest("hex"),
  );
  expect(await readFile("work/selected-root/leave-alone.txt", "utf8")).toBe(
    "Do not import me.",
  );
  await page.locator(".source-meta > summary").click();
  const dl = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download original", exact: true })
    .click();
  await (await dl).saveAs("work/downloaded-original.md");
  expect(await readFile("work/downloaded-original.md")).toEqual(bytes);
  await page
    .getByRole("button", {
      name: "Mark external original missing",
      exact: true,
    })
    .click();
  await saved();
  expect((await db()).sources.at(-1).missing).toBe(true);
  pass(
    "Selected-root inventory, explicit one-file copy, exact original download and missing-source preservation",
    "Only selected synthetic files were read. The other file and the external folder were unchanged.",
  );
  // A complete objective loop, including scheduled review, rather than equating reading with mastery.
  await nav("Courses");
  await page
    .locator(".course-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  // Opening a course resumes its last page; return to the course page if that was a source.
  if (await page.locator(".source-reader").isVisible())
    await page
      .getByRole("navigation", { name: "You are here" })
      .getByRole("button", { name: "Readings", exact: true })
      .click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Open source", exact: true }).click();
  await expect(page.locator(".source-reader")).toContainText(
    "A worked example",
  );
  await nav("Courses");
  await page
    .locator(".course-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  // Opening a course resumes its last page; return to the course page if that was a source.
  if (await page.locator(".source-reader").isVisible())
    await page
      .getByRole("navigation", { name: "You are here" })
      .getByRole("button", { name: "Readings", exact: true })
      .click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("I studied this material").check();
  await page.locator(".activity form textarea").fill("18");
  await page
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await saved();
  const miss = (await db()).evidence.at(-1);
  expect(miss.correct).toBe(false);
  expect(miss.reviewDue - miss.time).toBeLessThanOrEqual(600100);
  await page.locator(".activity form textarea").fill("27");
  await page
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await saved();
  const correct = (await db()).evidence.at(-1);
  expect(correct.correct).toBe(true);
  // F10: a correct answer before the retry is due is practice; it keeps the
  // missed item's interval and due date instead of growing the interval.
  expect(correct.reviewInterval).toBe(0);
  expect(correct.reviewDue).toBe(miss.reviewDue);
  expect(correct.prompt).toContain("find f′(3)");
  expect(correct.sourceRevision).toBeTruthy();
  await page.clock.install();
  await page.clock.setSystemTime(correct.time + 26 * 3600000);
  await nav("Courses");
  await expect(
    page
      .locator(".course-card")
      .filter({
        has: page.getByRole("heading", {
          name: "Derivatives, from first principles",
          exact: true,
        }),
      })
      .getByText("1 objectives due for review", { exact: true }),
  ).toBeVisible();
  await page
    .locator(".course-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  // Opening a course resumes its last page; return to the course page if that was a source.
  if (await page.locator(".source-reader").isVisible())
    await page
      .getByRole("navigation", { name: "You are here" })
      .getByRole("button", { name: "Readings", exact: true })
      .click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.locator(".objective-review")).toContainText(
    "due for review",
  );
  pass(
    "Joined course loop: reading → production → feedback → immutable evidence → scheduled review → next-day course return",
  );
  // A large import and flashcard start stay bounded; this is a measurement, not a comparison.
  // The v1 backup format carries media inline, so swap stored-blob references for a synthetic inline original.
  const inlineMedia = (value) =>
    typeof value === "string" && value.startsWith("lumen-blob:")
      ? "data:text/plain;base64," + bytes.toString("base64")
      : Array.isArray(value)
        ? value.map(inlineMedia)
        : value && typeof value === "object"
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inlineMedia(v)]))
          : value;
  const learningData = inlineMedia(await db());
  await context.close();
  const scaleProfile = path + "-scale";
  await rm(scaleProfile, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(scaleProfile, {
    headless: true,
    executablePath:
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    viewport: { width: 1360, height: 950 },
  });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await page.goto(origin);
  await saved();
  await nav("Settings & backup");
  await page
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await page.getByLabel("Type CLEAR").fill("CLEAR");
  await page.getByRole("button", { name: "Delete workspace", exact: true }).click();
  await saved();
  await nav("Settings & backup");
  await page.locator("input[type=file]").setInputFiles({
    name: "course-proof.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "lumen-backup",
        version: 1,
        workspace: learningData,
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  await page.keyboard.press("Meta+k");
  await page.getByLabel("Search commands and titles").fill("Create set");
  await page.keyboard.press("Enter");
  await page.getByLabel("Title", { exact: true }).fill("Scale · 10,000 cards");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const rows = Array.from(
    { length: 10000 },
    (_, i) => `Term ${i + 1}\tDefinition ${i + 1}`,
  ).join("\n");
  await page.locator(".modal input[type=file]").setInputFiles({
    name: "scale.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from(rows),
  });
  await expect(page.getByLabel("Import text")).not.toHaveValue("");
  const t = performance.now();
  await page
    .getByRole("button", { name: "Preview import", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add 10000 cards", exact: true })
    .click();
  await saved();
  const importedMs = Math.round(performance.now() - t);
  expect((await db()).sets.at(-1).cards).toHaveLength(10000);
  expect(await page.locator(".edit-card").count()).toBe(30);
  await page.getByRole("button", { name: "Study set", exact: true }).click();
  // Study set opens Learn setup; pick Flashcards from the set page.
  await page.getByRole("button", { name: "Back to set", exact: true }).click();
  await page.locator(".mode-grid").getByRole("button", { name: /^Flashcards/ }).click();
  const study = performance.now();
  await page
    .getByRole("button", { name: "Start flashcards", exact: true })
    .click();
  await saved();
  const studyMs = Math.round(performance.now() - study);
  expect((await db()).sessions.at(-1).questions).toHaveLength(10000);
  expect(importedMs).toBeLessThan(15000);
  expect(studyMs).toBeLessThan(15000);
  pass(
    "10,000-card import, paged editing and full flashcard session",
    `Preview + import + durable save: ${importedMs} ms; flashcard start + durable save: ${studyMs} ms. Isolated synthetic measurements; no comparison with another app.`,
  );
  await saved();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await saved();
  // The cache-update gate bumps package.json and runs `npm run build`, so it
  // only runs on request: LUMEN_UPDATE_GATE=1 (needs a server that serves dist/).
  if (process.env.LUMEN_UPDATE_GATE) {
    const before = await db();
    const previousCache = await page.evaluate(() => caches.keys());
    const pkg = JSON.parse(await readFile("package.json", "utf8"));
    const oldVersion = pkg.version;
    const parts = oldVersion.split(".").map(Number);
    parts[2]++;
    pkg.version = parts.join(".");
    await writeFile("package.json", JSON.stringify(pkg, null, 2) + "\n");
    const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
    lock.version = pkg.version;
    lock.packages[""].version = pkg.version;
    await writeFile("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
    await writeFile(
      "work/update-build.log",
      execFileSync("npm", ["run", "build"], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      }),
    );
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg.update();
    });
    await expect
      .poll(() => page.evaluate(() => caches.keys()), { timeout: 15000 })
      .not.toEqual(previousCache);
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const keys = await caches.keys();
            return keys.length === 1 && !keys.includes(window.previousCache);
          }),
        { timeout: 15000 },
      )
      .toBe(true);
    await context.setOffline(true);
    await page.reload();
    await saved();
    await expect(page.locator("footer")).toContainText("Lumen " + pkg.version);
    expect(await db()).toEqual(before);
    pass(
      "Production cache update → offline reload preserves the entire learner database",
      `Real ${oldVersion} → ${pkg.version} build and service-worker activation; no database migration or replacement.`,
    );
  }
  await context.setOffline(false);
  expect(errors).toEqual([]);
  await writeFile(
    "outputs/ownership-verification.json",
    JSON.stringify(
      {
        at: new Date().toISOString(),
        origin,
        results,
        errors,
        buildCache: await page.evaluate(() => caches.keys()),
      },
      null,
      2,
    ),
  );
  console.log("FINISHED", results.length, "ownership / course gates");
} catch (e) {
  console.error("FAILED", String(e.message).slice(0, 1800));
  await page
    .screenshot({ path: "work/ownership-failure.png", fullPage: true })
    .catch(() => {});
  await writeFile(
    "work/ownership-failure.txt",
    await page
      .locator("body")
      .innerText()
      .catch(() => ""),
  );
  await writeFile(
    "work/partial-ownership-verification.json",
    JSON.stringify({ results, errors }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await context.close();
  await new Promise((r) => server.close(r));
}
