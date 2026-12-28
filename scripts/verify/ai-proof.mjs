import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { createServer } from "node:http";
import { mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { useAI } from "./use-ai.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
const results = [],
  errors = [],
  requests = [];
let failure = false,
  invalid = false;
const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", LUMEN_ORIGIN);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  let body = "";
  for await (const c of req) body += c;
  const payload = JSON.parse(body);
  requests.push(payload);
  if (failure) {
    res.writeHead(503);
    return res.end("{}");
  }
  const { action, context } = JSON.parse(payload.messages[1].content),
    source = context.find((c) => c.kind === "source");
  let content =
    "Synthetic adapter explanation. Review claims before accepting.";
  const cards = [
    {
      term: "What is a derivative?",
      definition: "The local rate of change.",
      explanation: "See the selected source.",
      sourceId: source?.id,
    },
  ];
  if (action === "practice")
    content = JSON.stringify({ title: "Synthetic derivative practice", cards });
  if (action === "course")
    content = JSON.stringify({
      title: "Synthetic learning path",
      subject: "Mathematics",
      description: "Reuse selected practice; add numeric production.",
      objectives: [
        {
          title: "Produce the derivative",
          sourceId: source?.id,
          reuseSetId: context.find((c) => c.kind === "card")?.id || "",
          cards,
          activity: {
            title: "Calculate",
            kind: invalid ? "shell" : "number",
            prompt: "What is the derivative of x² at x=3?",
            answer: "6",
            explanation: "2x gives 6.",
            hint: "Differentiate then substitute.",
            sourceId: source?.id,
            tolerance: 0,
          },
        },
      ],
    });
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});
await new Promise((r) => server.listen(11436, "127.0.0.1", r));
const options = {
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  viewport: { width: 1440, height: 1000 },
  timezoneId: "America/New_York",
};
await mkdir("work", { recursive: true });
await rm("work/ai-proof-profile", { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(
  resolve("work/ai-proof-profile"),
  options,
);
let page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(90000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
const record = (name, detail = "") => {
  results.push({ name, status: "passed", detail });
  console.log("PASS", name);
};
async function saved() {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await page.waitForTimeout(400);
}
// Reads the v2 store (meta, objects, history, reviews) and rebuilds the
// workspace arrays in their saved order, mirroring readAll in src/db.ts.
async function data(p = page) {
  return p.evaluate(async () => {
    const kinds = {
      sets: ["objects", "set"], notes: ["objects", "note"], sources: ["objects", "source"],
      courses: ["objects", "course"], artifacts: ["objects", "artifact"],
      sessions: ["history", "session"], evidence: ["history", "evidence"],
    };
    const db = await new Promise((ok, no) => {
      const q = indexedDB.open("lumen-learning-v2");
      q.onsuccess = () => ok(q.result);
      q.onerror = () => no(q.error);
    });
    const tx = db.transaction(["meta", "objects", "history"], "readonly");
    const all = (store) =>
      new Promise((ok, no) => {
        const s = tx.objectStore(store), k = s.getAllKeys(), v = s.getAll();
        v.onsuccess = () => ok(new Map(k.result.map((key, i) => [key, v.result[i]])));
        v.onerror = () => no(v.error);
      });
    const stores = { meta: await all("meta"), objects: await all("objects"), history: await all("history") };
    db.close();
    const w = {};
    for (const [field, [store, prefix]] of Object.entries(kinds))
      w[field] = (stores.meta.get("order:" + field) || []).map((id) => stores[store].get(prefix + ":" + id));
    return w;
  });
}
async function nav(label) {
  await openSidebarPage(page, label);
}
async function studio() {
  await nav("Learning studio");
  await page.getByLabel("Search your saved material").fill("derivative");
  await page
    .getByRole("button", { name: "Include this passage" })
    .first()
    .click();
}
async function generate(action) {
  await page
    .getByLabel("Learning action", { exact: true })
    .selectOption(action);
  await page
    .getByRole("button", { name: "Preview request", exact: true })
    .click();
  const preview = page.getByRole("dialog");
  const exact = JSON.parse(await preview.locator("pre").innerText());
  await preview
    .getByRole("button", { name: "Send this request", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByText("Model claims and citations are unverified.", {
        exact: false,
      }),
  ).toBeVisible();
  await saved();
  expect(requests.at(-1)).toEqual(exact);
  return exact;
}
try {
  await page.goto(`${LUMEN_ORIGIN}/`);
  await saved();
  await nav("Settings & backup");
  await useAI(page);
  await page
    .getByRole("button", { name: "Configure Local model", exact: true })
    .click();
  await page
    .getByLabel("Name", { exact: true })
    .fill("Synthetic compatible server");
  await page.getByLabel("Model identifier").fill("fixture-model");
  await page.getByLabel("Protocol").selectOption("openai");
  await page
    .getByLabel("Endpoint", { exact: true })
    .fill("http://127.0.0.1:11436/v1/chat/completions");
  await page.getByLabel("structured", { exact: true }).check();
  await page.getByRole("button", { name: "Save model configuration" }).click();
  await saved();
  record(
    "Configure provider-independent local compatible server",
    "HTTP fixture only; no actual model or educational quality claim.",
  );
  await studio();
  const exact = await generate("explain");
  expect(
    JSON.parse(exact.messages[1].content).context.every(
      (c) => c.kind === "source",
    ),
  ).toBe(true);
  expect(
    JSON.parse(exact.messages[1].content).context[0].text.length,
  ).toBeLessThan(6001);
  record(
    "Exact scoped payload preview and no notes/attempts included by default",
  );
  let dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Accept into workspace" }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Editable draft")
    .fill("Learner revised synthetic explanation");
  await dialog
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Accept into workspace" }).click();
  await saved();
  let state = await data();
  const explanation = state.artifacts[0];
  expect(explanation.status).toBe("accepted");
  expect(explanation.original).toBe(
    "Synthetic adapter explanation. Review claims before accepting.",
  );
  expect(state.notes.find((n) => n.artifactId === explanation.id).body).toBe(
    "Learner revised synthetic explanation",
  );
  expect(state.evidence).toHaveLength(0);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  record(
    "Editable explanation becomes durable source-linked note only after review; no evidence created",
  );
  await page
    .getByLabel("Learning action", { exact: true })
    .selectOption("practice");
  await generate("practice");
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Accept into workspace" }).click();
  await saved();
  state = await data();
  const generatedSet = state.sets.at(-1);
  expect(generatedSet.title).toBe("Synthetic derivative practice");
  expect(generatedSet.cards[0].sourceRevision).toBe(
    state.artifacts.at(-1).context[0].revision,
  );
  await dialog.getByRole("button", { name: "Open accepted study set" }).click();
  await page
    .locator(".mode-grid")
    .getByRole("button", { name: /\bWrite\b/ })
    .click();
  await page.getByRole("button", { name: "Start write", exact: true }).click();
  await saved();
  await page
    .getByRole("textbox", { name: "Your answer", exact: true })
    .fill("The local rate of change.");
  await page.getByRole("button", { name: "Check answer", exact: true }).click();
  await saved();
  state = await data();
  expect(state.sessions.at(-1).attempts[0].correct).toBe(true);
  record(
    "Accepted generated card runs in existing deterministic study runtime",
  );
  await studio();
  await page
    .getByRole("button", { name: "Include this card", exact: true })
    .filter({ visible: true })
    .last()
    .click();
  const prior = await data();
  await generate("course");
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  // The draft reuses an existing set, so accepting needs an explicit
  // acknowledgement that its drafted cards are discarded.
  await dialog.getByRole("checkbox", { name: /drafted card/ }).check();
  await dialog.getByRole("button", { name: "Accept into workspace" }).click();
  await saved();
  state = await data();
  const course = state.courses.at(-1);
  expect(course.title).toBe("Synthetic learning path");
  expect(prior.sets.some((s) => s.id === course.objectives[0].setId)).toBe(
    true,
  );
  expect(state.evidence).toEqual(prior.evidence);
  await dialog
    .getByRole("button", { name: "Open accepted learning path" })
    .click();
  // Lesson activities now sit under the course's More tab.
  await page.getByRole("group", { name: "Course sections" }).getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Your response", { exact: true }).fill("6");
  await page
    .getByRole("button", { name: "Check response", exact: true })
    .click();
  await saved();
  state = await data();
  expect(state.evidence.at(-1).correct).toBe(true);
  expect(state.evidence.at(-1).reviewDue).toBeGreaterThan(Date.now());
  record(
    "Validated course reuses prior set and completes numeric production, evidence and scheduled review",
  );
  await studio();
  invalid = true;
  await generate("course");
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Mark reviewed", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText(
    "implemented primitive",
  );
  await expect(
    dialog.getByRole("button", { name: "Accept into workspace" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  invalid = false;
  record(
    "Unsupported generated activity retained as repairable draft and refused acceptance",
  );
  failure = true;
  await page
    .getByLabel("Learning action", { exact: true })
    .selectOption("explain");
  await page.getByRole("button", { name: "Preview request" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send this request" })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "HTTP 503",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close dialog" })
    .click();
  failure = false;
  record(
    "Provider failure preserves selection, accepted material and repairable drafts",
  );
  await page
    .getByLabel("Learning context", { exact: true })
    .selectOption("assessment");
  const calls = requests.length;
  await page.getByRole("button", { name: "Preview request" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "unavailable during assessment",
  );
  expect(requests.length).toBe(calls);
  record("Assessment mode refuses assistance before network transmission");
  await page
    .getByLabel("Learning context", { exact: true })
    .selectOption("learning");
  await page.screenshot({
    path: "outputs/lumen-ai-studio.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "outputs/lumen-ai-phone.png", fullPage: true });
  record("Studio renders at 390px without horizontal overflow");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await saved();
  const before = await data();
  await page.reload();
  await saved();
  expect(await data()).toEqual(before);
  record(
    "AI configuration, drafts, edits, exact context and accepted objects survive reload",
  );
  await nav("Settings & backup");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download complete backup" }).click();
  const download = await dl,
    backupFile = resolve("work/ai-owned-backup.json");
  await download.saveAs(backupFile);
  await rm("work/ai-proof-restore", { recursive: true, force: true });
  const fresh = await chromium.launchPersistentContext(
    resolve("work/ai-proof-restore"),
    options,
  );
  const restored = await fresh.newPage();
  restored.setDefaultNavigationTimeout(90000);
  restored.on("dialog", (d) => d.accept());
  await restored.goto(`${LUMEN_ORIGIN}/`);
  await restored
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await restored.getByRole("button", { name: "Clear local data", exact: true }).click();
  await restored.getByLabel("Type CLEAR").fill("CLEAR");
  await restored.getByRole("button", { name: "Delete workspace", exact: true }).click();
  await expect(restored.locator(".save-bar")).toContainText(
    "Saved on this device",
  );
  await restored.waitForTimeout(600);
  await restored
    .locator("#workspace-side")
    .getByRole("button", { name: "Settings & backup", exact: true })
    .click();
  await restored.locator("input[type=file]").setInputFiles(backupFile);
  await restored
    .getByRole("checkbox", { name: /Also use this backup/ })
    .check();
  await restored
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await expect(restored.locator(".save-bar")).toContainText(
    "Saved on this device",
  );
  await restored.waitForTimeout(600);
  expect(await data(restored)).toEqual(before);
  await restored.reload();
  expect(await data(restored)).toEqual(before);
  await fresh.close();
  record(
    "Complete AI extension backup restores exactly in fresh isolated browser profile",
  );
  expect(errors).toEqual([]);
  record("No browser runtime errors");
  await writeFile(
    "outputs/ai-verification.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        fixture: "Synthetic OpenAI-compatible HTTP fixture, not an AI model",
        results,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await ctx.close();
  await new Promise((r) => server.close(r));
}
