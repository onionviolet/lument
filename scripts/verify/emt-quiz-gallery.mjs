// Screenshots every item format in the quiz runner (dark first) and checks text contrast.
// Synthetic data only. LUMEN_URL=http://127.0.0.1:5192 node scripts/verify/emt-quiz-gallery.mjs
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
const base = (process.env.LUMEN_URL || "http://127.0.0.1:5192").replace(/\/$/, "");
const FIX = "work/emt-proof", OUT = "outputs/emt-gallery";
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const report = { contrast: [], shots: [] };
const lum = (c) => { const f = (v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
async function run(theme, viewport, label) {
  const ctx = await browser.newContext({ viewport, timezoneId: "America/New_York" });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  await page.waitForTimeout(500);
  const nav = async (n) => { const t = page.getByRole("button", { name: "Toggle navigation" }); if (await t.isVisible()) await t.click(); await page.locator("#workspace-side").getByRole("button", { name: n, exact: true }).click(); };
  await nav("Settings & backup");
  await page.locator("input[type=file]").setInputFiles(`${FIX}/emt-synthetic.lumen.zip`);
  const also = page.getByRole("checkbox", { name: /Also use this backup/ }); if (await also.count()) await also.check();
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await page.waitForTimeout(600);
  if (theme === "dark") await page.evaluate(() => document.querySelector('[aria-label="Toggle theme"]').click());
  await nav("Practice quizzes");
  await page.getByLabel("Quiz length").fill("60");
  await page.getByLabel("Quiz domain").selectOption({ label: "EMT · Primary Assessment (30)" });
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  const seen = new Set();
  for (let i = 0; i < 30 && seen.size < 7; i++) {
    const badge = (await page.locator(".quiz-card .badge").first().innerText()).split(" · ")[0];
    const key = badge.replace(/\W+/g, "-").toLowerCase();
    const first = !seen.has(key);
    if (first) { seen.add(key); await page.screenshot({ path: `${OUT}/${label}-${key}-question.png` }); report.shots.push(`${label}-${key}-question`); }
    const text = await page.locator(".quiz-card").innerText();
    if (/Choose one column/.test(text)) for (const r of await page.locator(".quiz-choice-table tbody tr").all()) await r.locator("input").first().check();
    else if (/Put every step|Build the list/.test(text)) { await page.keyboard.press("1"); await page.keyboard.press("1"); }
    else if (/Type the answer/.test(text)) await page.getByLabel("Your answer").fill("Colour");
    else await page.keyboard.press("2");
    await page.getByRole("button", { name: "Check answer" }).click();
    await expect(page.locator(".quiz-result")).toBeVisible();
    if (first) {
      await page.locator(".quiz-result").scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${label}-${key}-result.png` }); report.shots.push(`${label}-${key}-result`);
      if (seen.size === 1) {
        const pairs = await page.evaluate(() => {
          const bg = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; const m = c.match(/[\d.]+/g).map(Number); if (m.length === 3 || m[3] > 0.9) return m.slice(0, 3); } return [255, 255, 255]; };
          const sel = [".quiz-result", ".quiz-result h3", ".quiz-option.is-key", ".quiz-option.is-key .quiz-tag", ".quiz-option.is-wrong", ".quiz-option.is-wrong .quiz-tag", ".quiz-count", ".quiz-keys", ".quiz-timer", ".quiz-bar .primary", ".quiz-bar button", ".quiz-header .eyebrow", ".badge", ".quiz-cross", ".quiz-key"];
          return sel.flatMap((s) => { const el = document.querySelector(s); if (!el) return []; const cs = getComputedStyle(el); const fg = cs.color.match(/[\d.]+/g).map(Number).slice(0, 3); return [{ sel: s, fg, bg: bg(el), disabled: el.disabled }]; });
        });
        for (const p of pairs) report.contrast.push({ label, sel: p.sel, ratio: +ratio(p.fg, p.bg).toFixed(2), disabled: !!p.disabled });
      }
    }
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
  }
  report.formats = [...(report.formats || []), `${label}: ${[...seen].join(", ")}`];
  await ctx.close();
}

// New elements: case stem, image stem, unit label, note box, highlight chip, star.
async function extras(theme, viewport, label) {
  const ctx = await browser.newContext({ viewport, timezoneId: "America/New_York" });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  await page.waitForTimeout(500);
  const nav = async (n) => { const t = page.getByRole("button", { name: "Toggle navigation" }); if (await t.isVisible()) await t.click(); await page.locator("#workspace-side").getByRole("button", { name: n, exact: true }).click(); };
  await nav("Settings & backup");
  await page.locator("input[type=file]").setInputFiles(`${FIX}/extras-synthetic.lumen.zip`);
  const also = page.getByRole("checkbox", { name: /Also use this backup/ }); if (await also.count()) await also.check();
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await page.waitForTimeout(600);
  if (theme === "dark") await page.evaluate(() => document.querySelector('[aria-label="Toggle theme"]').click());
  await nav("Practice quizzes");
  await page.getByLabel("Quiz domain").selectOption({ label: "Extras (synthetic) (5)" });
  await page.getByLabel("Quiz length").fill("10");
  await page.getByRole("button", { name: "Start quiz", exact: true }).click();
  const measure = (extra = []) => page.evaluate((extra) => {
    const bg = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; const m = c.match(/[\d.]+/g).map(Number); if (m.length === 3 || m[3] > 0.9) return m.slice(0, 3); } return [255, 255, 255]; };
    const sel = [".quiz-case", ".quiz-case strong", ".quiz-prompt", ".quiz-mark-chip mark", ".quiz-mark-chip button", ".quiz-marks > button", ".quiz-notes summary", ".quiz-note-box", ".quiz-note-box textarea", ".quiz-unit", ".quiz-blank input", ".quiz-card .row button", ".quiz-result mark", ...extra];
    const out = sel.flatMap((s) => { const el = document.querySelector(s); if (!el) return []; const cs = getComputedStyle(el); const fg = cs.color.match(/[\d.]+/g).map(Number).slice(0, 3); return [{ sel: s, fg, bg: bg(el), disabled: el.disabled }]; });
    const root = getComputedStyle(document.documentElement);
    const hex = (v) => { const h = v.trim().replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
    const th = document.querySelector("[data-theme]") || document.documentElement;
    const cs = getComputedStyle(th);
    out.push({ sel: "::highlight(quiz-mark)", fg: hex(cs.getPropertyValue("--mark-fg")), bg: hex(cs.getPropertyValue("--mark-bg")) });
    return out;
  }, extra);
  for (let i = 0; i < 5; i++) {
    const text = await page.locator(".quiz-prompt").innerText();
    const kind = /case question/.test(text) ? "case" : /image question/.test(text) ? "image" : /calculation/.test(text) ? "numeric" : "plain";
    if (kind === "case" && !report.shots.includes(`${label}-case`)) {
      await page.evaluate(() => { const n = document.createTreeWalker(document.querySelector(".quiz-prompt > .rich"), NodeFilter.SHOW_TEXT).nextNode(); const r = document.createRange(); r.selectNodeContents(n); getSelection().removeAllRanges(); getSelection().addRange(r); });
      await page.getByRole("button", { name: "Highlight selected text" }).click();
      await page.getByText("Note on this question").click();
      await page.getByLabel("Your note").fill("SYNTHETIC note text for contrast.");
    }
    if (kind === "numeric") { await page.getByLabel("Your answer").fill("10"); await page.getByRole("button", { name: "Check answer" }).click(); }
    else { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press("2"); await page.getByRole("button", { name: "Check answer" }).click(); }
    await expect(page.locator(".quiz-result")).toBeVisible();
    const tag = `${label}-${kind}`;
    if (!report.shots.includes(tag)) {
      await page.screenshot({ path: `${OUT}/${tag}.png`, fullPage: true }); report.shots.push(tag);
      for (const p of await measure()) report.contrast.push({ label: `${label} ${kind}`, sel: p.sel, ratio: +ratio(p.fg, p.bg).toFixed(2), disabled: !!p.disabled });
    }
    await page.getByRole("button", { name: /^(Next|Finish)/ }).click();
  }
  await ctx.close();
}
await run("dark", { width: 1280, height: 900 }, "dark-desktop");
await run("dark", { width: 375, height: 812 }, "dark-phone");
await run("light", { width: 375, height: 812 }, "light-phone");
await extras("dark", { width: 1280, height: 900 }, "extras-dark-desktop");
await extras("dark", { width: 375, height: 812 }, "extras-dark-phone");
await extras("light", { width: 375, height: 812 }, "extras-light-phone");
await browser.close();
await writeFile("outputs/emt-quiz-gallery.json", JSON.stringify(report, null, 1));
const low = report.contrast.filter((c) => c.ratio < 4.5 && !c.disabled);
console.log("formats", report.formats);
console.log("measured", report.contrast.length, "pairs; shots", report.shots.length);
console.log("low contrast (<4.5):", JSON.stringify(low));
