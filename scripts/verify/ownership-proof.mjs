import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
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
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const q = indexedDB.open("lumen-learning", 1);
        q.onsuccess = () => {
          const d = q.result,
            r = d
              .transaction("workspace", "readonly")
              .objectStore("workspace")
              .get("data");
          r.onsuccess = () => {
            resolve(r.result);
            d.close();
          };
        };
      }),
  );
}
async function nav(name) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name, exact: true })
    .click();
}
try {
  await page.goto(origin);
  await saved();
  await nav("Settings & backup");
  await page.getByLabel("Enable AI assistance").check();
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
  await page
    .locator(".note-card")
    .filter({ hasText: "Edited adapter-test explanation" })
    .click();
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
    .locator("input[webkitdirectory]")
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
  expect(
    Buffer.from(source.revisions[0].original.split(",")[1], "base64"),
  ).toEqual(bytes);
  expect(await readFile("work/selected-root/leave-alone.txt", "utf8")).toBe(
    "Do not import me.",
  );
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
  await nav("Overview");
  await expect(
    page.getByText("Objective review due · return to practice", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .locator(".course-teaser")
    .filter({
      has: page.getByRole("heading", {
        name: "Derivatives, from first principles",
        exact: true,
      }),
    })
    .click();
  await expect(page.locator(".objective-review")).toContainText(
    "due for review",
  );
  pass(
    "Joined course loop: reading → production → feedback → immutable evidence → scheduled review → next-day course return",
  );
  // A large import and flashcard start stay bounded; this is a measurement, not a comparison.
  const learningData = await db();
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
  await page.getByRole("button", { name: "Create set", exact: true }).click();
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
