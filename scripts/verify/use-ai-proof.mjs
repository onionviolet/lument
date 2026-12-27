// The "Use AI" notice and the course reminder, in a hidden browser with a synthetic library and a
// made-up model address that is answered inside the page. Needs `npm run build` first.
// LUMEN_BASE_DIST=<older dist> also checks an update from that build on the same saved library.
import { chromium, expect } from "@playwright/test";
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { openSidebarPage } from "./sidebar-nav.mjs";

const out = process.env.LUMEN_PROOF_OUT || "work/proof-output/use-ai";
mkdirSync(out, { recursive: true });
const made = await build({ stdin: { sourcefile: "fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
  import { blank, newCard, newSet } from "./src/model"; import { exportBackup } from "./src/backup";
  const course = (id, title) => ({ id, title, subject: "Synthetic", description: "", objectives: [], questionCollectionIds: [] });
  const note = (id, title, body) => ({ id, title, body, created: 1, updated: 1, authorship: "learner", reviewed: true });
  const w = blank();
  w.courses = [course("noted", "Synthetic Biology"), course("open", "Synthetic History")];
  w.notes = [note("n1", "Cell note", "[Synthetic Biology](#course=noted)\\n\\nzebrafinch cell text"), note("n2", "Treaty note", "[Synthetic History](#course=open)\\n\\nplain treaty text")];
  const set = newSet("Loose set"); set.id = "s1"; set.cards = [{ ...newCard(), id: "c1", term: "one", definition: "first" }]; w.sets = [set];
  w.coursePolicies = [{ id: "noted", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 1 }];
  export const file = new Uint8Array(await (await exportBackup(w, async () => undefined)).blob.arrayBuffer());
` }, bundle: true, platform: "node", format: "esm", write: false });
const { file } = await import("data:text/javascript;base64," + Buffer.from(made.outputFiles[0].text).toString("base64"));

// The studio page on its own, so a course can be marked while a request preview is open. In the app the page behind an open preview can't be used.
const harness = (await build({ stdin: { sourcefile: "harness.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
  import { useState } from "react"; import { createRoot } from "react-dom/client";
  import AIWorkspace from "./src/AIWorkspace"; import { blank } from "./src/model";
  const start = blank(); start.preferences.aiEnabled = true;
  start.courses = [{ id: "noted", title: "Synthetic Biology", subject: "", description: "", objectives: [] }];
  start.notes = [{ id: "n1", title: "Cell note", body: "[Synthetic Biology](#course=noted) zebrafinch", created: 1, updated: 1, authorship: "learner", reviewed: true }];
  const seed = [{ kind: "note", id: "n1", title: "Cell note", text: "zebrafinch cell text" }], none = () => {};
  function Harness() {
    const [w, setW] = useState(start);
    window.mark = () => setW((now) => ({ ...now, coursePolicies: [{ id: "noted", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 1 }] }));
    return <div className="app-shell"><main id="main-content" tabIndex={-1}><AIWorkspace w={w} seed={seed} change={setW} saveArtifact={(a) => setW((now) => ({ ...now, artifacts: [a] }))}
      openSource={none} openSet={none} openCourse={none} openQuestions={none} openSettings={none} withAI={(run) => run()} /></main></div>;
  }
  createRoot(document.getElementById("root")).render(<Harness />);
` }, bundle: true, format: "esm", jsx: "automatic", write: false, outdir: "out", plugins: [{ name: "links", setup(b) { b.onResolve({ filter: /\?(url|worker|raw|inline)/ }, (a) => ({ path: a.path, namespace: "link" })); b.onLoad({ filter: /.*/, namespace: "link" }, () => ({ contents: "export default ''" })); } }], loader: { ".woff2": "empty", ".woff": "empty", ".ttf": "empty" }, define: { "process.env.NODE_ENV": '"production"', "import.meta.env.BASE_URL": '"/"' } })).outputFiles.find((f) => f.path.endsWith(".js")).text;

const probe = createServer();
await new Promise((ready) => probe.listen(0, "127.0.0.1", ready));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
const base = `http://127.0.0.1:${port}`;
let server;
async function serve(dist) {
  if (server) { const gone = new Promise((done) => server.once("exit", done)); server.kill(); await gone; }
  server = spawn("/usr/bin/python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", dist], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) return; } catch { /* not up yet */ } await pause(100); }
  throw new Error("The proof server did not start.");
}

