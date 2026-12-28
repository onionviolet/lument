// Run after npm run build. MOD1: in several dialogs Esc closes, Tab and Shift+Tab stay inside, and
// focus returns to the opener (Keyboard shortcuts has no text field, the case that used to drop focus
// to the page). IMP1: the card import shows an error when a file cannot be read, says "Showing 50 of N
// cards" when capped, and asks before Esc, a click outside or the close button discards pasted text.
// Fresh in-memory Chrome context with the default sample data only. Port 5253 (never 5173, 5192,
// 5195). Output: work/proof-output/modal-keys/.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const port = Number(process.env.LUMEN_MODAL_KEYS_PORT || 5253);
assert.ok(![5173, 5192, 5195].includes(port), "Use an isolated preview port.");
const origin = `http://127.0.0.1:${port}`;
const OUT = resolve(process.env.LUMEN_PROOF_OUT || "work/proof-output/modal-keys");
await mkdir(OUT, { recursive: true });
const checks = [], errors = [];
const pass = (label) => { checks.push(label); console.log("PASS", label); };
let browser, server;

const insideDialog = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return !!a && !!a.closest("[role=dialog]");
});
const label = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return a ? `${a.tagName}${a.getAttribute("aria-label") ? "[" + a.getAttribute("aria-label") + "]" : ""}` : "none";
});
// Tab and Shift+Tab many times: focus must always be inside the dialog.
async function stays(page, tag, name) {
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press(key);
      assert.ok(await insideDialog(page), `${tag}: ${name}: ${key} #${i + 1} left the dialog (focus on ${await label(page)})`);
    }
  }
}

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
    await page.goto(origin);
    await expect(page.locator(".save-bar")).toContainText("Saved on this device", { timeout: 8000 });
    const snap = (n) => page.screenshot({ path: join(OUT, `${tag}-${n}.png`) });

    // A dialog opened from `open`, closed with Esc, with focus back on `opener`.
    async function cycle(name, opener, open, extra) {
      await opener.focus();
      await open();
      const dialog = page.getByRole("dialog", { name });
      await dialog.waitFor();
      assert.ok(await insideDialog(page), `${tag}: ${name}: focus is not inside the dialog on open (on ${await label(page)})`);
      pass(`${tag}: ${name}: focus starts inside the dialog`);
      await snap(name.toLowerCase().replace(/\W+/g, "-"));
      await stays(page, tag, name);
      pass(`${tag}: ${name}: Tab and Shift+Tab stay inside`);
      if (extra) await extra(dialog);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      pass(`${tag}: ${name}: Esc closes`);
      await expect(opener).toBeFocused();
      pass(`${tag}: ${name}: focus returns to the opener`);
    }

    const searchButton = page.getByRole("banner").getByRole("button", { name: "Search", exact: true });
    // Keyboard shortcuts: the dialog with only a Close button.
    const anchor = page.locator("main button, #workspace-side button").filter({ visible: true }).first();
    await cycle("Keyboard shortcuts", anchor, () => page.keyboard.press("?"));

    // Quick capture, opened with its keyboard shortcut from the sidebar's own button.
    const capture = page.getByRole("button", { name: "Quick capture", exact: true }).last();
    await cycle("Quick capture", capture, () => capture.click());
    // Command palette from its shortcut.
    await cycle("Open", searchButton, () => page.keyboard.press("Control+k"));

    // Card import, from a new set.
    await page.keyboard.press("Control+k");
    await page.getByLabel("Search commands and titles").fill("Create set");
    await page.keyboard.press("Enter");
    await page.getByLabel("Title", { exact: true }).fill("Modal keys proof set");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const importer = page.getByRole("dialog", { name: "Import cards" });
    await importer.waitFor();
    const text = importer.getByLabel("Import text");
    // The Editor page has its own opener for the importer; close and reopen to learn it.
    await page.keyboard.press("Escape");
    await expect(importer).toHaveCount(0);
    pass(`${tag}: Import cards: Esc on an empty paste closes with no question`);
    const importButton = page.getByRole("button", { name: /^Import/ }).first();
    await cycle("Import cards", importButton, () => importButton.click());

    // IMP1 (c): a non-empty paste asks before it is discarded.
    await importButton.click();
    await importer.waitFor();
    await text.fill("Alpha\tOne\nBeta\tTwo");
    const ask = page.getByRole("dialog", { name: "Discard this import?" });
    await page.keyboard.press("Escape");
    await ask.waitFor();
    await snap("discard-ask");
    assert.ok(await insideDialog(page), "focus is not in the discard question");
    await stays(page, tag, "Discard this import?");
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);
    await expect(importer).toBeVisible();
    await expect(text).toHaveValue("Alpha\tOne\nBeta\tTwo");
    pass(`${tag}: Esc with pasted text asks; Esc on the question keeps the import and the text`);
    await page.mouse.click(4, 4); // the backdrop
    await ask.waitFor();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(importer).toBeVisible();
    await expect(text).toHaveValue("Alpha\tOne\nBeta\tTwo");
    pass(`${tag}: a click outside with pasted text asks; Cancel keeps the text`);
    await importer.getByRole("button", { name: "Close dialog" }).click();
    await ask.waitFor();
    await ask.getByRole("button", { name: "Discard text" }).click();
    await expect(importer).toHaveCount(0);
    await expect(ask).toHaveCount(0);
    await expect(importButton).toBeFocused();
    pass(`${tag}: Discard text closes the import and focus returns to the opener`);

    // IMP1 (a): a file that cannot be read says so and keeps the paste.
    await importButton.click();
    await importer.waitFor();
    await text.fill("Keep\tMe");
    await page.evaluate(() => { File.prototype.text = () => Promise.reject(new Error("Permission denied")); });
    await importer.locator("input[type=file]").setInputFiles({ name: "deck.tsv", mimeType: "text/tab-separated-values", buffer: Buffer.from("A\tB") });
    await expect(importer.getByRole("alert")).toContainText("Could not read deck.tsv: Permission denied");
    await expect(text).toHaveValue("Keep\tMe");
    await snap("read-error");
    pass(`${tag}: an unreadable file shows "Could not read deck.tsv" and keeps the paste`);
    await page.evaluate(() => { delete File.prototype.text; });
    await importer.locator("input[type=file]").setInputFiles({ name: "deck.tsv", mimeType: "text/tab-separated-values", buffer: Buffer.from("Fine\tCard") });
    await expect(text).toHaveValue("Fine\tCard");
    await expect(importer.getByRole("alert")).toHaveCount(0);
    pass(`${tag}: choosing the same file again reads it and clears the error`);

    // IMP1 (b): 50 cards show no note; 60 cards say "Showing 50 of 60 cards".
    const rows = (n) => Array.from({ length: n }, (_, i) => `Term ${i + 1}\tDefinition ${i + 1}`).join("\n");
    await text.fill(rows(50));
    await importer.getByRole("button", { name: "Preview import", exact: true }).click();
    await expect(importer.locator(".preview-list > div")).toHaveCount(50);
    await expect(importer.getByText(/^Showing 50 of/)).toHaveCount(0);
    pass(`${tag}: exactly 50 cards list 50 and show no cap note`);
    await text.fill(rows(60));
    await importer.getByRole("button", { name: "Preview import", exact: true }).click();
    await expect(importer.locator(".preview-list > div")).toHaveCount(50);
    await expect(importer.getByText("Showing 50 of 60 cards. All 60 will be added.")).toBeVisible();
    await expect(importer.getByRole("button", { name: "Add 60 cards", exact: true })).toBeVisible();
    await snap("capped-preview");
    pass(`${tag}: 60 cards list 50 and say "Showing 50 of 60 cards"; Add 60 cards`);
    await importer.getByRole("button", { name: "Add 60 cards", exact: true }).click();
    await expect(importer).toHaveCount(0);
    pass(`${tag}: Add closes the import with no discard question`);
    await page.close();
  }

  assert.deepEqual(errors, []);
  console.log(`Modal keys proof passed ${checks.length} checks. Output: ${OUT}`);
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  await browser?.close(); server?.kill();
}
