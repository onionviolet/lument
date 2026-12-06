// Run after npm run build. UX1: the command palette (Cmd/Ctrl+K) reaches study guides, question
// collections and AI artifacts, shows the owning course, ranks title prefixes first and opens each
// result on the right page. PAL1: Go to page actions, saved exam profiles, and a visible Enter target. Synthetic backup restored through the UI. Port 5242 (never 5173, 5192,
// 5195). Output: work/proof-output/palette/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PALETTE_PORT || 5242);
assert.ok(![5173, 5192, 5195].includes(port), "Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/palette");
await mkdir(OUT, { recursive: true });
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/palette-proof-"));
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

async function fixture() {
  const bundled = await build({ stdin: { sourcefile: "palette-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
    import { readFileSync } from 'node:fs';
    import { blank } from './src/model';
    import { importGuide } from './src/guide';
    import { exportBackup } from './src/backup';
    import { newExamProfile } from './src/exam-profile';
    import { blankFor, newItem, saveCollection } from './src/assessment';
    const sheet = JSON.parse(readFileSync('studio/examples/number-theory-review.sheet.json', 'utf8'));
    const first = importGuide(blank(), { ...sheet, title: 'Zephyr guide in a course' }, { now: 1, courseId: 'course-1' });
    const second = importGuide(first.workspace, { ...sheet, id: 'loose-sheet', title: 'Zephyr loose guide' }, { now: 2 });
    let w = second.workspace;
    const src = { id: 's-1', revision: 'r1', title: 'SYNTHETIC reading', excerpt: 'SYNTHETIC passage.' };
    w.sources = [...w.sources, { id: 's-1', title: 'SYNTHETIC reading', location: '', author: 'fixture', kind: 'text', current: 'r1', missing: false, revisions: [{ id: 'r1', text: 'SYNTHETIC passage.', original: 'SYNTHETIC passage.', name: 's.txt', created: 1, modified: 1 }] }];
    const item = { ...newItem(src), id: 'q1', prompt: 'SYNTHETIC prompt', options: [{ id: 'a', text: 'Alpha', rationale: 'r' }, { id: 'b', text: 'Beta', rationale: 'r' }], key: ['a'], explanation: 'e', meta: { status: 'reviewed' } };
    w = saveCollection(w, { id: 'warm', title: 'Question warmups', items: [{ ...item, id: 'q2' }], updated: 1 });
    w = saveCollection(w, { id: 'zq', title: 'Zephyr question bank', items: [item], updated: 1 });
    w.courses = [{ id: 'course-1', title: 'SYN 9001 · Palette course', subject: 'x', description: '', objectives: [], questionCollectionIds: ['zq'] }];
    w.artifacts = [{ id: 'zart', title: 'Zephyr study sheet', body: 'SYNTHETIC artifact body.', action: 'explain', status: 'accepted', created: 1, updated: 1,
      provider: { id: 'p', name: 'Synthetic', model: 'm', adapter: 'ollama', locality: 'device' }, context: [], request: 'SYNTHETIC request', original: 'SYNTHETIC artifact body.', versions: [], targetIds: ['course-1'] }];
    w.examProfiles = [newExamProfile('Qualifier exam', 'course-1', 1, 'xp-1')];
    export default (await exportBackup(w, async () => undefined)).blob;
  ` }, bundle: true, platform: "node", format: "esm", write: false, external: ["node:*"] });
  return (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
}

try {
  const backup = join(tmp, "synthetic-palette.lumen.zip");
  await writeFile(backup, new Uint8Array(await (await fixture()).arrayBuffer()));
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const [tag, width, height] of [["desktop", 1280, 900], ["phone", 390, 844]]) {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" })).newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
    await page.goto(origin); await saved();
    await openSidebarPage(page, "Settings & backup");
    await page.locator("input[type=file]").first().setInputFiles(backup);
    await page.getByRole("button", { name: "Restore validated backup", exact: true }).click({ timeout: 4000 }).catch(async (e) => { console.log((await page.locator("body").innerText()).split("\n").filter((l) => /backup|valid|refus|cannot|not |invalid/i.test(l)).join("\n")); throw e; }); await saved();
    await page.goto(origin); await saved();

    const dialog = page.getByRole("dialog", { name: "Go to saved work" });
    const input = dialog.getByLabel("Search commands and titles");
    const results = dialog.locator(".command-results button");
    const openPalette = async (query) => {
      await page.keyboard.press("Control+k");
      await dialog.waitFor();
      await input.fill(query);
      // Wait for the list to reflect the query so Enter never runs a stale first result.
      await expect(results.first()).toContainText(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    };

    // 1. Each new kind appears with its owning course.
    await openPalette("zephyr");
    await expect(results).toHaveCount(4);
    const labels = await results.allInnerTexts();
    const has = (badge, title) => labels.some((t) => t.replace(/\s+/g, " ").includes(`${badge} ${title}`));
    assert.ok(has("Study guide · SYN 9001", "Zephyr guide in a course"), labels.join("|"));
    assert.ok(has("Study guide", "Zephyr loose guide") && !labels.find((t) => t.includes("loose")).includes("·"), labels.join("|"));
    assert.ok(has("Question collection · SYN 9001", "Zephyr question bank"), labels.join("|"));
    assert.ok(has("AI artifact · SYN 9001", "Zephyr study sheet"), labels.join("|"));
    await page.screenshot({ path: join(OUT, `${tag}-1-results.png`) });
    // The first result is the Enter target: a visible hint and a description for screen readers.
    await expect(results.first().locator("kbd.palette-enter")).toHaveText("Enter");
    await expect(results.locator("kbd.palette-enter")).toHaveCount(1);
    const describedBy = await results.first().getAttribute("aria-describedby");
    assert.ok(describedBy, "first result has no aria-describedby");
    assert.match(await page.locator(`#${describedBy}`).innerText(), /Enter/);
    assert.equal(await results.nth(1).getAttribute("aria-describedby"), null);
    pass(`${tag}: the first result shows an Enter hint and is described as the Enter target`);
    pass(`${tag}: guides, question collections and artifacts appear, with the course next to those that have one`);

    // 2. A title that starts with the query outranks one that contains it; Actions stay first.
    await input.fill("question");
    const order = (await results.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    assert.ok(order[0].startsWith("Action") && order[0].includes("Question collections"), order.join("|"));
    const warm = order.findIndex((t) => t.includes("Question warmups")), bank = order.findIndex((t) => t.includes("Zephyr question bank"));
    assert.ok(warm === 1 && bank > warm, order.join("|"));
    await page.screenshot({ path: join(OUT, `${tag}-1b-ranking.png`) });
    pass(`${tag}: an Action ranks first, then a title that starts with the query, then one that contains it`);

    // 3. Arrow keys move between results and back to the input; Escape closes.
    await input.fill("zephyr");
    await input.press("ArrowDown");
    await expect(results.nth(0)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(results.nth(1)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(results.nth(0)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    pass(`${tag}: ArrowDown and ArrowUp move between results and the input, Escape closes`);

    // 4. Enter opens each kind on the page the matching search result opens.
    // 3b. Page actions: typing a page name then Enter opens that page.
    await openPalette("progress");
    assert.match((await results.first().innerText()).replace(/\s+/g, " "), /^Action Go to Progress/);
    await page.screenshot({ path: join(OUT, `${tag}-1c-go-to-progress.png`) });
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Progress", exact: true }).first()).toBeVisible();
    await page.screenshot({ path: join(OUT, `${tag}-1d-progress-page.png`) });
    pass(`${tag}: "progress" then Enter opens Progress`);
    await openPalette("today");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Today", exact: true }).first()).toBeVisible();
    await openPalette("guides");
    assert.match((await results.first().innerText()).replace(/\s+/g, " "), /^Action Go to Study guides/);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Study guides" }).first()).toBeVisible();
    pass(`${tag}: "today" and "guides" then Enter open Today and Study guides`);

    // 3c. An exam profile is searchable by name, shows its course, and opens its rehearsal.
    await openPalette("qualifier");
    assert.match((await results.first().innerText()).replace(/\s+/g, " "), /^Exam profile · SYN 9001 Qualifier exam/);
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Rehearse Qualifier exam" })).toBeVisible();
    await page.screenshot({ path: join(OUT, `${tag}-1e-exam-profile.png`) });
    pass(`${tag}: Enter on an exam profile opens its rehearsal in Practice > Questions`);

    await openPalette("Zephyr guide in a course");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Zephyr guide in a course" }).first()).toBeVisible();
    await expect(page.locator(".course-tabs")).toBeVisible();
    await page.screenshot({ path: join(OUT, `${tag}-2-guide.png`) });
    pass(`${tag}: Enter on a guide with a course opens it in that course`);

    await openPalette("Zephyr loose guide");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Zephyr loose guide" }).first()).toBeVisible();
    await expect(page.locator(".course-tabs")).toHaveCount(0);
    pass(`${tag}: Enter on a guide with no course opens it outside any course`);

    await openPalette("Zephyr question bank");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Make questions" })).toBeVisible();
    await expect(page.getByText("Zephyr question bank").first()).toBeVisible();
    await page.screenshot({ path: join(OUT, `${tag}-3-collection.png`) });
    pass(`${tag}: Enter on a question collection opens it`);

    await openPalette("Zephyr study sheet");
    await input.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByText("SYNTHETIC artifact body.").first()).toBeVisible();
    await page.screenshot({ path: join(OUT, `${tag}-4-artifact.png`) });
    pass(`${tag}: ArrowDown then Enter on an artifact opens it`);
    await page.close();
  }

  assert.deepEqual(errors, []);
  console.log(`Palette proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