const passed = [];
const ok = (name) => { passed.push(name); console.log("ok  " + name); };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const notice = (page) => page.getByRole("dialog", { name: "Before you use AI" });
const saved = async (page) => { await pause(450); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
const nav = (page, name) => openSidebarPage(page, name);
const noSideways = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

let browser;
async function open(viewport, sent) {
  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => { throw e; });
  page.on("dialog", (d) => d.accept());
  await context.route(/127\.0\.0\.1:11999|localhost:11434/, async (route) => {
    if (route.request().method() === "POST") sent.push(route.request().postData());
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: JSON.stringify({ message: { content: "Synthetic reply" } }) });
  });
  await page.goto(base);
  await saved(page);
  await nav(page, "Settings & backup");
  await page.locator("input[type=file]").first().setInputFiles({ name: "synthetic.lumen.zip", mimeType: "application/zip", buffer: Buffer.from(file) });
  await button(page, "Restore validated backup").click();
  await saved(page);
  return page;
}
const explain = (page) => page.locator("select", { has: page.locator('option[value="explain"]') }).first().selectOption("explain");
const openNote = async (page, title) => { await nav(page, "Sources & notes"); await page.getByText(title, { exact: true }).first().click(); await expect(button(page, "Organize with assistance")).toBeVisible(); };

