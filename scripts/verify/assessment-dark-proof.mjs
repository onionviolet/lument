import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { openSidebarPage } from "./sidebar-nav.mjs";
const LUMEN_ORIGIN = (process.env.LUMEN_URL || "http://127.0.0.1:5181").replace(
  /\/$/,
  "",
);
// Synthetic backup built from the current model: one source-bound collection
// and one submitted test scoring 1/2 (the old proof reused another proof's
// download, which is no longer produced).
async function fixture() {
  const result = await build({
    stdin: {
      sourcefile: "assessment-dark-fixture.ts",
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
    import { blank } from './src/model';
    import { newItem, saveCollection, startRun, answerRun, submitRun } from './src/assessment';
    import { exportBackup } from './src/backup';
    let w = blank();
    const text = 'SYNTHETIC signals passage.';
    w.sources.push({ id: 'source-a', title: 'SYNTHETIC source', location: '', author: 'fixture', kind: 'text', current: 'r1', missing: false, revisions: [{ id: 'r1', text, original: text, name: 'fixture.txt', created: 1, modified: 1 }] });
    const binding = { id: 'source-a', revision: 'r1', title: 'SYNTHETIC source', excerpt: text };
    const q = (id) => ({ ...newItem(binding), id, prompt: 'SYNTHETIC signals ' + id, options: [{ id: 'a', text: 'Alpha', rationale: 'Supported' }, { id: 'b', text: 'Beta', rationale: 'Wrong' }], key: ['a'], explanation: 'Alpha is supported.' });
    const c = { id: 'collection-a', title: 'Authored signals', items: [q('q1'), q('q2')], updated: 1 };
    w = saveCollection(w, c);
    w = startRun(w, c, 'test', c.items, 0, 1000);
    const run = w.assessmentRuns.at(-1);
    w = answerRun(w, run.id, 'q1', ['a'], 1100);
    w = answerRun(w, run.id, 'q2', ['b'], 1200);
    w = submitRun(w, run.id, 1300);
    export default (await exportBackup(w, async () => undefined)).blob;
  `,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  return (
    await import(
      "data:text/javascript;base64," +
        Buffer.from(result.outputFiles[0].text).toString("base64")
    )
  ).default;
}
await mkdir("work", { recursive: true });
await mkdir("outputs", { recursive: true });
const backupPath = "work/assessment-dark-fixture.lumen.zip";
await writeFile(backupPath, new Uint8Array(await (await fixture()).arrayBuffer()));
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const ctx = await browser.newContext({
  viewport: { width: 1200, height: 900 },
});
const p = await ctx.newPage();
p.on("dialog", (d) => (d.type() === "prompt" ? d.accept("CLEAR") : d.accept()));
const results = [],
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
async function saved() {
  await p.waitForTimeout(350);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
}
async function nav(label) {
  await openSidebarPage(p, label);
}
async function observe(name) {
  const styles = await p.evaluate(() => {
    function rgb(s) {
      return (
        s
          .match(/[\d.]+/g)
          ?.slice(0, 3)
          .map(Number) || []
      );
    }
    function luminance(c) {
      return c
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    }
    return [
      ...document.querySelectorAll(
        "h1,.assessment-question .choice-option,.assessment-question .feedback,.primary,.muted",
      ),
    ]
      .filter(
        (e) =>
          e.getBoundingClientRect().width && e.getBoundingClientRect().height,
      )
      .map((e) => {
        let bg = e;
        while (
          bg.parentElement &&
          getComputedStyle(bg).backgroundColor === "rgba(0, 0, 0, 0)"
        )
          bg = bg.parentElement;
        const color = getComputedStyle(e).color,
          background = getComputedStyle(bg).backgroundColor,
          a = luminance(rgb(color)),
          b = luminance(rgb(background));
        return {
          text: e.textContent.trim().slice(0, 65),
          color,
          background,
          contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        };
      });
  });
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  expect(styles.every((s) => s.contrast >= 4.5)).toBe(true);
  results.push({ name, status: "passed", samples: styles });
}
try {
  await p.goto(`${LUMEN_ORIGIN}/`);
  await saved();
  await nav("Settings & backup");
  await p
    .locator("input[type=file]")
    .setInputFiles(backupPath);
  await p.getByRole("checkbox", { name: /Also use this backup/ }).check();
  await p
    .getByRole("button", { name: "Restore validated backup", exact: true })
    .click();
  await saved();
  await p.getByRole("button", { name: "Toggle theme", exact: true }).click();
  await saved();
  await p.reload();
  await saved();
  expect(await p.locator("html").getAttribute("data-theme")).toBe("dark");
  results.push({
    name: "Dark theme toggle persists across reload",
    status: "passed",
  });
  await nav("Question collections");
  await p
    .getByRole("button", {
      name: /Authored signals · test · 1\/2/,
      exact: true,
    })
    .click();
  await observe("Desktop assessment choices and submitted feedback");
  await p.screenshot({
    path: "outputs/lumen-assessment-dark-desktop.png",
    fullPage: false,
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await observe("390px assessment choices and submitted feedback");
  await p.screenshot({
    path: "outputs/lumen-assessment-dark-phone.png",
    fullPage: true,
  });
  await p.setViewportSize({ width: 1200, height: 900 });
  await p
    .getByRole("button", { name: "Back to question collections", exact: true })
    .click();
  await p
    .getByRole("button", { name: "Edit questions and keys", exact: true })
    .click();
  await observe("Dark authoring inputs and key controls");
  await p.screenshot({
    path: "outputs/lumen-assessment-dark-editor.png",
    fullPage: false,
  });
  expect(errors).toEqual([]);
  console.log(
    results.map((r) => ({
      name: r.name,
      status: r.status,
      minContrast: r.samples
        ? Math.min(...r.samples.map((s) => s.contrast))
        : undefined,
    })),
  );
} catch (e) {
  results.push({ name: "failure", status: "failed", detail: e.stack });
  console.error(e);
  process.exitCode = 1;
} finally {
  await writeFile(
    "outputs/assessment-dark-verification.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        results,
        errors,
        scope:
          "isolated synthetic Chrome context; sampled text contrast and layout only, not full accessibility acceptance",
      },
      null,
      2,
    ),
  );
  await browser.close();
}
