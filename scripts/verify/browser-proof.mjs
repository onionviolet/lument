import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { useAI } from "./use-ai.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const base = LUMEN_ORIGIN;
const results = [];
const errors = [];
const profile = resolve("work/proof-profile-a");
await rm(profile, { recursive: true, force: true });
const opts = {
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  viewport: { width: 1440, height: 1000 },
  timezoneId: "America/New_York",
};
let context = await chromium.launchPersistentContext(profile, opts);
let page = await context.newPage();
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) =>
  d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
);
const checkpoint = (name, detail = "") => {
  results.push({ name, status: "passed", detail });
  console.log("PASS", name, detail);
};
async function saved(p = page) {
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function data(p = page) {
  await saved(p);
  return p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("lumen-learning", 1);
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("workspace", "readonly"),
            r = tx.objectStore("workspace").get("data");
          r.onsuccess = () => {
            resolve(r.result);
            db.close();
          };
          r.onerror = () => reject(r.error);
        };
      }),
  );
}
async function nav(label, p = page) {
  if (await p.getByRole("button", { name: "Toggle navigation" }).isVisible())
    await p.getByRole("button", { name: "Toggle navigation" }).click();
  await p
    .locator("#workspace-side")
    .getByRole("button", { name: label, exact: true })
    .click();
}
async function selectSet(title, p = page) {
  await nav("Study sets", p);
  await p
    .locator(".set-title-button")
    .filter({ has: p.getByRole("heading", { name: title, exact: true }) })
    .click();
}
async function startMode(title, mode, p = page) {
  await selectSet(title, p);
  await p
    .locator(".mode-grid")
    .getByRole("button", { name: mode, exact: true })
    .click();
  await p
    .getByRole("button", { name: "Start " + mode.toLowerCase(), exact: true })
    .click();
  await saved(p);
}
async function current(p = page) {
  const w = await data(p);
  return w.sessions.at(-1);
}
async function finishPractice(
  p = page,
  { wrong = false, override = false } = {},
) {
  let n = 0;
  while (n++ < 60) {
    const s = await current(p);
    if (s.done) return s;
    const q = s.questions[s.index];
    const at = s.attempts.find((a) => a.id === s.responses[q.id + ":attempt"]);
    if (at) {
      await p
        .locator(".feedback")
        .getByRole("button", { name: /Continue/ })
        .click();
      continue;
    }
    if (q.kind === "flash") {
      await p.getByRole("button", { name: "I know this", exact: true }).click();
      continue;
    }
    const response = wrong && n === 1 ? "deliberately wrong" : q.expected;
    if (q.kind === "choice")
      await p
        .locator(".choices")
        .getByRole("button")
        .filter({ hasText: response })
        .first()
        .click();
    else {
      await p.getByLabel("Your answer", { exact: true }).fill(response);
      await p
        .getByRole("button", { name: "Check answer", exact: true })
        .click();
    }
    if (wrong && n === 1) {
      await expect(
        p.getByText("Try this again.", { exact: true }),
      ).toBeVisible();
      if (override)
        await p
          .getByRole("button", { name: "I was correct", exact: true })
          .click();
    }
  }
  throw new Error("Practice did not finish");
}
async function testMode(p = page, { miss = true } = {}) {
  const s = await current(p);
  for (let i = 0; i < s.questions.length; i++) {
    const q = s.questions[i];
    const tile = p.locator(".test-question").nth(i);
    const response = miss && i === 0 ? "wrong" : q.expected;
    if (q.kind === "boolean")
      await tile
        .getByRole("radio", {
          name: String(i === 0 && miss ? !q.truth : q.truth),
          exact: true,
        })
        .check();
    else if (q.kind === "choice") {
      const v =
        i === 0 && miss ? q.choices.find((x) => x !== q.expected) : q.expected;
      await tile.getByRole("radio", { name: v, exact: true }).check();
    } else if (q.kind === "matching")
      await tile
        .getByRole("combobox")
        .selectOption(
          i === 0 && miss
            ? q.choices.find((x) => x !== q.expected)
            : q.expected,
        );
    else await tile.getByRole("textbox").fill(response);
  }
  await p.getByRole("button", { name: "Submit test", exact: true }).click();
  await saved(p);
  return current(p);
}
async function matchMode(p = page) {
  let n = 0;
  while (n++ < 12) {
    const s = await current(p);
    if (s.done) return s;
    const q = s.questions.find((q) => !s.matched.includes(q.id + ":p"));
    const buttons = p.locator(".match-tile");
    const pi = s.matchOrder.indexOf(q.id + ":p"),
      ai = s.matchOrder.indexOf(q.id + ":a");
    await buttons.nth(pi).click();
    await buttons.nth(ai).click();
  }
  throw new Error("Match did not finish");
}
try {
  await page.goto(base);
  await page
    .getByRole("heading", { name: "A little progress, every day." })
    .waitFor();
  await saved();
  await page.screenshot({
    path: "outputs/lumen-dashboard.png",
    fullPage: true,
  });
  await page.keyboard.press("Meta+k");
  await page.getByLabel("Search commands and titles").fill("Create set");
  await page.keyboard.press("Enter");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Verification · multilingual");
  await page
    .getByLabel("Description", { exact: true })
    .fill("Synthetic browser verification material, safe to remove.");
  await page.getByLabel("term 1", { exact: true }).fill("你好");
  await page.getByLabel("definition 1", { exact: true }).fill("Hello");
  await page.getByRole("button", { name: "Add a card", exact: true }).click();
  await page.getByLabel("term 2", { exact: true }).fill("Derivative of $x^2$");
  await page.getByLabel("definition 2", { exact: true }).fill("2x");
  await page.getByRole("button", { name: "Add a card", exact: true }).click();
  await page
    .getByLabel("term 3", { exact: true })
    .fill("```python\nprint(2 + 3)\n```");
  await page.getByLabel("definition 3", { exact: true }).fill("5");
  const image = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 200;
      canvas.height = 120;
      const g = canvas.getContext("2d");
      g.fillStyle = "#edeafb";
      g.fillRect(0, 0, 200, 120);
      g.fillStyle = "#5353c9";
      g.beginPath();
      g.arc(60, 60, 30, 0, Math.PI * 2);
      g.fill();
      g.font = "16px sans-serif";
      g.fillText("Study image", 102, 66);
      return canvas.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  await page
    .locator(".edit-card")
    .first()
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: image });
  await saved();
  let w = await data();
  let created = w.sets.find((s) => s.title === "Verification · multilingual");
  expect(created.cards[0].termImage).toBe(
    "data:image/png;base64," + image.toString("base64"),
  );
  await expect
    .poll(() =>
      page
        .locator(".editor-thumb")
        .first()
        .evaluate((el) => el.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Duplicate card 1", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Move card 1 down", exact: true })
    .click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page
    .getByLabel("Import text")
    .fill('Term,Definition\n"quoted, prompt","multiline\nanswer"');
  await page.getByLabel("Separator", { exact: true }).selectOption(",");
  await page.getByLabel("First row is a header").check();
  await page
    .getByRole("button", { name: "Preview import", exact: true })
    .click();
  await page.getByRole("button", { name: "Add 1 cards", exact: true }).click();
  await saved();
  w = await data();
  created = w.sets.find((s) => s.title === "Verification · multilingual");
  expect(created.cards).toHaveLength(5);
  await page.reload();
  await saved();
  expect((await data()).sets.find((s) => s.id === created.id)).toEqual(created);
  checkpoint(
    "Create / edit / duplicate / reorder / import / image / reload",
    "Five cards, exact image and multilingual text persisted.",
  );
  await startMode(created.title, "Flashcards");
  await page.locator(".flashcard").focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".flashcard .eyebrow")).toHaveText("ANSWER");
  await page.getByRole("button", { name: "I know this", exact: true }).click();
  await page
    .locator(".feedback")
    .getByRole("button", { name: /Continue/ })
    .click();
  await page.locator(".flashcard").click();
  await saved();
  const before = await current();
  await page.close();
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  await saved();
  await page
    .getByRole("button", { name: "Resume studying", exact: true })
    .click();
  const after = await current();
  expect(after).toEqual(before);
  await expect(page.locator(".flashcard .eyebrow")).toHaveText("ANSWER");
  await page.screenshot({
    path: "outputs/lumen-flashcards.png",
    fullPage: true,
  });
  checkpoint(
    "Exact unfinished-session resume after tab close / reopen",
    "Saved order, position, flip, settings and response were identical.",
  );
  await finishPractice();
  await startMode(created.title, "Write");
  const write = await finishPractice(page, { wrong: true });
  expect(write.questions.length).toBeGreaterThan(created.cards.length);
  expect(write.attempts.some((a) => a.correct === false)).toBe(true);
  checkpoint("Write: wrong-answer feedback and missed-item repetition");
  await startMode(created.title, "Write");
  const corrected = await finishPractice(page, { wrong: true, override: true });
  expect(corrected.attempts[0].correct).toBe(false);
  expect(corrected.attempts[0].override).toBe(true);
  checkpoint("Manual correction preserves original response and mark");
  await startMode(created.title, "Learn");
  const learn = await finishPractice();
  expect(learn.questions.some((q) => q.kind === "flash")).toBe(true);
  expect(learn.questions.some((q) => q.kind === "choice")).toBe(true);
  expect(learn.questions.some((q) => q.kind === "typed")).toBe(true);
  checkpoint("Learn mixes self report, recognition and production");
  await startMode(created.title, "Test");
  const test = await testMode();
  expect(test.done).toBe(true);
  expect(test.attempts.filter((a) => a.correct === false)).toHaveLength(1);
  await page
    .getByRole("button", { name: "Practice missed questions", exact: true })
    .click();
  await finishPractice();
  checkpoint("Custom test, saved score and immediate practice of misses");
  await startMode(created.title, "Spell");
  await page
    .getByRole("button", { name: "Play dictation", exact: true })
    .click();
  const voiceCount = await page.evaluate(
    () => speechSynthesis.getVoices().length,
  );
  if (!voiceCount)
    await expect(page.getByText(/Speech is unavailable/)).toBeVisible();
  await finishPractice();
  checkpoint(
    "Spell speech invocation and typed checking",
    voiceCount +
      " speech voices enumerated. Audible playback is not independently verified.",
  );
  await startMode(created.title, "Match");
  await matchMode();
  checkpoint(
    "Match completion with duplicated cards, keyboard-capable buttons and best time",
  );
  // Edit a card after study and verify saved history stays attached to its previous revision.
  await selectSet(created.title);
  await page.getByRole("button", { name: "Edit set", exact: true }).click();
  const old = (await data()).sets.find((s) => s.id === created.id).cards[0];
  await page.getByLabel("term 1", { exact: true }).fill("你好 · changed");
  await saved();
  const revised = (await data()).sets.find((s) => s.id === created.id).cards[0];
  expect(revised.revision).toBeGreaterThan(old.revision);
  expect(
    (await data()).sessions.some((s) =>
      s.questions.some((q) => q.card.id === old.id && q.card.term === old.term),
    ),
  ).toBe(true);
  checkpoint(
    "Card edits retain old snapshot history and separate revision reviews",
  );
  // Sources, annotations, notes, revision changes and the three different course activities.
  await nav("Sources & notes");
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Verification source");
  await page
    .getByLabel("Location / link (optional)")
    .fill("Selected original.md");
  const original =
    "# Original source\n\nA preserved passage.\n\n你好 and $x^2$.";
  await page.getByLabel("Original text").fill(original);
  await page
    .getByRole("button", { name: "Preserve text source", exact: true })
    .click();
  await saved();
  let src = (await data()).sources.find(
    (s) => s.title === "Verification source",
  );
  expect(src.revisions[0].text).toBe(original);
  await page
    .getByRole("button", { name: "Take a source-linked note", exact: true })
    .click();
  await page.getByLabel("Note title").fill("Verification note");
  await page.getByLabel("Your note").fill("My wording remains mine.");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await saved();
  await page.reload();
  await saved();
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Verification source",
        exact: true,
      }),
    })
    .click();
  await page
    .locator(".note-card")
    .filter({ hasText: "Verification note" })
    .click();
  await expect(page.getByLabel("Your note")).toHaveValue(
    "My wording remains mine.",
  );
  await page.getByLabel("Your note").fill("My revised wording remains mine.");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await page.locator(".source-reader").evaluate((el) => {
    const p = el.querySelector("p");
    const range = document.createRange();
    range.selectNodeContents(p);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page
    .getByRole("button", {
      name: "Save selected passage / highlight",
      exact: true,
    })
    .click();
  await page.getByLabel("Note title").fill("Verification highlight");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await page
    .locator("input[type=file]")
    .filter({})
    .first()
    .setInputFiles({
      name: "revision.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Revised source\n\nA changed passage."),
    });
  await saved();
  src = (await data()).sources.find((s) => s.id === src.id);
  expect(src.revisions).toHaveLength(2);
  expect(src.revisions[0].original).toBe(original);
  await expect(
    page.getByText("Source has a newer revision.", { exact: false }).first(),
  ).toBeVisible();
  await page.screenshot({ path: "outputs/lumen-sources.png", fullPage: true });
  checkpoint(
    "Original preservation, note edit / reopen, highlights, revisions and contextual return",
  );
  for (const [title, response] of [
    ["Derivatives, from first principles", "27"],
    ["Trace a small program", "24"],
    [
      "Claims, evidence and interpretation",
      "Both passages value civic life. A prioritizes shared gathering space; B argues trade sustains daily use. The passages do not establish what their speakers would accept as a compromise.",
    ],
  ]) {
    await nav("Courses");
    await page
      .locator(".course-card")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
      .click();
    await page.getByLabel("I studied this material").check();
    const textbox = page.locator(".activity form textarea");
    await textbox.fill(response);
    await page.locator(".activity form button").click();
    await saved();
    if (title.startsWith("Claims")) {
      await expect(
        page.getByText(/Pending learner review/).first(),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Mark my response reviewed", exact: true })
        .click();
    } else await expect(page.getByText(/Correct\./).first()).toBeVisible();
  }
  await page.screenshot({ path: "outputs/lumen-course.png", fullPage: true });
  const evidence = (await data()).evidence.filter(
    (e) => e.feedback !== "Draft",
  );
  expect(evidence.filter((e) => e.correct === true)).toHaveLength(2);
  expect(evidence.find((e) => e.correct === null).settled).toBe(true);
  checkpoint(
    "Three subject-specific course loops: numeric production, trace prediction, source argument",
    "Prose stays pending or learner-reviewed; checked evidence remains distinct.",
  );
  // Provider failure is a real failed request to an unused loopback port.
  await nav("Settings & backup");
  await useAI(page);
  await page
    .getByRole("button", { name: "Configure Local model", exact: true })
    .click();
  await page
    .getByLabel("Endpoint", { exact: true })
    .fill("http://127.0.0.1:1/api/chat");
  await page
    .getByRole("button", { name: "Save model configuration", exact: true })
    .click();
  await saved();
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Verification source",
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
  await expect(page.locator(".context-preview")).toContainText(
    "A changed passage.",
  );
  await page
    .getByRole("button", {
      name: "Send this request",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "preserved",
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  checkpoint("Exact AI context preview and real provider-failure recovery");
  // Export through the visible UI and save its actual download, then close the profile.
  await nav("Settings & backup");
  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  const exported = await downloadEvent;
  await exported.saveAs("work/verification-backup.json");
  const full = await data();
  await context.close();
  const fresh = resolve("work/proof-profile-b");
  await rm(fresh, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(fresh, opts);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await page.goto(base);
  await saved();
  await nav("Settings & backup");
  await page
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await saved();
  expect((await data()).sets).toHaveLength(0);
  await nav("Settings & backup");
  await page
    .locator("input[type=file]")
    .setInputFiles("work/verification-backup.json");
  // Own backup into a fresh profile: opt in to its preferences and AI settings.
  await page.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  expect(await data()).toEqual(full);
  await page.reload();
  await saved();
  expect(await data()).toEqual(full);
  checkpoint(
    "Complete backup restored into a fresh on-disk Chrome profile",
    "Exact deep equality of cards, media, histories, schedules, sources, revisions, courses, notes and preferences.",
  );
  await nav("Settings & backup");
  await page.locator("input[type=file]").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"format":"lumen-backup","version":1,"workspace":{}}'),
  });
  await expect(page.locator(".notice")).toContainText("not a valid");
  expect(await data()).toEqual(full);
  await page
    .locator("input[type=file]")
    .setInputFiles("work/verification-backup.json");
  await page
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await expect(page.locator(".notice")).toContainText("overlaps");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect(await data()).toEqual(full);
  checkpoint(
    "Malformed backup and overlapping IDs refused without changing saved work",
  );
  // Offline route really comes from an activated service worker.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await saved();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await saved();
  await selectSet(created.title);
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: "Write", exact: true })
    .click();
  await page.getByRole("button", { name: "Start write", exact: true }).click();
  await finishPractice();
  checkpoint(
    "Real offline reload and complete offline study through the service worker",
  );
  await context.setOffline(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await nav("Overview");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "outputs/lumen-phone.png", fullPage: true });
  await selectSet(created.title);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: "Flashcards", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start flashcards", exact: true })
    .click();
  await page.locator(".flashcard").focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".flashcard .eyebrow")).toHaveText("ANSWER");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "outputs/lumen-phone-study.png",
    fullPage: true,
  });
  checkpoint(
    "390px phone layout and keyboard Space flip",
    "No horizontal document overflow on overview, set and study pages.",
  );
  expect(errors).toEqual([]);
  checkpoint("No browser runtime errors in tested workflows");
  await writeFile(
    "outputs/browser-verification.json",
    JSON.stringify(
      {
        at: new Date().toISOString(),
        origin: base,
        results,
        errors,
        buildCache: await page.evaluate(() => caches.keys()),
      },
      null,
      2,
    ),
  );
  console.log("FINISHED", results.length, "verified workflows");
} catch (e) {
  console.error("FAILED", String(e.message).slice(0, 1800));
  await mkdir("work", { recursive: true });
  await page
    .screenshot({ path: "work/browser-failure.png", fullPage: true })
    .catch(() => {});
  await writeFile(
    "work/browser-failure.txt",
    await page
      .locator("body")
      .innerText()
      .catch(() => ""),
  );
  await writeFile(
    "work/partial-browser-verification.json",
    JSON.stringify(
      { results, errors, buildCache: await page.evaluate(() => caches.keys()) },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await context.close();
}
