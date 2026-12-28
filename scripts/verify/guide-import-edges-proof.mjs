// Run after npm run build. Study guide import edges: bad files (invalid JSON, over the size limit, a
// wrong-schema sheet) each show a clear message and change nothing; the same good file can be imported
// again after a success (the picker empties, so the button is off until a file is picked); a message from
// an earlier attempt goes away when a new file is picked; the empty state says what a study sheet is and
// how to get one. Synthetic files only. Port 5256 (never 5173, 5192, 5195). Output:
// work/proof-output/guide-import-edges/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_GUIDE_EDGES_PORT || 5256);
assert.ok(![5173, 5192, 5195].includes(port), "Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
const SHEET = "studio/examples/number-theory-review.sheet.json";
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/guide-import-edges");
await mkdir(OUT, { recursive: true });
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const file = (name, text) => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });
const wrongSchema = file("wrong-schema.sheet.json", JSON.stringify({ hello: "world", questions: "none" }));
const notASheet = file("array.sheet.json", "[1, 2, 3]");
const invalidJson = file("broken.sheet.json", '{"schema": "lumen-study-sheet-2", "title": ');
// 5,000,001 bytes of padding: one over the 5 MB limit, whatever the content.
const oversize = file("huge.sheet.json", " ".repeat(5_000_001));
const bigReview = { name: "huge-review.md", mimeType: "text/markdown", buffer: Buffer.alloc(2_000_001, 97) };

try {
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(origin)).ok; } catch { await delay(100); } }
  assert.ok(ready, "preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const [tag, width, height] of [["desktop", 1280, 900], ["phone", 390, 844]]) {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" })).newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: join(OUT, `${tag}-${name}.png`), fullPage: true });
    await page.goto(origin);
    await expect(page.locator(".save-bar")).toContainText("Saved on this device");
    await openSidebarPage(page, "Study guides");

    const guideInput = page.getByLabel("Guide file");
    const reviewInput = page.getByLabel("Original review file");
    const button = page.getByRole("button", { name: /^(Import|Make) study guide$/ });
    const alert = page.locator("section.study-guides p[role=alert]");
    const status = page.locator("section.study-guides p[role=status]");
    const empty = page.locator("section.study-guides > p.muted").last();
    const noGuides = async () => {
      await expect(page.getByRole("list", { name: "Your study guides" })).toHaveCount(0);
      await expect(page.getByRole("list", { name: "Study guides in courses" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Undo last change" })).toHaveCount(0);
      await expect(empty).toContainText("No study guides yet");
    };
    const tryFile = async (f) => {
      await guideInput.setInputFiles(f);
      await expect(button).toBeEnabled();
      await button.click();
    };

    // 1. The empty state says what a study sheet is and how to get one, with no internal tool names.
    await noGuides();
    await expect(page.locator(".guide-import")).toContainText("review sheet or problem set with numbered questions");
    await expect(page.locator(".guide-import summary").first()).toHaveText("No sheet yet? Let an AI write one");
    const emptyText = await empty.innerText();
    assert.ok(!/studio|examples folder|MCP|render_|queue_/i.test(emptyText), "empty state names an internal tool: " + emptyText);
    await expect(button).toBeDisabled();
    await shot("1-empty-state");
    pass(`${tag}: the empty state explains a study sheet and where to get one, without internal names`);

    // 2. Invalid JSON.
    await tryFile(invalidJson);
    await expect(alert).toContainText("That guide file is not valid JSON.");
    await expect(button).toBeDisabled();
    await expect(guideInput).toHaveValue("");
    await noGuides();
    await shot("2-invalid-json");
    pass(`${tag}: invalid JSON says so, imports nothing and empties the picker`);

    // 3. Picking a new file clears the earlier message before anything is imported.
    await guideInput.setInputFiles(wrongSchema);
    await expect(alert).toHaveCount(0);
    await expect(status).toHaveCount(0);
    await expect(button).toBeEnabled();
    pass(`${tag}: picking another file clears the earlier message`);

    // 4. Wrong schema.
    await button.click();
    await expect(alert).toContainText("Not a valid study guide:");
    await expect(button).toBeDisabled();
    await noGuides();
    await shot("3-wrong-schema");
    pass(`${tag}: a wrong-schema sheet is named as not a valid study guide and imports nothing`);

    // 5. A JSON value that is not an object at all.
    await tryFile(notASheet);
    await expect(alert).toContainText("Not a valid study guide:");
    await noGuides();
    pass(`${tag}: a JSON array is refused with a message and imports nothing`);

    // 6. A file over 5 MB.
    await tryFile(oversize);
    await expect(alert).toContainText("huge.sheet.json is larger than 5 MB.");
    await expect(button).toBeDisabled();
    await noGuides();
    await shot("4-oversize");
    pass(`${tag}: a file over the 5 MB limit is named and imports nothing`);

    // 7. A good sheet with an oversize review file: refused as a whole.
    await guideInput.setInputFiles(SHEET);
    await reviewInput.setInputFiles(bigReview);
    await expect(alert).toHaveCount(0);
    await button.click();
    await expect(alert).toContainText("huge-review.md is larger than 2 MB.");
    await expect(reviewInput).toHaveValue("");
    await noGuides();
    pass(`${tag}: an oversize review file refuses the import and nothing is added`);

    // 8. A good file imports; the guide opens; back on the list the same file can be picked and imported again.
    await tryFile(SHEET);
    await expect(page.getByRole("heading", { name: "Unit 4 review, worked and checkable" }).first()).toBeVisible();
    await page.getByRole("button", { name: "← All study guides" }).click();
    await expect(page.locator(".guide-list").getByRole("button", { name: /Unit 4 review/ })).toHaveCount(1);
    await expect(guideInput).toHaveValue("");
    await expect(button).toBeDisabled();
    pass(`${tag}: after a good import the picker is empty and the button is off`);

    // 9. The same file again says it is already here, once, and the message goes away on the next pick.
    await tryFile(SHEET);
    await expect(page.getByRole("heading", { name: "Unit 4 review, worked and checkable" }).first()).toBeVisible();
    await expect(page.locator("section.study-guides p[role=status]").first()).toContainText("Nothing was added");
    await page.getByRole("button", { name: "← All study guides" }).click();
    await guideInput.setInputFiles(SHEET);
    await expect(status).toHaveCount(0);
    await expect(button).toBeEnabled();
    await button.click();
    await expect(page.getByRole("heading", { name: "Unit 4 review, worked and checkable" }).first()).toBeVisible();
    await page.getByRole("button", { name: "← All study guides" }).click();
    await expect(page.locator(".guide-list").getByRole("button", { name: /Unit 4 review/ })).toHaveCount(1);
    await shot("5-after-reimport");
    pass(`${tag}: the same file can be picked and imported again; still one guide`);

    // 10. Bad files with a guide present change nothing: one guide, one revision.
    await tryFile(wrongSchema);
    await expect(alert).toContainText("Not a valid study guide:");
    await tryFile(invalidJson);
    await expect(alert).toContainText("That guide file is not valid JSON.");
    await expect(page.locator(".guide-list").getByRole("button", { name: /Unit 4 review/ })).toHaveCount(1);
    await expect(page.locator(".guide-list").getByRole("button", { name: /Unit 4 review/ })).toContainText("revision 1");
    pass(`${tag}: bad files next to an existing guide leave it at one guide, revision 1`);
  }
  assert.deepEqual(errors, [], "page errors: " + errors.join("; "));
  console.log(`\n${checks.length} checks passed`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
}
