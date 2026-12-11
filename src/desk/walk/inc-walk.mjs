// Incumbent: from the course guide at Q2, practise the questions written from the guide, then get back to Q2.
import { chromium, fresh } from "./common.mjs";
const vp = JSON.parse(process.argv[2] || '{"width":1280,"height":860}'); const tag = process.argv[3] || "desk";
const b = await chromium.launch({ channel: "chrome", headless: true });
const { page } = await fresh(b, "http://127.0.0.1:5261/", vp);
const log = []; let nav = 0;
const click = async (loc, what) => { await loc.first().click(); nav++; log.push(what); await page.waitForTimeout(700); };
await page.evaluate(() => { location.hash = "#page=courses&course=c-num"; }); await page.reload(); await page.waitForTimeout(1500);
await page.screenshot({ path: `work/walk/inc-1-open-${tag}.png` });
await page.locator("#guide-item-Q2").scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
await page.screenshot({ path: `work/walk/inc-2-reading-${tag}.png` });
if (vp.width < 700) { const t = page.getByRole("button", { name: "Toggle navigation" }); }
await click(page.getByRole("button", { name: "Quizzes", exact: true }), "Quizzes tab");
await click(page.getByRole("button", { name: /Number theory · Remainders\s+14/ }), "collection tile (lands on Make questions)");
await click(page.getByRole("button", { name: /Start practice/ }), "Start practice (10)");
await page.screenshot({ path: `work/walk/inc-3-drill-${tag}.png` });
let answered = 0;
for (let i = 0; i < 14; i++) {
  const opts = page.locator("main").getByText(/^Synthetic option 1$/);
  if (await opts.count()) { await opts.first().click(); await page.getByRole("button", { name: "Check answer" }).click(); answered++; }
  await page.waitForTimeout(300);
  const next = page.getByRole("button", { name: /^(Next question|Next|Skip for now)$/ });
  const fin = page.getByRole("button", { name: /Finish|Submit|See results|End practice/ });
  if (await next.count() && await next.first().isEnabled()) { await next.first().click(); await page.waitForTimeout(300); continue; }
  if (await fin.count()) { await fin.first().click(); await page.waitForTimeout(800); const c = page.getByRole("button", { name: /Submit anyway|Finish anyway|Yes/ }); if (await c.count()) await c.first().click(); break; }
}
await page.waitForTimeout(1000);
await page.screenshot({ path: `work/walk/inc-4-results-${tag}.png`, fullPage: false });
const txt = await page.locator("main").innerText();
log.push("answered " + answered);
const miss = page.locator("main").getByRole("link", { name: /Q2|guide/i }).or(page.locator("main").getByRole("button", { name: /Open in guide|Q2/ }));
log.push("miss links " + await miss.count());
if (await miss.count()) { await click(miss, "miss link to guide block"); }
await page.waitForTimeout(800);
const box = await page.locator("#guide-item-Q2").boundingBox().catch(() => null);
await page.screenshot({ path: `work/walk/inc-5-return-${tag}.png` });
console.log(JSON.stringify({ navClicks: nav, log, url: page.url(), q2Box: box, resultsHead: txt.slice(0, 900) }, null, 1));
await b.close();
