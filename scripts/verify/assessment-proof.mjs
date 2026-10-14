import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const results = [],
  errors = [],
  requests = [];
let providerFailure = false;
const sourceText =
  "Original synthetic color passage. Blue and green are cool colors. Red is warm. This is an engineering fixture, not clinical material.";
const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", LUMEN_ORIGIN);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  let body = "";
  for await (const part of req) body += part;
  const payload = JSON.parse(body);
  requests.push(payload);
  if (providerFailure) {
    res.writeHead(503);
    return res.end("{}");
  }
  const { context } = JSON.parse(payload.messages[1].content);
  const s = context.find((c) => c.kind === "source");
  const content = JSON.stringify({
    title: "Fixture generated collection",
    items: [
      {
        prompt: "Generated: which color is warm?",
        format: "single-choice",
        options: [
          {
            id: "a",
            text: "Red",
            rationale: "Selected source calls red warm.",
          },
          {
            id: "b",
            text: "Blue",
            rationale: "Selected source calls blue cool.",
          },
        ],
        key: ["a"],
        rule: "exact-set-v1",
        explanation: "The selected source calls red warm.",
        hints: ["Locate warm."],
        sourceId: s.id,
      },
    ],
  });
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});
await new Promise((r) => server.listen(11437, "127.0.0.1", r));
await mkdir("work", { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const opts = {
  acceptDownloads: true,
  viewport: { width: 1440, height: 1000 },
  timezoneId: "America/New_York",
};
const ctx = await browser.newContext(opts);
let page = await ctx.newPage();
page.setDefaultTimeout(10000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) =>
  d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
);
const record = (name, detail) => {
  results.push({ name, status: "passed", detail });
  console.log("PASS", name);
};
async function saved(p = page) {
  await p.waitForTimeout(350);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function data(p = page) {
  await saved(p);
  return p.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open("lumen-learning", 1);
        r.onsuccess = () => {
          const db = r.result;
          const get = db
            .transaction("workspace")
            .objectStore("workspace")
            .get("data");
          get.onsuccess = () => {
            resolve(get.result);
            db.close();
          };
        };
      }),
  );
}
async function nav(label, p = page) {
  const toggle = p.getByRole("button", { name: "Toggle navigation" });
  if (await toggle.isVisible()) await toggle.click();
  await p
    .locator(".sidebar")
    .getByRole("button", { name: label, exact: true })
    .click();
}
async function chooseCollection(title = "Authored signals") {
  await nav("Question collections");
  await page
    .getByRole("button")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .click();
}
async function fillItem(tile, prompt, multi = false) {
  await tile.getByLabel("Question prompt", { exact: true }).fill(prompt);
  if (multi) {
    await tile
      .getByLabel("Question format", { exact: true })
      .selectOption("multiple-response");
    await tile.getByRole("button", { name: "Add option", exact: true }).click();
  }
  await tile.getByLabel("Option text 1", { exact: true }).fill("Red");
  await tile.getByLabel("Option text 2", { exact: true }).fill("Blue");
  await tile
    .getByLabel("Option rationale 1", { exact: true })
    .fill("Red is warm in the passage.");
  await tile
    .getByLabel("Option rationale 2", { exact: true })
    .fill("Blue is cool in the passage.");
  if (multi) {
    await tile.getByLabel("Option text 3", { exact: true }).fill("Green");
    await tile
      .getByLabel("Option rationale 3", { exact: true })
      .fill("Green is cool in the passage.");
    await tile.getByLabel("Key option 2", { exact: true }).check();
    await tile.getByLabel("Key option 3", { exact: true }).check();
  } else await tile.getByLabel("Key option 1", { exact: true }).check();
  await tile
    .getByLabel("Explanation", { exact: true })
    .fill(
      multi
        ? "Blue and green are cool in the passage."
        : "The passage says red is warm.",
    );
  await tile
    .getByLabel("Hints (one per line)", { exact: true })
    .fill("Find the adjective in the passage.");
}
try {
  await page.goto(`${LUMEN_ORIGIN}/`);
  await saved();
  await nav("Sources & notes");
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "synthetic-signals.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(sourceText),
    });
  await saved();
  const imported = (await data()).sources.at(-1);
  expect(imported.revisions[0].text).toBe(sourceText);
  await page
    .getByRole("button", { name: "Create questions from passage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Author questions from passage", exact: true })
    .click();
  await page
    .getByLabel("Collection title", { exact: true })
    .fill("Authored signals");
  await fillItem(
    page
      .locator("article.panel")
      .filter({ has: page.getByRole("heading", { name: /Item 1/ }) }),
    "Which listed color is warm?",
  );
  await page.getByRole("button", { name: "Add question", exact: true }).click();
  await fillItem(
    page
      .locator("article.panel")
      .filter({ has: page.getByRole("heading", { name: /Item 2/ }) }),
    "Which listed colors are cool?",
    true,
  );
  await page
    .getByRole("button", { name: "Save reviewed collection", exact: true })
    .click();
  await saved();
  let w = await data();
  let c = w.questionCollections[0];
  expect(c.items.map((q) => q.key.length)).toEqual([1, 2]);
  expect(
    c.items.every(
      (q) =>
        q.source.revision === imported.current &&
        q.source.excerpt === sourceText,
    ),
  ).toBe(true);
  const initial = structuredClone(c);
  await page.reload();
  await chooseCollection();
  await page
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  const first = page
    .locator("article.panel")
    .filter({ has: page.getByRole("heading", { name: /Item 1/ }) });
  await first
    .getByRole("button", { name: "Move option 2 up", exact: true })
    .click();
  await first.getByLabel("Option text 2", { exact: true }).fill(" Blue ");
  await page
    .getByRole("button", { name: "Save reviewed collection", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("distinct");
  expect((await data()).questionCollections[0]).toEqual(initial);
  await first.getByLabel("Option text 2", { exact: true }).fill("Red");
  await page
    .getByRole("button", { name: "Save reviewed collection", exact: true })
    .click();
  await saved();
  c = (await data()).questionCollections[0];
  expect(c.items[0].options[0].id).toBe(initial.items[0].options[1].id);
  expect(c.items[0].key).toEqual(initial.items[0].key);
  record(
    "G1 manual import/author/edit/reopen, stable option keys and invalid save atomicity",
    { sourceRevision: imported.current, itemIds: c.items.map((q) => q.id) },
  );
  await page
    .getByRole("button", { name: "Start practice (2)", exact: true })
    .click();
  const tiles = page.locator(".assessment-question");
  await tiles.nth(0).getByRole("radio", { name: "Blue", exact: true }).check();
  await tiles
    .nth(0)
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await tiles
    .nth(0)
    .getByRole("button", { name: "Show hint", exact: true })
    .click();
  await tiles.nth(0).getByRole("radio", { name: "Red", exact: true }).check();
  await tiles
    .nth(0)
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await tiles
    .nth(1)
    .getByRole("button", { name: "Reveal answer", exact: true })
    .click();
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Blue", exact: true })
    .check();
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Green", exact: true })
    .check();
  await tiles
    .nth(1)
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await saved();
  w = await data();
  expect(w.questionAttempts.map((a) => [a.correct, a.assistance])).toEqual([
    [false, "none"],
    [true, "assisted"],
    [true, "revealed"],
  ]);
  expect(w.questionAttempts[0].response).not.toEqual(
    w.questionAttempts[1].response,
  );
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to collections", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start test (2)", exact: true })
    .click();
  await tiles.nth(0).getByRole("radio", { name: "Red", exact: true }).check();
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Blue", exact: true })
    .check();
  await saved();
  const unfinished = (await data()).assessmentRuns.at(-1);
  await page.reload();
  await saved();
  expect((await data()).assessmentRuns.at(-1).responses).toEqual(
    unfinished.responses,
  );
  await expect(
    page.getByRole("heading", { name: "Correct key", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Blue is cool in the passage.", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("#workspace-search")).toBeDisabled();
  await nav("Learning studio");
  await expect(
    page.getByRole("heading", { name: "Learning studio", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".notice")).toContainText("Submit the active test");
  await page.getByRole("button", { name: "Submit test", exact: true }).click();
  await saved();
  w = await data();
  const settled = structuredClone(w.assessmentRuns.at(-1));
  const raw = structuredClone(w.questionAttempts);
  expect(settled).toMatchObject({ score: 1, denominator: 2 });
  await expect(
    page.getByRole("heading", { name: "Raw score: 1 / 2", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Practice Missed", exact: true })
    .click();
  await saved();
  expect((await data()).assessmentRuns.at(-1).items.map((q) => q.id)).toEqual([
    c.items[1].id,
  ]);
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to collections", exact: true })
    .click();
  record(
    "G2 wrong/hint/retry/reveal, deferred test reload/tutor guard, score and exact Practice Missed",
    {
      rawAttempts: raw.map((a) => ({
        id: a.id,
        correct: a.correct,
        assistance: a.assistance,
      })),
      testId: settled.id,
    },
  );
  // Edit current key; snapshots and result must not move.
  await page
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  await first.getByLabel("Key option 1", { exact: true }).check();
  await page
    .getByRole("button", { name: "Save reviewed collection", exact: true })
    .click();
  await saved();
  w = await data();
  expect(w.questionAttempts).toEqual(raw);
  expect(w.assessmentRuns.find((r) => r.id === settled.id)).toEqual(settled);
  await expect(
    page.getByText("Learning demand changed; prior streak does not apply.", {
      exact: true,
    }),
  ).toBeVisible();
  // Provenance-only revision edit using actual source reimport.
  await nav("Sources & notes");
  await page
    .locator(".source-card")
    .filter({ hasText: "synthetic-signals" })
    .click();
  await page.getByLabel("Add file revision").setInputFiles({
    name: "synthetic-signals-r2.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(sourceText),
  });
  await saved();
  const r2 = (await data()).sources.find((s) => s.id === imported.id).current;
  await chooseCollection();
  await page
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  await first.getByLabel("Source revision", { exact: true }).selectOption(r2);
  await first
    .getByLabel("Exact source passage", { exact: true })
    .fill(sourceText);
  await page
    .getByRole("button", { name: "Save reviewed collection", exact: true })
    .click();
  await saved();
  expect((await data()).questionAttempts).toEqual(raw);
  // Existing harness clock equivalent: browser clock advance, no learner-store surgery.
  await page.clock.install({ time: Date.now() + 26 * 3600000 });
  await page.reload();
  await chooseCollection();
  await expect(
    page.getByRole("button", { name: "Practice Due", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByText(
      /Assisted or revealed response|Missed response; short return/,
    ),
  ).toBeVisible();
  record(
    "G3 substantive edit preserves old score/snapshots, provenance-only correction and next-day due",
    {
      newSourceRevision: r2,
      oldTestSnapshot: settled.items.map((q) => ({
        id: q.id,
        revision: q.revision,
        key: q.key,
        source: q.source.revision,
      })),
    },
  );
  // Keyboard-only answering of both types.
  await page
    .getByRole("button", { name: "Start test (2)", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await tiles.nth(0).getByRole("radio", { name: "Blue", exact: true }).focus();
  await page.keyboard.press("Space");
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Blue", exact: true })
    .focus();
  await page.keyboard.press("Space");
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Green", exact: true })
    .focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Submit test", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Raw score: 2 / 2", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to collections", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Start practice (2)", exact: true })
    .click();
  await tiles.nth(0).getByRole("radio", { name: "Blue", exact: true }).check();
  await tiles
    .nth(0)
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Blue", exact: true })
    .check();
  await tiles
    .nth(1)
    .getByRole("checkbox", { name: "Green", exact: true })
    .check();
  await tiles
    .nth(1)
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "outputs/lumen-assessment-phone.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Finish practice", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back to collections", exact: true })
    .click();
  await page.setViewportSize(opts.viewport);
  record("G2 keyboard responses and 390px touch controls, both formats", {
    humanAccessibility: "not claimed",
  });
  // Optional fixture provider via existing settings, not a paid or actual model.
  await nav("Settings & backup");
  await page.getByLabel("Enable AI assistance").check();
  await page
    .getByRole("button", { name: "Configure Local model", exact: true })
    .click();
  await page
    .getByLabel("Name", { exact: true })
    .fill("Assessment engineering fixture");
  await page.getByLabel("Model identifier").fill("fixture");
  await page.getByLabel("Protocol").selectOption("openai");
  await page
    .getByLabel("Endpoint", { exact: true })
    .fill("http://127.0.0.1:11437/v1/chat/completions");
  await page.getByLabel("structured", { exact: true }).check();
  await page.getByRole("button", { name: "Save model configuration" }).click();
  await saved();
  await nav("Learning studio");
  await page.getByLabel("Search your saved material").fill("synthetic color");
  await page
    .getByRole("button", { name: "Include this passage" })
    .first()
    .click();
  await page
    .getByLabel("Learning action", { exact: true })
    .selectOption("assessment");
  await page.getByLabel("Generation count", { exact: true }).fill("1");
  await page
    .getByLabel("Generated formats", { exact: true })
    .selectOption("single-choice");
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  const preview = page.getByRole("dialog");
  const exact = JSON.parse(await preview.locator("pre").innerText());
  expect(JSON.parse(exact.messages[1].content).request).toContain("Generate 1");
  await preview
    .getByRole("button", { name: "Send this request", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByLabel("Editable draft"),
  ).toBeVisible();
  expect(requests.at(-1)).toEqual(exact);
  const artDialog = page.getByRole("dialog");
  await artDialog
    .getByLabel("Option rationale 2", { exact: true })
    .fill("Edited rationale: blue is described as cool.");
  await artDialog.getByLabel("Key option 2", { exact: true }).check();
  await artDialog.getByLabel("Key option 1", { exact: true }).check();
  await artDialog
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await saved();
  const beforeAccept = (await data()).questionAttempts.length;
  await artDialog
    .getByRole("button", { name: "Accept into workspace", exact: true })
    .click();
  await saved();
  w = await data();
  expect(w.questionAttempts).toHaveLength(beforeAccept);
  const generated = w.questionCollections.at(-1);
  expect(generated.items[0].options[1].rationale).toContain("Edited rationale");
  expect(generated.items[0].artifactId).toBe(w.artifacts.at(-1).id);
  await artDialog
    .getByRole("button", {
      name: "Open accepted question collection",
      exact: true,
    })
    .click();
  await saved();
  record(
    "G1 fixture preview/draft/key/rationale editing/review/accept into same objects",
    {
      provider: "deterministic HTTP fixture, not a model",
      zeroNewAttempts: true,
      collectionId: generated.id,
      request: exact,
    },
  );
  // Failed provider call preserves accepted collection and durable artifact.
  await nav("Learning studio");
  await page.getByLabel("Search your saved material").fill("synthetic color");
  await page
    .getByRole("button", { name: "Include this passage" })
    .first()
    .click();
  await page
    .getByLabel("Learning action", { exact: true })
    .selectOption("assessment");
  const beforeFail = await data();
  providerFailure = true;
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send this request", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "preserved",
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  providerFailure = false;
  expect((await data()).questionCollections).toEqual(
    beforeFail.questionCollections,
  );
  expect((await data()).artifacts).toEqual(beforeFail.artifacts);
  record("G1 provider failure preserves reviewed and accepted work", {
    status: 503,
  });
  // Keep an unfinished practice with responses for full restoration/offline.
  await chooseCollection();
  await page
    .getByRole("button", { name: "Start practice (2)", exact: true })
    .click();
  await tiles.nth(0).getByRole("radio", { name: "Blue", exact: true }).check();
  await saved();
  await nav("Settings & backup");
  await page.getByLabel("Enable AI assistance").uncheck();
  await saved();
  const full = await data();
  const dl = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download complete backup", exact: true })
    .click();
  await (await dl).saveAs("work/assessment-proof-backup.json");
  const fresh = await browser.newContext(opts);
  const p2 = await fresh.newPage();
  p2.setDefaultTimeout(10000);
  p2.on("pageerror", (e) => errors.push(e.message));
  p2.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("CLEAR") : d.accept(),
  );
  await p2.goto(`${LUMEN_ORIGIN}/`);
  await saved(p2);
  await nav("Settings & backup", p2);
  await p2
    .getByRole("button", { name: "Clear local data", exact: true })
    .click();
  await saved(p2);
  await nav("Settings & backup", p2);
  await p2
    .locator("input[type=file]")
    .setInputFiles("work/assessment-proof-backup.json");
  await p2.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await p2
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved(p2);
  expect(await data(p2)).toEqual(full);
  await p2.reload();
  expect(await data(p2)).toEqual(full);
  record(
    "G4 actual backup download and exact restoration into fresh isolated store",
    {
      equality:
        "all old/new records, responses, snapshots, assistance, drafts, source revisions and schedules",
    },
  );
  await nav("Settings & backup", p2);
  const corrupt = JSON.parse(
    await readFile("work/assessment-proof-backup.json", "utf8"),
  );
  corrupt.workspace.questionAttempts[0].snapshot.key = ["absent"];
  await p2.locator("input[type=file]").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(corrupt)),
  });
  await expect(p2.locator(".notice")).toContainText("not a valid");
  expect(await data(p2)).toEqual(full);
  record("G4 malformed nested assessment backup preserves prior store");
  // Concurrent generation conflict while authoring draft remains exportable.
  const losing = await fresh.newPage();
  losing.on("dialog", (d) => d.accept());
  await losing.goto(`${LUMEN_ORIGIN}/`);
  await saved(losing);
  await nav("Question collections", losing);
  await losing
    .getByRole("button")
    .filter({
      has: losing.getByRole("heading", {
        name: "Authored signals",
        exact: true,
      }),
    })
    .click();
  await losing
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  await saved(losing);
  await p2.reload();
  await saved(p2);
  await nav("Settings & backup", p2);
  await p2.getByLabel("Daily checked-response goal").fill("17");
  await saved(p2);
  const winner = await data(p2);
  await losing
    .getByLabel("Collection title", { exact: true })
    .fill("Unsaved conflict title");
  await expect(losing.locator(".save-bar")).toContainText("draft kept");
  expect(await data(p2)).toEqual(winner);
  const exportDraft = losing.waitForEvent("download");
  await losing
    .getByRole("button", { name: "Export authoring draft", exact: true })
    .click();
  const dd = await exportDraft;
  expect(JSON.parse(await readFile(await dd.path(), "utf8")).title).toBe(
    "Unsaved conflict title",
  );
  await losing.close();
  record(
    "G4 save conflict refuses overwrite and retains actual exportable authoring draft",
  );
  // Real production offline gate. Run with preview build, not dev.
  const packaged = await p2.evaluate(
    () => !!document.querySelector('script[src*="/assets/"]'),
  );
  if (packaged) {
    await p2.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await p2.reload();
    await saved(p2);
    expect(await p2.evaluate(() => !!navigator.serviceWorker.controller)).toBe(
      true,
    );
    await fresh.setOffline(true);
    await p2.reload();
    await nav("Question collections", p2);
    const unfinishedRun = winner.assessmentRuns
      .filter((r) => r.submitted === undefined && r.mode === "practice")
      .at(-1);
    await p2
      .getByRole("button", {
        name: `${unfinishedRun.title} · practice · Resume unfinished`,
        exact: true,
      })
      .click();
    await expect(
      p2
        .locator(".assessment-question")
        .nth(0)
        .getByRole("radio", { name: "Blue", exact: true }),
    ).toBeChecked();
    await p2
      .locator(".assessment-question")
      .nth(0)
      .getByRole("button", { name: "Check response", exact: true })
      .click();
    await p2
      .getByRole("button", { name: "Finish practice", exact: true })
      .click();
    await saved(p2);
    record(
      "G4 production service-worker offline reload and resumed run completed with AI disabled",
    );
  } else
    record(
      "development-only checkpoint",
      "Packaged offline gate remains pending until production preview run.",
    );
  await page.screenshot({
    path: "outputs/lumen-assessment-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  record("No browser runtime errors");
  await fresh.close();
} catch (e) {
  results.push({ name: "failure", status: "failed", detail: e.stack });
  console.error(e);
  await page.screenshot({
    path: "outputs/assessment-failure.png",
    fullPage: true,
  });
  process.exitCode = 1;
} finally {
  await writeFile(
    "outputs/assessment-verification.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        results,
        errors,
        limits: [
          "Synthetic material only",
          "Fixture is not model quality",
          "Human EMT quality and accessibility unaccepted",
        ],
      },
      null,
      2,
    ),
  );
  await browser.close();
  await new Promise((r) => server.close(r));
}
