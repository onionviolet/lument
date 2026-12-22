// D2 trial: Desk standalone (#desk) vs Desk inside the study shelf, same fixture, same task.
// Task: open Number theory, put Q2 at the top, drill Q2 and neighbours through to Finish, return, reload.
// Usage: npm run build, then node scripts/verify/study-shelf-desk-walk.mjs [width height]
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { chromium, fresh } from "../../src/desk/walk/common.mjs";
import { preview } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
const width = Number(process.argv[2] || 1440), height = Number(process.argv[3] || 900);
const viewport = { width, height };
const phone = width < 700;
const out = `work/ui-rethink/desk-${width}`;
await mkdir(out, { recursive: true });
const port = 5292, base = `http://127.0.0.1:${port}/`;
const server = await preview({ preview: { host: "127.0.0.1", port, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });
const result = {};
setTimeout(() => { console.log("watchdog", JSON.stringify(result)); process.exit(3); }, 480000);

async function walk(kind) {
  const r = result[kind] = {};
  const { ctx, page: first } = await fresh(browser, base, viewport);
  await first.waitForTimeout(3000);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); await first.close();
  const errors = []; p.on("pageerror", e => errors.push(String(e)));
  const cap = n => p.screenshot({ path: `${out}/${kind}-${n}.png`, animations: "disabled" });
  await p.goto("about:blank");
  await p.goto(base + (kind === "standalone" ? "#desk&course=c-num" : "?shell=study"));
  await p.evaluate(() => { window.walkClicks = 0; document.addEventListener("click", () => window.walkClicks++, true); });
  if (kind === "shelf") {
    if (phone) await p.locator(".shelf-toggle").click();
    await p.locator(".shelf section[aria-labelledby=shelf-courses]").getByRole("button", { name: "Number theory (synthetic)" }).click();
  }
  const desk = p.locator(kind === "shelf" ? ".desk.embedded" : ".desk");
  await expect(desk.locator(".desk-shelf")).toBeAttached();
  const q2 = p.locator("#guide-item-Q2");
  await expect(q2).toBeAttached();
  await p.evaluate(() => document.fonts.ready);
  const current = desk.locator('.desk-shelf a[aria-current="true"] b');
  await q2.evaluate(item => item.scrollIntoView({ block: "start" }));
  await expect(current).toHaveText("Q2", { useInnerText: false });
  await p.waitForTimeout(300);
  await cap("1-reading-q2");
  r.mains = await p.locator("main").count();
  // The reading column must use the width it has, not a desktop track.
  r.readWidth = Math.round((await desk.locator(".desk-read").boundingBox()).width);
  expect(r.readWidth).toBeGreaterThan(width < 700 ? width - 60 : 500);
  if (phone) {
    // The outline is reachable by touch and closes again.
    await desk.locator(".desk-shelf-toggle").click();
    await expect(desk.locator(".desk-shelf")).toBeInViewport();
    await desk.locator('.desk-shelf a', { hasText: "Q2" }).first().click();
    await expect(desk.locator(".desk-shelf")).not.toBeInViewport();
    await expect(current).toHaveText("Q2");
  }
  const before = (await q2.boundingBox()).y;
  const drillButton = phone ? p.locator(".desk-quick-drill") : p.locator(".desk-drill.primary");
  await drillButton.click();
  await expect(p.locator(".desk-drillbox .desk-way-head")).toContainText("from Q2");
  r.clicksToDrill = await p.evaluate(() => window.walkClicks);
  await cap("2-drill");
  let answered = 0;
  for (;;) {
    if (kind === "shelf" && !phone && answered === 0) {
      // Keyboard inside the shelf: Desk's number and Enter keys still reach the drill.
      await p.keyboard.press("1");
      await expect(p.locator(".desk-option").first()).toHaveAttribute("aria-checked", "true");
      await p.keyboard.press("Enter");
      r.keyboardAnswer = true;
    } else {
      await p.locator(".desk-option").first().click();
      await p.locator(".desk-drill-actions .primary", { hasText: "Check" }).click();
    }
    await expect(p.locator(".desk-feedback")).toBeVisible();
    answered++;
    const action = p.locator(".desk-drill-actions .primary");
    const finish = (await action.innerText()).includes("Finish");
    await action.click();
    if (finish) break;
    expect(answered).toBeLessThan(6);
  }
  await expect(current).toHaveText("Q2");
  const after = (await q2.boundingBox()).y;
  r.answered = answered; r.q2Before = before; r.q2After = after; r.delta = Math.abs(after - before);
  expect(r.delta).toBeLessThanOrEqual(4);
  await expect.poll(() => desk.locator(".desk-shelf").evaluate(el => getComputedStyle(el).opacity)).toBe("1");
  await p.waitForTimeout(1500);
  await cap("3-returned");
  // The app page itself must not scroll under an embedded Desk; only its columns scroll.
  r.pageScrollY = await p.evaluate(() => scrollY);
  r.pageOverflow = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  expect(r.pageScrollY).toBe(0);
  console.log(kind, "returned");
  // All rules, colour contrast included. The guide's figures are script-less sandboxed iframes that
  // axe cannot enter (it waits on them forever), so it runs in the top frame only; figure insides are not scanned.
  const axe = await new AxeBuilder({ page: p }).include(".desk").include(kind === "shelf" ? ".shelf" : ".desk").setLegacyMode(true).options({ iframes: false }).analyze();
  r.axe = axe.violations.map(v => v.id + ":" + v.nodes.length);
  expect(r.axe).toEqual([]);
  console.log(kind, "axe done");
  // Cold relaunch at the root: both should reopen Q2.
  const n = await ctx.newPage(); n.setDefaultTimeout(8000); await p.close();
  await n.goto("about:blank");
  await n.goto(base + (kind === "standalone" ? "#desk" : ""));
  await expect(n.locator(".desk .desk-shelf")).toBeAttached();
  const spotNow = () => n.locator('.desk-shelf a[aria-current="true"] b').textContent();
  r.relaunchSpot = await spotNow();
  expect(r.relaunchSpot).toBe("Q2");
  // Read again after scroll-follow has had time to run: the spot and Q2's place hold.
  await n.waitForTimeout(1200);
  r.relaunchSpotLater = await spotNow();
  r.relaunchQ2 = (await n.locator("#guide-item-Q2").boundingBox()).y;
  expect(r.relaunchSpotLater).toBe("Q2");
  expect(Math.abs(r.relaunchQ2 - after)).toBeLessThanOrEqual(8);
  await n.screenshot({ path: `${out}/${kind}-4-relaunch.png`, animations: "disabled" });
  if (kind === "shelf") {
    // Adjacent case: the course's other sections are one click away and the Guide comes back at Q2.
    const bar = n.locator(".location-bar");
    await bar.getByRole("button", { name: "Readings" }).click();
    await expect(n.locator(".desk")).toHaveCount(0);
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Readings");
    await n.screenshot({ path: `${out}/${kind}-5-readings.png`, animations: "disabled" });
    await bar.locator("button").first().click();
    await expect(n.locator(".desk.embedded .desk-shelf")).toBeAttached();
    await expect(n.locator('.desk-shelf a[aria-current="true"] b')).toHaveText("Q2", { useInnerText: false });
    r.readingsAndBack = true;
  }
  r.errors = errors;
  await ctx.close();
}
try {
  await walk("standalone");
  await walk("shelf");
  console.log("PASS", JSON.stringify(result));
} finally {
  await writeFile(`${out}/result.json`, JSON.stringify(result, null, 1));
  await browser.close(); server.httpServer.close();
}
process.exit(0);
