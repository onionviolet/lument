// Browser proof: a cut text preview says so and says the whole file is kept.
// Run `npm run build` first. Serves dist/ on port 5255 (never 5173) and uses
// isolated in-memory Chrome contexts with synthetic text only. Not human acceptance.
//   node scripts/verify/preview-cut-proof.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { expect } from "@playwright/test";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PREVIEW_CUT_PORT || 5255);
if ([5173, 5192, 5195].includes(port)) throw new Error("Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
const OUT = process.env.LUMEN_PREVIEW_CUT_OUT || "work/proof-output/preview-cut";
await mkdir(OUT, { recursive: true });
let passed = 0;
const pass = (label) => { passed++; console.log("PASS", label); };

// Synthetic text of an exact length.
const filler = (n, tag) => {
  const unit = `${tag} synthetic sentence for the preview check. `;
  return unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
};
const LONG = 23410;
const longText = filler(LONG - 4, "Capture") + "TAIL";
assert.equal(longText.length, LONG);
const SHORT = filler(300, "Short");

const pageBody = filler(4000, "Reading");
const extracted = `Page 1\n${pageBody}`;
const draft = {
  id: "req-preview-1", courseId: "c1", fingerprint: "a".repeat(64), status: "pending",
  assignments: [{ date: "2026-12-10", topic: "Week 1", title: "Synthetic reading", scope: "", pdfPages: "1" }],
  source: {
    id: "src-1", title: "Synthetic reading", location: "synthetic-reading.pdf", author: "", kind: "PDF",
    missing: false, current: "rev-1",
    revisions: [{
      id: "rev-1", text: extracted, original: "data:application/pdf;base64,JVBERi0xLjQK", name: "synthetic-reading.pdf",
      created: 1, modified: 1,
      extraction: { adapter: "pdfjs", version: "synthetic", warnings: [], pages: [{ number: 1, text: pageBody }] },
    }],
  },
};
await mkdir("work", { recursive: true });
const tmp = await mkdtemp(resolve("work/preview-cut-proof-"));
const bundled = await build({ stdin: { sourcefile: "preview-cut-fixture.ts", resolveDir: process.cwd(), loader: "ts", contents: `
  import { blank } from './src/model';
  import { exportBackup } from './src/backup';
  const w = blank();
  w.courses = [{ id: 'c1', title: 'SYN 1000 · Preview course', subject: 'x', description: '', objectives: [], questionCollectionIds: [] }];
  w.readingImports = [${JSON.stringify(draft)}];
  export default (await exportBackup(w, async () => undefined)).blob;
` }, bundle: true, platform: "node", format: "esm", write: false, external: ["node:*"] });
const blob = (await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"))).default;
const backup = join(tmp, "synthetic-preview-cut.lumen.zip");
await writeFile(backup, new Uint8Array(await blob.arrayBuffer()));

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const errors = [];
let code = 1;
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(origin)).ok) break; } catch {}
    if (server.exitCode !== null) throw new Error(`Preview exited early; is port ${port} in use?`);
    await sleep(200);
  }
  for (const [name, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    // Quick capture.
    {
      const page = await (await browser.newContext({ viewport })).newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(origin + "/");
      await page.getByRole("button", { name: "Quick capture" }).last().click();
      const dialog = page.getByRole("dialog");
      const input = dialog.locator("input[type=file]").first();
      await input.setInputFiles({ name: "long-note.txt", mimeType: "text/plain", buffer: Buffer.from(longText) });
      const note = dialog.locator(".preview-note");
      await note.waitFor();
      assert.equal((await note.innerText()).trim(), "Showing the first 5,000 of 23,410 characters. The whole file is kept.");
      const shown = (await dialog.locator(".capture-preview").innerText()).length;
      assert.ok(shown <= 5000 && shown > 4900, `preview length ${shown}`);
      assert.ok(!(await dialog.locator(".capture-preview").innerText()).includes("TAIL"));
      const box = await note.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width, "note fits the viewport");
      pass(`${name}: Quick capture names the cut with real numbers`);
      await note.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${name}-1-capture-long.png` });

      await input.setInputFiles({ name: "short-note.txt", mimeType: "text/plain", buffer: Buffer.from(SHORT) });
      await dialog.getByText("short-note").first().waitFor();
      await page.waitForFunction(() => document.querySelector(".capture-preview")?.textContent?.startsWith("Short"));
      assert.equal(await dialog.locator(".preview-note").count(), 0);
      pass(`${name}: Quick capture shows no note for a short file`);
      await page.screenshot({ path: `${OUT}/${name}-2-capture-short.png` });
      await page.context().close();
    }
    // Reading import review.
    {
      const page = await (await browser.newContext({ viewport, serviceWorkers: "block" })).newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(String(e)));
      const saved = async () => { await page.waitForTimeout(400); await expect(page.locator(".save-bar")).toContainText("Saved on this device"); };
      await page.goto(origin + "/"); await saved();
      await openSidebarPage(page, "Settings & backup");
      await page.locator("input[type=file]").first().setInputFiles(backup);
      await page.getByRole("button", { name: "Restore validated backup", exact: true }).click(); await saved();
      await page.goto(origin + "/"); await saved();
      await openSidebarPage(page, "Sources & notes");
      await page.getByRole("button", { name: /Review synthetic-reading\.pdf/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("Preview extracted text").click();
      const note = dialog.locator(".preview-note");
      await note.waitFor();
      const total = extracted.length.toLocaleString("en-US");
      assert.equal((await note.innerText()).trim(), `Showing the first 1,400 of ${total} characters. The whole file is kept.`);
      pass(`${name}: reading import preview names the cut (${total} characters)`);
      await note.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${name}-3-reading-import.png` });
      await page.context().close();
    }
  }
  assert.deepEqual(errors, []);
  pass("no page errors");
  console.log(`${passed} checks passed`);
  code = 0;
} catch (e) {
  console.error(e);
} finally {
  await browser.close();
  server.kill();
  await rm(tmp, { recursive: true, force: true });
  process.exit(code);
}