try {
  await serve("dist");
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-networking", "--no-first-run"] });
  for (const [size, viewport] of [["desktop", { width: 1280, height: 900 }], ["narrow", { width: 390, height: 844 }]]) {
    const sent = [];
    const shot = (page, name) => page.screenshot({ path: `${out}/${size}-${name}.png` });

    // The switch
    let page = await open(viewport, sent);
    await nav(page, "Settings & backup");
    const toggle = page.getByRole("switch", { name: "Use AI", exact: true });
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle).not.toBeChecked();
    await shot(page, "switch-off");
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(notice(page)).toBeVisible();
    await noSideways(page);
    await shot(page, "notice");
    await page.keyboard.press("Escape");
    await expect(notice(page)).toHaveCount(0);
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeFocused();
    ok(`${size}: Escape leaves AI off and returns to the switch`);
    await page.keyboard.press("Space");
    await button(page, "Accept and use AI").click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeFocused();
    await shot(page, "switch-on");
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await shot(page, "switch-dark");
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await saved(page);
    await page.reload();
    await saved(page);
    await nav(page, "Settings & backup");
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(notice(page)).toHaveCount(0);
    await nav(page, "Learning studio");
    await expect(page.getByRole("heading", { name: "AI is on", exact: true })).toHaveCount(0);
    ok(`${size}: accepted once, kept after a reload, not asked again`);
    await page.context().close();

    // On the spot, while off
    page = await open(viewport, sent);
    await openNote(page, "Treaty note");
    await button(page, "Organize with assistance").click();
    await expect(notice(page)).toBeVisible();
    await button(page, "Not now").click();
    await expect(button(page, "Organize with assistance")).toBeFocused();
    ok(`${size}: Not now returns to the open note`);
    await page.keyboard.press("Enter");
    await expect(notice(page)).toBeVisible();
    await button(page, "Accept and use AI").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Learning studio", exact: true })).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await expect(button(page, "Organize with assistance")).toHaveCount(0);
    await expect(button(page, "Remove").first().or(page.getByText("Treaty note").first())).toBeVisible();
    await expect(page.locator("#main-content")).toBeFocused();
    await button(page, "Preview request").click();
    await expect(page.getByRole("alert")).toContainText("No permitted model");
    await expect(button(page, "Open AI settings")).toBeVisible();
    await explain(page);
    await button(page, "Preview request").click();
    await expect(page.getByRole("dialog", { name: "Review context before sending" })).toContainText("plain treaty text");
    expect(sent).toEqual([]);
    await button(page, "Send this request").click();
    await expect(page.getByRole("dialog", { name: "Review generated material" })).toBeVisible();
    expect(sent.length).toBe(1);
    ok(`${size}: accept on the spot carries on with the note, and sends only after Send`);
    await page.context().close();

    // The edit just before keeps its Undo
    page = await open(viewport, sent);
    await openNote(page, "Treaty note");
    const noteTitle = page.getByRole("dialog").locator("input").first();
    await noteTitle.fill("Renamed note");
    await saved(page);
    await button(page, "Organize with assistance").click();
    await button(page, "Accept and use AI").click();
    await expect(page.getByRole("heading", { name: "Learning studio", exact: true })).toBeVisible();
    await button(page, "Undo last change").click();
    await nav(page, "Sources & notes");
    await expect(page.getByText("Treaty note", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Renamed note", { exact: true })).toHaveCount(0);
    await nav(page, "Settings & backup");
    await expect(page.getByRole("switch", { name: "Use AI", exact: true })).toBeChecked();
    ok(`${size}: Undo after accepting takes back the edit before it, and AI stays on`);
    await page.context().close();

    // The studio's own button, while off
    page = await open(viewport, sent);
    await page.goto(base + "/#page=set&set=s1");
    await nav(page, "Learning studio");
    await expect(page.getByRole("heading", { name: "AI is off", exact: true })).toBeVisible();
    await button(page, "Preview request").click();
    await button(page, "Accept and use AI").click();
    await expect(page.getByRole("alert")).toContainText("Select a passage or saved object first.");
    await expect(page.getByRole("heading", { name: "AI is off", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "AI is on", exact: true })).toHaveCount(0);
    ok(`${size}: the studio button asks, then carries on without a second notice`);

    // The reminder
    sent.length = 0;
    await openNote(page, "Cell note");
    await button(page, "Organize with assistance").click();
    const line = page.getByText("You noted that Synthetic Biology doesn't allow AI help.");
    await expect(line.first()).toBeVisible();
    await expect(button(page, "Preview request")).toHaveCount(0);
    await explain(page);
    await button(page, "Use it anyway").scrollIntoViewIfNeeded();
    await noSideways(page);
    await shot(page, "reminder");
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await shot(page, "reminder-dark");
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await button(page, "Use it anyway").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Review context before sending" })).toContainText("zebrafinch");
    expect(sent).toEqual([]);
    await shot(page, "reminder-preview");
    await button(page, "Send this request").click();
    await expect(page.getByRole("dialog", { name: "Review generated material" })).toBeVisible();
    expect(sent.length).toBe(1);
    ok(`${size}: the reminder never refuses, and nothing goes before the press`);
    await button(page, "Close dialog").click();
    await saved(page);
    await openNote(page, "Cell note");
    await button(page, "Organize with assistance").click();
    await expect(button(page, "Use it anyway")).toBeVisible();
    ok(`${size}: the press isn't remembered for the next visit`);
    await page.context().close();
  }

  {
    const sent = [];
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await context.route("**/harness.html", (route) => route.fulfill({ contentType: "text/html", body: '<!doctype html><div id="root"></div><script type="module" src="/harness.js"></script>' }));
    await context.route("**/harness.js", (route) => route.fulfill({ contentType: "text/javascript", body: harness }));
    await context.route(/localhost:11434/, async (route) => {
      if (route.request().method() === "POST") sent.push(route.request().postData());
      await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: JSON.stringify({ message: { content: "Synthetic reply" } }) });
    });
    await page.goto(base + "/harness.html");
    await explain(page);
    await button(page, "Preview request").click();
    const preview = page.getByRole("dialog", { name: "Review context before sending" });
    await expect(preview.getByRole("button", { name: "Send this request", exact: true })).toBeVisible();
    await page.evaluate(() => window.mark());
    await expect(preview.getByRole("button", { name: "Send this request", exact: true })).toHaveCount(0);
    await expect(preview.getByText("You noted that Synthetic Biology doesn't allow AI help.")).toBeVisible();
    expect(sent).toEqual([]);
    await preview.getByRole("button", { name: "Use it anyway and send", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Review generated material" })).toBeVisible();
    expect(sent.length).toBe(1);
    ok("a course marked while the preview is open: Send becomes Use it anyway and send, and only that press sends");
    await context.close();
  }

  if (process.env.LUMEN_BASE_DIST) {
    const sent = [];
    await serve(process.env.LUMEN_BASE_DIST);
    const page = await open({ width: 1280, height: 900 }, sent);
    await nav(page, "Settings & backup");
    await page.getByLabel("Enable AI assistance").check();
    await saved(page);
    await openNote(page, "Cell note");
    await button(page, "Organize with assistance").click();
    await expect(button(page, "Preview request")).toBeDisabled();
    await serve("dist");
    await page.goto(base);
    await saved(page);
    await nav(page, "Settings & backup");
    await expect(page.getByRole("switch", { name: "Use AI", exact: true })).toBeChecked();
    await openNote(page, "Cell note");
    await button(page, "Organize with assistance").click();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "AI is on", exact: true })).toBeVisible();
    await expect(button(page, "Use it anyway")).toBeVisible();
    await page.screenshot({ path: `${out}/desktop-already-on.png` });
    expect(sent).toEqual([]);
    await button(page, "Got it").click();
    await expect(page.getByRole("heading", { name: "AI is on", exact: true })).toHaveCount(0);
    await page.reload();
    await saved(page);
    await nav(page, "Learning studio");
    await expect(page.getByRole("heading", { name: "AI is on", exact: true })).toHaveCount(0);
    ok("update: AI stays on, the notice shows once, the old block becomes a reminder");
  }
  console.log(`${passed.length} checks passed`);
} finally {
  await browser?.close();
  server?.kill();
}
