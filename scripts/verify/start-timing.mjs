// Start timing: ms from navigation to the page heading after a reload, per landing page,
// measured in-page with requestAnimationFrame (Playwright locator polling adds up to 500 ms).
// Usage: LUMEN_URL=http://127.0.0.1:5242/ node scripts/verify/start-timing.mjs [backup.lumen.zip]
// Serve a production build first (never port 5173). Synthetic data only.
import { chromium } from "playwright";
const b = await chromium.launch({ headless: true, channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const p = await ctx.newPage();
await p.goto(process.env.LUMEN_URL || "http://127.0.0.1:5242/"); await p.locator("main h1, main h2").first().waitFor();
if (process.argv[2]) {
  await p.getByRole("button", { name: /Settings & backup/ }).first().click();
  await p.locator("input[type=file]").setInputFiles(process.argv[2]);
  const also = p.getByRole("checkbox", { name: /Also use this backup/ }); if (await also.count()) await also.check();
  await p.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await p.getByText(/Backup imported/).first().waitFor({ timeout: 120000 }); await p.waitForTimeout(3000);
}
await ctx.addInitScript(() => { const s = []; window.__s = s; const tick = () => { const m = document.querySelector("main"); s.push([Math.round(performance.now()), m ? (m.querySelector("h1,h2")?.textContent || "main:" + m.textContent.slice(0, 20)) : "no main"]); if (performance.now() < 3000) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
for (const [label, nav] of [["Today", /^Today$/], ["Practice", /^Practice$/], ["Progress", /^Progress$/], ["Library", /^Library$/], ["Settings", /Settings & backup/]]) {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    await p.getByRole("button", { name: nav }).first().click(); await p.waitForTimeout(600);
    await p.reload(); await p.waitForTimeout(3200);
    const s = await p.evaluate(() => window.__s);
    const hit = s.find(([, x]) => x && x !== "no main" && !String(x).startsWith("main:") && x !== "Loading…");
    runs.push(hit ? hit[0] : -1);
  }
  console.log(label, "ms from navigation to page heading:", runs.join(", "));
}
await b.close();
