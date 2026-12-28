// Isolated browser proof for course graph editing and note organization.
// Starts a temporary Vite origin and local fixture provider, then uses a fresh
// browser profile. All edits are synthetic and stay inside that profile.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { createServer as createHttpServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { useAI } from "./use-ai.mjs";

const desktopApp = process.env.LUMEN_DESKTOP_APP;
const debugPort = Number(process.env.LUMEN_CDP_PORT || 5199);
const basePort = Number(process.env.LUMEN_PORT || 5197);
const apiPort = Number(process.env.LUMEN_FIXTURE_PORT || 5198);
const base = desktopApp ? "lumen://app/" : `http://127.0.0.1:${basePort}/`;
const root = process.cwd();
const tempProfile = await mkdtemp(path.join(tmpdir(), "lumen-course-graph-proof-"));
const results = [];
const errors = [];
const fixtureRequests = [];
const pass = (name) => { results.push(name); console.log("PASS", name); };

const fixture = createHttpServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (req.method !== "POST" || req.url !== "/api/chat")
    return res.writeHead(404).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    const payload = JSON.parse(body);
    const request = JSON.parse(payload.messages?.[1]?.content || "{}");
    fixtureRequests.push({ payload, request });
    if (request.action !== "organize-notes")
      throw new Error(`Unexpected fixture action: ${request.action}`);
    const note = request.context.find((x) => x.kind === "note");
    const course = request.context.find((x) => x.kind === "course");
    if (!note || !course) throw new Error("Expected selected note and course context.");
    const content = JSON.stringify({ proposals: [{
      noteId: note.id,
      courseIds: [course.id],
      tags: ["synthetic/topic"],
      reason: "Fixture provider selected the matching synthetic course.",
    }] });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: { role: "assistant", content, done: true } }));
  } catch (error) {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: String(error) }));
  }
});
await new Promise((resolve) => fixture.listen(apiPort, "127.0.0.1", resolve));

const vite = desktopApp ? null : spawn(process.execPath, [
  path.join(root, "node_modules/vite/bin/vite.js"),
  "--host", "127.0.0.1", "--port", String(basePort), "--strictPort",
], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
let viteOutput = "";
vite?.stdout.on("data", (b) => { viteOutput += b.toString(); });
vite?.stderr.on("data", (b) => { viteOutput += b.toString(); });
let browser;
let electron;

async function saved(page) {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
}
async function idb(page) {
  await saved(page);
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("lumen-learning-v2");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(["meta", "objects", "history"], "readonly");
    const read = (store) => new Promise((resolve, reject) => {
      const s = tx.objectStore(store), keys = s.getAllKeys(), values = s.getAll();
      Promise.all([new Promise((ok, no) => { keys.onsuccess = () => ok(keys.result); keys.onerror = () => no(keys.error); }),
        new Promise((ok, no) => { values.onsuccess = () => ok(values.result); values.onerror = () => no(values.error); })])
        .then(([k, v]) => resolve(Object.fromEntries(k.map((key, i) => [key, v[i]]))), reject);
    });
    const [meta, objects, history] = await Promise.all([read("meta"), read("objects"), read("history")]);
    db.close();
    return { meta, objects, history };
  });
}

