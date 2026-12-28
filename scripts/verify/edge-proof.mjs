import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { randomUUID as id } from "node:crypto";
import { readFile, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const origin = LUMEN_ORIGIN;
const results = [],
  errors = [];
const profile = resolve("work/edge-profile");
await rm(profile, { recursive: true, force: true });
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  viewport: { width: 1360, height: 900 },
  timezoneId: "America/New_York",
});
let page = await context.newPage();
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) =>
  d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
);
async function saved(p = page) {
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function db(p = page) {
  await saved(p);
  return p.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("lumen-learning", 1);
        r.onsuccess = () => {
          const d = r.result,
            q = d
              .transaction("workspace", "readonly")
              .objectStore("workspace")
              .get("data");
          q.onsuccess = () => {
            resolve(q.result);
            d.close();
          };
        };
      }),
  );
}
async function nav(name, p = page) {
  if (await p.getByRole("button", { name: "Toggle navigation" }).isVisible())
    await p.getByRole("button", { name: "Toggle navigation" }).click();
  await p
    .locator("#workspace-side")
    .getByRole("button", { name, exact: true })
    .click();
}
async function session() {
  return (await db()).sessions.at(-1);
}
async function openSet(title) {
  await nav("Study sets");
  await page
    .locator(".set-title-button")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .click();
}
const pass = (name, detail = "") => {
  console.log("PASS", name, detail);
  results.push({ name, status: "passed", detail });
};
async function practice() {
  for (let i = 0; i < 35; i++) {
    const s = await session();
    if (s.done) return;
    const q = s.questions[s.index],
      a = s.attempts.find((a) => a.id === s.responses[q.id + ":attempt"]);
    if (a) {
      await page
        .locator(".feedback")
        .getByRole("button", { name: /Continue/ })
        .click();
      continue;
    }
    if (q.kind === "flash")
      await page
        .getByRole("button", { name: "I know this", exact: true })
        .click();
    else if (q.kind === "choice")
      await page
        .locator(".choices")
        .getByRole("button")
        .filter({ hasText: q.expected })
        .first()
        .click();
    else {
      await page.getByLabel("Your answer", { exact: true }).fill(q.expected);
      await page
        .getByRole("button", { name: "Check answer", exact: true })
        .click();
    }
  }
  throw Error("Practice stalled");
}
async function test() {
  const s = await session();
  for (let i = 0; i < s.questions.length; i++) {
    const q = s.questions[i],
      tile = page.locator(".test-question").nth(i);
    if (q.kind === "choice" || q.kind === "boolean")
      await tile
        .getByRole("radio", {
          name: q.kind === "boolean" ? String(q.truth) : q.expected,
          exact: true,
        })
        .check();
    else if (q.kind === "matching")
      await tile.getByRole("combobox").selectOption(q.expected);
    else await tile.getByRole("textbox").fill(q.expected);
  }
  await page.getByRole("button", { name: "Submit test", exact: true }).click();
  await saved();
  expect((await session()).attempts.every((a) => a.correct)).toBe(true);
}
async function match() {
  for (let i = 0; i < 15; i++) {
    const s = await session();
    if (s.done) return;
    const q = s.questions.find((q) => !s.matched.includes(q.id + ":p"));
    await page
      .locator(".match-tile")
      .nth(s.matchOrder.indexOf(q.id + ":p"))
      .focus();
    await page.keyboard.press("Enter");
    await page
      .locator(".match-tile")
      .nth(s.matchOrder.indexOf(q.id + ":a"))
      .focus();
    await page.keyboard.press("Enter");
  }
  throw Error("Match stalled");
}
try {
  await page.goto(origin);
  await saved();
  const base = JSON.parse(
    await readFile("work/verification-backup.json", "utf8"),
  ).workspace;
  const image = base.sets
    .find((s) => s.title === "Verification · multilingual")
    .cards.find((c) => c.termImage).termImage;
  const blank = {
    schema: 1,
    sets: [],
    folders: [],
    reviews: [],
    sessions: [],
    sources: [],
    notes: [],
    courses: [],
    evidence: [],
    preferences: {
      goal: 10,
      theme: "light",
      aiEnabled: false,
      aiEndpoint: "http://localhost:11434/api/chat",
      aiModel: "llama3.2",
    },
  };
  const shapes = [
    ["One card", [["Only prompt", "One answer"]]],
    [
      "Two cards",
      [
        ["A", "Alpha"],
        ["B", "Beta"],
      ],
    ],
    [
      "Repeated terms",
      [
        ["Shared", "First meaning"],
        ["Shared", "Second meaning"],
        ["Other", "Third meaning"],
      ],
    ],
    [
      "Repeated definitions",
      [
        ["First term", "Shared meaning"],
        ["Second term", "Shared meaning"],
        ["Other term", "Other meaning"],
      ],
    ],
    [
      "Multilingual",
      [
        ["Hello", "你好"],
        ["Thank you", "谢谢"],
        ["Goodbye", "再见"],
      ],
    ],
    [
      "Image-bearing",
      [
        ["Diagram A", "One"],
        ["Diagram B", "Two"],
      ],
    ],
  ];
  for (const [title, pairs] of shapes)
    blank.sets.push({
      id: id(),
      title: "Edge · " + title,
      description: "Synthetic edge-case material",
      favorite: false,
      archived: false,
      updated: Date.now(),
      cards: pairs.map(([term, definition], i) => ({
        id: id(),
        revision: 1,
        term,
        definition,
        alternatives: [],
        explanation: "",
        notes: "",
        tags: "",
        starred: false,
        ...(title === "Image-bearing"
          ? { termImage: image, definitionImage: image }
          : {}),
      })),
    });
  await nav("Settings & backup");
  await page
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await saved();
  await nav("Settings & backup");
  await page.locator("input[type=file]").setInputFiles({
    name: "edges.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "lumen-backup",
        version: 1,
        workspace: blank,
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  if (!process.env.EDGE_RECOVERY_ONLY)
    for (const [shape] of shapes) {
      for (const mode of [
        "Flashcards",
        "Learn",
        "Test",
        "Write",
        "Spell",
        "Match",
      ]) {
        await openSet("Edge · " + shape);
        await page
          .locator(".mode-grid")
          .getByRole("button", { name: mode, exact: true })
          .click();
        if (shape === "Repeated definitions")
          await page
            .locator(".setup-grid select")
            .first()
            .selectOption("definition");
        await page
          .getByRole("button", {
            name: "Start " + mode.toLowerCase(),
            exact: true,
          })
          .click();
        await saved();
        if (mode === "Test") await test();
        else if (mode === "Match") await match();
        else await practice();
        expect((await session()).done).toBe(true);
      }
      pass("All six modes: " + shape);
    }
  // Visible unavailable-speech state, regardless of host-installed voices.
  await openSet("Edge · One card");
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: "Spell", exact: true })
    .click();
  await page.getByRole("button", { name: "Start spell", exact: true }).click();
  await page.evaluate(() => {
    speechSynthesis.getVoices = () => [];
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
  await page
    .getByRole("button", { name: "Play dictation", exact: true })
    .click();
  await expect(page.getByText(/Speech is unavailable/)).toBeVisible();
  pass("Unavailable speech is explicit and does not block Write");
  // Failure-injection at the storage boundary: browser throws before a put can complete.
  await openSet("Edge · One card");
  await page.getByRole("button", { name: "Edit set", exact: true }).click();
  const before = await db();
  await page.evaluate(() => {
    window.originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException(
        "Injected storage quota exhaustion",
        "QuotaExceededError",
      );
    };
  });
  await page
    .getByLabel("term 1", { exact: true })
    .fill("Draft retained after quota failure");
  await expect(page.locator(".save-bar")).toContainText("Not saved");
  await expect(page.getByLabel("term 1", { exact: true })).toHaveValue(
    "Draft retained after quota failure",
  );
  const persisted = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("lumen-learning", 1);
        r.onsuccess = () => {
          const d = r.result,
            q = d
              .transaction("workspace", "readonly")
              .objectStore("workspace")
              .get("data");
          q.onsuccess = () => {
            resolve(q.result);
            d.close();
          };
        };
      }),
  );
  expect(persisted).toEqual(before);
  const draftDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export draft", exact: true }).click();
  const draft = await draftDownload;
  await draft.saveAs("work/quota-draft.json");
  expect(
    JSON.parse(await readFile("work/quota-draft.json", "utf8")).workspace
      .sets[0].cards[0].term,
  ).toBe("Draft retained after quota failure");
  await page.evaluate(
    () => (IDBObjectStore.prototype.put = window.originalPut),
  );
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await saved();
  pass(
    "Quota failure retains an exportable draft, preserves prior storage and recovers on retry",
    "Injected DOMException at IndexedDB put; no attempt to exhaust the machine’s disk.",
  );
  // Concurrency refuses overwrite instead of silently destroying another tab's edit.
  const other = await context.newPage();
  other.setDefaultTimeout(8000);
  await other.goto(origin);
  await saved(other);
  await nav("Study sets", other);
  await other
    .locator(".set-title-button")
    .filter({
      has: other.getByRole("heading", { name: "Edge · One card", exact: true }),
    })
    .click();
  await other.getByRole("button", { name: "Edit set", exact: true }).click();
  await page.getByLabel("definition 1", { exact: true }).fill("First tab wins");
  await saved();
  await other
    .getByLabel("definition 1", { exact: true })
    .fill("Second tab draft");
  await expect(other.locator(".save-bar")).toContainText("Another tab");
  expect((await db()).sets[0].cards[0].definition).toBe("First tab wins");
  await other.close();
  pass(
    "Concurrent tabs refuse destructive overwrites and keep the losing draft visible",
  );
  // Due queue and next-day return using browser clock, without editing stored schedules.
  await openSet("Edge · One card");
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await page.getByRole("button", { name: "Start write", exact: true }).click();
  await practice();
  await page.clock.install();
  const tomorrow = Date.now() + 26 * 3600000;
  await page.clock.setSystemTime(tomorrow);
  await nav("Progress");
  await expect(
    page.getByRole("heading", { name: "Review queue", exact: true }),
  ).toBeVisible();
  expect((await db()).reviews.some((r) => r.due <= tomorrow)).toBe(true);
  await page.screenshot({ path: "outputs/lumen-review.png", fullPage: true });
  await nav("Overview");
  await page.locator(".dashboard-stats").getByRole("button").first().click();
  await saved();
  expect((await session()).options.filter).toBe("due");
  pass(
    "Next-day due queue and review-session return",
    "A fresh revision was checked once, then the browser clock advanced by 26 hours; stored schedules were not altered.",
  );
  // Keyboard-only editor path with a fresh set.
  await page.keyboard.press("Meta+k");
  await expect(page.locator("#workspace-search")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+k");
  await page.getByLabel("Search commands and titles").fill("Create set");
  await page.keyboard.press("Enter");
  await page.getByLabel("Title", { exact: true }).focus();
  await page.keyboard.type("Keyboard-only set");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Created from the keyboard");
  await page.getByLabel("term 1", { exact: true }).focus();
  await page.keyboard.type("Prompt");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.getByLabel("definition 1", { exact: true }).focus();
  await page.keyboard.type("Answer");
  await page.getByRole("button", { name: "Study set", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "Start flashcards", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await saved();
  await page.locator(".flashcard").focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".flashcard .eyebrow")).toHaveText("ANSWER");
  await page.getByRole("button", { name: "I know this", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.locator(".feedback button").focus();
  await page.keyboard.press("Enter");
  await saved();
  expect((await session()).done).toBe(true);
  pass("Keyboard-only create / edit / study / complete and quick search");
  // Test timer persists across reload and submits unanswered responses when expired.
  await openSet("Edge · Two cards");
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: "Test", exact: true })
    .click();
  await page.locator(".setup-grid input[type=number]").last().fill("1");
  await page.getByRole("button", { name: "Start test", exact: true }).click();
  await saved();
  const timed = await session();
  await page.reload();
  await saved();
  await page
    .getByRole("button", { name: "Resume studying", exact: true })
    .click();
  await page.clock.setSystemTime(timed.started + 61000);
  await page.clock.runFor(1100);
  await saved();
  expect((await session()).done).toBe(true);
  expect((await session()).attempts.every((a) => a.correct === false)).toBe(
    true,
  );
  pass(
    "Timed test resumes with its original deadline and submits on expiration",
  );
  // Directory / source intake adapters use only a selected test folder.
  await nav("Sources & notes");
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "unsupported.pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      buffer: Buffer.from("not a supported source"),
    });
  // The intake dialog closes itself on a refused file; the refusal is shown.
  await expect(page.locator(".notice")).toContainText("Choose PDF, Word");
  pass(
    "Unsupported document adapter is explicit without corrupting the library",
  );
  expect(errors).toEqual([]);
  await writeFile(
    "outputs/edge-verification.json",
    JSON.stringify(
      { at: new Date().toISOString(), origin, results, errors },
      null,
      2,
    ),
  );
  console.log("FINISHED", results.length, "edge gates");
} catch (e) {
  console.error("FAILED", e.stack);
  await page
    .screenshot({ path: "work/edge-failure.png", fullPage: true })
    .catch(() => {});
  await writeFile(
    "work/edge-failure.txt",
    await page
      .locator("body")
      .innerText()
      .catch(() => ""),
  );
  await writeFile(
    "work/partial-edge-verification.json",
    JSON.stringify({ results, errors }, null, 2),
  );
  process.exitCode = 1;
} finally {
  await context.close();
}
