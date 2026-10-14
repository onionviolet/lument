// F33: two tabs opened at once on a fresh profile both end up with the stored
// workspace instead of one showing a blank workspace with a storage error.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const base = process.env.LUMEN_URL || "http://127.0.0.1:5181/";
const runs = Number(process.env.RUNS || 5);
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const results = [];
try {
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext();
    const [a, b] = await Promise.all([ctx.newPage(), ctx.newPage()]);
    await Promise.all([a.goto(base), b.goto(base)]);
    const state = async (p) => {
      await expect(p.locator(".save-bar")).toContainText(
        /Saved on this device|Storage unavailable|Not saved/,
      );
      return {
        status: (
          await p.locator(".save-bar [role=status]").textContent()
        ).trim(),
      };
    };
    const [sa, sb] = await Promise.all([state(a), state(b)]);
    // Demo seeds share titles, so the status is the signal; titles confirm content.
    const shown = async (p) => {
      await p
        .locator(".sidebar")
        .getByRole("button", { name: "Study sets", exact: true })
        .click();
      return p.locator(".set-title-button h3").allTextContents();
    };
    const [ta, tb] = await Promise.all([shown(a), shown(b)]);
    const ok =
      /Saved on this device/.test(sa.status) &&
      /Saved on this device/.test(sb.status) &&
      ta.length > 0 &&
      ta.join("|") === tb.join("|");
    results.push({
      run: i + 1,
      ok,
      a: sa.status,
      b: sb.status,
      setsA: ta.length,
      setsB: tb.length,
    });
    console.log(ok ? "✓" : "✗", JSON.stringify(results.at(-1)));
    await ctx.close();
  }
  await writeFile(
    "outputs/two-tab-seed-verification.json",
    JSON.stringify({ date: new Date().toISOString(), base, results }, null, 2) +
      "\n",
  );
  if (results.some((r) => !r.ok)) process.exitCode = 1;
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