try {
  let page;
  if (desktopApp) {
    const executable = path.join(path.resolve(desktopApp), "Contents/MacOS/Lumen");
    electron = spawn(executable, [`--remote-debugging-port=${debugPort}`], {
      cwd: root,
      stdio: "ignore",
      env: { ...process.env, LUMEN_DESKTOP_PROFILE: tempProfile, LUMEN_DESKTOP_TEST: "1" },
    });
    let connected = false;
    for (let i = 0; i < 150; i++) {
      if (electron.exitCode !== null) throw new Error(`Packaged app exited early: ${electron.exitCode}`);
      try { if ((await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok) { connected = true; break; } } catch {}
      await delay(100);
    }
    if (!connected) throw new Error("Packaged app remote debugging did not start.");
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
    const context = browser.contexts()[0];
    page = context.pages()[0] || await context.newPage();
    await page.waitForURL("lumen://app/");
  } else {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (vite.exitCode !== null) throw new Error(`Vite exited early:\n${viteOutput}`);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await delay(100);
    }
    if (!ready) throw new Error(`Vite did not start:\n${viteOutput}`);
    browser = await chromium.launchPersistentContext(tempProfile, {
      headless: true,
      executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    page = await browser.newPage();
  }
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) => errors.push(`${r.url()}: ${r.failure()?.errorText}`));
  if (!desktopApp) await page.goto(base);
  await saved(page);

  // Graph path: arrange a planning objective, preserve its exact source revision,
  // reject a cycle without changing the prior graph, then reject malformed JSON.
  const courseTitle = "Derivatives, from first principles";
  await page.getByRole("region", { name: "Your courses" }).getByRole("button", { name: courseTitle, exact: true }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  { const d = page.locator("details", { has: page.locator(":scope > summary", { hasText: "Edit course structure" }) }); await d.waitFor(); if (!await d.evaluate((e) => e.open)) await d.locator(":scope > summary").click(); }
  const structure = page.getByRole("region", { name: "Course structure" });
  await expect(structure).toBeVisible();
  await structure.getByLabel("New unit title").fill("Synthetic Unit");
  await structure.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(structure.getByLabel("Unit 2 title")).toHaveValue("Synthetic Unit");
  await structure.getByText("Add a planning objective").click();
  await structure.getByLabel("Objective title", { exact: true }).fill("Synthetic Graph Objective");
  await structure.getByLabel("Objective source (optional)").selectOption({ label: courseTitle });
  await structure.getByRole("button", { name: "Add objective", exact: true }).click();
  await expect(structure.getByRole("heading", { name: "Synthetic Graph Objective" })).toBeVisible();
  await structure.getByLabel("Unit for Synthetic Graph Objective").selectOption({ label: "Synthetic Unit" });
  await saved(page);

  let state = await idb(page);
  const courseEntry = Object.entries(state.objects).find(([key, value]) => key.startsWith("course:") && value.title === courseTitle);
  if (!courseEntry) throw new Error("Synthetic proof could not find the demo course record.");
  const [courseKey, course] = courseEntry;
  const graphEntry = Object.entries(state.objects).find(([key, value]) => key.startsWith("note:") && value.body?.includes("```lumen-course-graph\n"));
  if (!graphEntry) throw new Error("Graph structure note was not saved.");
  let graphDocument = JSON.parse(graphEntry[1].body.split("```lumen-course-graph\n")[1].split("\n```")[0]);
  let currentGraph = graphDocument.revisions.at(-1).graph;
  const authored = currentGraph.objectives.find((o) => o.title === "Synthetic Graph Objective");
  const source = authored && Object.values(state.objects).find((v) => v?.id === authored.sourceId);
  if (!authored || !source || authored.sourceRevision !== source.current)
    throw new Error(`Graph objective did not freeze its selected source and revision: ${JSON.stringify({ authored, source: source && { id: source.id, current: source.current, title: source.title } })}`);
  if (!currentGraph.units.some((u) => u.title === "Synthetic Unit" && u.objectiveIds.includes(authored.id)))
    throw new Error("Objective was not assigned to the synthetic unit.");
  const beforeCycleRevisionCount = graphDocument.revisions.length;
  pass("graph unit and planning objective saved with exact source revision and membership");

  // Existing legacy objective plus the planning objective permit a cycle attempt.
  const legacyObjective = course.objectives[0];
  const authoredPrereqDetails = structure.locator("details").filter({ hasText: "Prerequisites for Synthetic Graph Objective" });
  await authoredPrereqDetails.locator("summary").click();
  const authoredPrereqs = structure.locator("fieldset").filter({ hasText: "Prerequisites for Synthetic Graph Objective" });
  await authoredPrereqs.getByRole("checkbox", { name: legacyObjective.title }).check();
  await saved(page);
  const legacyPrereqDetails = structure.locator("details").filter({ hasText: `Prerequisites for ${legacyObjective.title}` });
  await legacyPrereqDetails.locator("summary").click();
  const legacyPrereqs = structure.locator("fieldset").filter({ hasText: `Prerequisites for ${legacyObjective.title}` });
  await legacyPrereqs.getByRole("checkbox", { name: "Synthetic Graph Objective" }).click();
  await expect(structure.getByRole("status")).toContainText("cycle");
  await expect(legacyPrereqs.getByRole("checkbox", { name: "Synthetic Graph Objective" })).not.toBeChecked();
  state = await idb(page);
  const postCycleEntry = Object.entries(state.objects).find(([key, value]) => key.startsWith("note:") && value.body?.includes("```lumen-course-graph\n"));
  graphDocument = JSON.parse(postCycleEntry[1].body.split("```lumen-course-graph\n")[1].split("\n```")[0]);
  currentGraph = graphDocument.revisions.at(-1).graph;
  const cycleSafeRevisionCount = graphDocument.revisions.length;
  if (graphDocument.revisions.length !== beforeCycleRevisionCount + 1 ||
      (currentGraph.prerequisites[legacyObjective.id] || []).includes(authored.id))
    throw new Error("Cycle attempt changed the saved graph.");
  pass("cyclic prerequisite is refused without appending a graph revision");

  await page.reload();
  await saved(page);
  await page.getByRole("region", { name: "Your courses" }).getByRole("button", { name: courseTitle, exact: true }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  { const d = page.locator("details", { has: page.locator(":scope > summary", { hasText: "Edit course structure" }) }); await d.waitFor(); if (!await d.evaluate((e) => e.open)) await d.locator(":scope > summary").click(); }
  const reloadedStructure = page.getByRole("region", { name: "Course structure" });
  await expect(reloadedStructure.getByRole("heading", { name: "Synthetic Graph Objective" })).toBeVisible();
  state = await idb(page);
  const reloadGraphEntry = Object.entries(state.objects).find(([key, value]) => key.startsWith("note:") && value.body?.includes("```lumen-course-graph\n"));
  const reloadGraphDoc = JSON.parse(reloadGraphEntry[1].body.split("```lumen-course-graph\n")[1].split("\n```")[0]);
  if (reloadGraphDoc.revisions.length !== cycleSafeRevisionCount) throw new Error("Graph revision history changed across reload.");
  pass("graph topology and revision history survive reload");

  const persistedNoteEntry = Object.entries(state.objects).find(([key, value]) => key.startsWith("note:") && value.body?.includes("```lumen-course-graph\n"));
  if (!persistedNoteEntry) throw new Error("Graph document missing before malformed-content check.");
  const [graphNoteKey, graphNote] = persistedNoteEntry;
  await page.evaluate(async ({ graphNoteKey }) => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open("lumen-learning-v2"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const tx = db.transaction(["meta", "objects"], "readwrite");
    const store = tx.objectStore("objects"), meta = tx.objectStore("meta");
    const old = await new Promise((resolve, reject) => { const r = store.get(graphNoteKey); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const marker = "```lumen-course-graph\n", start = old.body.indexOf(marker) + marker.length, end = old.body.indexOf("\n```", start);
    old.body = old.body.slice(0, start) + "{invalid-json" + old.body.slice(end);
    store.put(old, graphNoteKey);
    const generation = await new Promise((resolve, reject) => { const r = meta.get("generation"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    meta.put(generation + 1, "generation");
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    db.close();
  }, { graphNoteKey });
  await page.reload();
  await saved(page);
  await page.getByRole("region", { name: "Your courses" }).getByRole("button", { name: courseTitle, exact: true }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  { const d = page.locator("details", { has: page.locator(":scope > summary", { hasText: "Edit course structure" }) }); await d.waitFor(); if (!await d.evaluate((e) => e.open)) await d.locator(":scope > summary").click(); }
  await expect(page.getByRole("alert")).toContainText("invalid JSON");
  state = await idb(page);
  const preservedCorruptNote = state.objects[graphNoteKey];
  if (!preservedCorruptNote.body.includes("{invalid-json")) throw new Error("Malformed source note was unexpectedly overwritten.");
  pass("malformed graph note blocks editor and remains byte-preserved");

  // Configure only the local HTTP fixture as an on-device provider.
  await page.locator("#workspace-side").getByRole("button", { name: "Settings & backup", exact: true }).click();
  const aiSettings = page.locator(".ai-settings");
  await useAI(page);
  await aiSettings.getByRole("button", { name: "Add a model", exact: true }).click();
  await aiSettings.getByLabel("Name", { exact: true }).fill("Synthetic fixture provider");
  await aiSettings.getByLabel("Model identifier").fill("fixture-organizer");
  await aiSettings.getByLabel("Endpoint").fill(`http://127.0.0.1:${apiPort}/api/chat`);
  await aiSettings.getByLabel("Processing location").selectOption("device");
  await aiSettings.getByLabel("structured", { exact: true }).check();
  await aiSettings.getByLabel("Enable this model").check();
  await aiSettings.getByLabel("I permit selected context to be processed at this location").check();
  await aiSettings.getByRole("button", { name: "Save model configuration" }).click();
  const routeDetails = aiSettings.getByText("Route actions independently");
  await routeDetails.click();
  await aiSettings.getByLabel("Organize selected notes").selectOption({ label: "Synthetic fixture provider" });
  await saved(page);

  // Create one synthetic note and request a reviewable organization proposal.
  await openSidebarPage(page, "Sources & notes");
  await page.getByRole("button", { name: "New note", exact: true }).first().click();
  let noteDialog = page.locator(".modal");
  const originalBody = "Fixture-only body. Keep this exact prose when adding organization metadata.";
  await noteDialog.getByLabel("Note title").fill("Synthetic organizer target");
  await noteDialog.locator("textarea.note-editor").fill(originalBody);
  await expect(noteDialog.getByRole("button", { name: "Organize with assistance" })).toBeEnabled();
  await noteDialog.getByRole("button", { name: "Organize with assistance" }).click();
  await expect(page.getByRole("heading", { name: "Learning studio" })).toBeVisible();
  await expect(page.getByLabel("Learning action")).toHaveValue("organize-notes");
  const courseCheck = page.getByRole("checkbox", { name: courseTitle, exact: true });
  await courseCheck.check();
  await page.getByRole("button", { name: "Preview request", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Review context before sending" });
  await expect(preview.locator("pre.context-preview")).toContainText(originalBody);
  await expect(preview.locator("pre.context-preview")).toContainText(courseTitle);
  if (fixtureRequests.length !== 0) throw new Error("Fixture was called before explicit send.");
  pass("organizer preview contains the full synthetic note and selected course; no request sent before approval");
  await preview.getByRole("button", { name: "Send this request", exact: true }).click();
  let artifactDialog = page.getByRole("dialog", { name: "Review generated material" });
  await expect(artifactDialog.getByRole("heading", { name: "Proposed note organization" })).toBeVisible();
  await expect(artifactDialog.getByText("#synthetic/topic", { exact: false })).toBeVisible();
  await expect(artifactDialog).toContainText(courseTitle);
  if (fixtureRequests.length !== 1 || fixtureRequests[0].request.context.find((c) => c.kind === "note")?.text !== originalBody)
    throw new Error("Fixture did not receive the frozen exact note snapshot once.");
  state = await idb(page);
  const syntheticNote = Object.values(state.objects).find((v) => v?.title === "Synthetic organizer target");
  if (!syntheticNote || syntheticNote.body !== originalBody || syntheticNote.body.includes("#synthetic/topic"))
    throw new Error("Preview/generation changed note content before acceptance.");
  pass("fixture proposal is visible and note remains unchanged before acceptance");

  // Change the selected note after generation; stale acceptance must be refused.
  await artifactDialog.getByRole("button", { name: "Close dialog" }).click();
  await openSidebarPage(page, "Sources & notes");
  // Notes open as rows by default now; the cards layout carries the .note-card this proof targets.
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Cards", exact: true }).click();
  await page.locator(".note-card").filter({ hasText: "Synthetic organizer target" }).click();
  noteDialog = page.getByRole("dialog", { name: "Edit note" });
  await noteDialog.locator("textarea.note-editor").fill(originalBody + " Synthetic edit after draft.");
  await noteDialog.getByRole("button", { name: "Done", exact: true }).click();
  await saved(page);
  await openSidebarPage(page, "Learning studio");
  await page.getByRole("button", { name: /Organize selected notes/ }).filter({ hasText: /Synthetic organizer target/ }).click();
  artifactDialog = page.getByRole("dialog", { name: "Review generated material" });
  await expect(artifactDialog.getByRole("button", { name: "Mark reviewed", exact: true })).toBeEnabled();
  await artifactDialog.getByRole("button", { name: "Mark reviewed", exact: true }).click();
  await artifactDialog.getByRole("button", { name: "Accept into workspace", exact: true }).click();
  await expect(artifactDialog.getByRole("status")).toContainText("changed or is missing");
  state = await idb(page);
  const changedNote = Object.values(state.objects).find((v) => v?.title === "Synthetic organizer target");
  if (!changedNote.body.endsWith("Synthetic edit after draft.") || changedNote.body.includes("#synthetic/topic"))
    throw new Error("Stale organization acceptance changed the note.");
  pass("stale organization draft is rejected after selected note changes");

  // A fresh generation can be reviewed and accepted without rewriting the prose.
  await artifactDialog.getByRole("button", { name: "Close dialog" }).click();
  await openSidebarPage(page, "Sources & notes");
  // Notes open as rows by default now; the cards layout carries the .note-card this proof targets.
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Cards", exact: true }).click();
  await page.locator(".note-card").filter({ hasText: "Synthetic organizer target" }).click();
  noteDialog = page.getByRole("dialog", { name: "Edit note" });
  await noteDialog.getByRole("button", { name: "Organize with assistance" }).click();
  await page.getByRole("checkbox", { name: courseTitle, exact: true }).check();
  await page.getByRole("button", { name: "Preview request", exact: true }).click();
  await page.getByRole("dialog", { name: "Review context before sending" }).getByRole("button", { name: "Send this request", exact: true }).click();
  artifactDialog = page.getByRole("dialog", { name: "Review generated material" });
  await expect(artifactDialog.getByRole("heading", { name: "Proposed note organization" })).toBeVisible();
  await artifactDialog.getByRole("button", { name: "Mark reviewed", exact: true }).click();
  await artifactDialog.getByRole("button", { name: "Accept into workspace", exact: true }).click();
  await expect(artifactDialog.getByRole("status")).toContainText("Organization applied");
  await saved(page);
  state = await idb(page);
  const accepted = Object.values(state.objects).find((v) => v?.title === "Synthetic organizer target");
  if (!accepted.body.includes(originalBody + " Synthetic edit after draft.") || !accepted.body.includes("#synthetic/topic") || !accepted.history?.length)
    throw new Error("Accepted organization did not preserve original note text/history and append the proposed tag.");
  if (fixtureRequests.length !== 2) throw new Error(`Expected exactly two approved fixture requests; got ${fixtureRequests.length}.`);
  pass("fresh proposal acceptance adds course/tag metadata while preserving text and recording history");

  state = await idb(page);
  const persistedGraphNote = state.objects[graphNoteKey];
  if (!persistedGraphNote.body.includes("{invalid-json")) throw new Error("Graph malformed-content fixture unexpectedly changed.");
  if (errors.length) throw new Error(`Unexpected browser errors: ${errors.join(" | ")}`);
  console.log(JSON.stringify({ date: new Date().toISOString(), base, fixtureEndpoint: `http://127.0.0.1:${apiPort}/api/chat`, profile: tempProfile, results, errors, fixtureCalls: fixtureRequests.length, desktopApp: desktopApp || undefined }, null, 2));
  await browser.close();
} finally {
  await browser?.close().catch(() => {});
  vite?.kill("SIGTERM");
  if (vite) await new Promise((resolve) => { if (vite.exitCode !== null) return resolve(); vite.once("exit", resolve); setTimeout(resolve, 2000).unref(); });
  if (electron) {
    electron.kill("SIGTERM");
    if (electron.exitCode === null)
      await Promise.race([
        new Promise((resolve) => electron.once("exit", resolve)),
        delay(3000),
      ]);
    await delay(300);
  }
  await new Promise((resolve) => fixture.close(resolve));
  await rm(tempProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
