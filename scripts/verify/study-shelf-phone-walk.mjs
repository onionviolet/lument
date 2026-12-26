// Study shelf on a phone: 390x844 with touch. Continue, flip, return, through the drawer.
// Usage: npm run build, then node scripts/verify/study-shelf-phone-walk.mjs
import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { chromium, fresh } from "../../src/desk/walk/common.mjs";
import { preview } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
const out = "work/ui-rethink/phone";
await mkdir(out, { recursive: true });
const port = 5293, base = `http://127.0.0.1:${port}/`;
const viewport = { width: 390, height: 844 };
const server = await preview({ preview: { host: "127.0.0.1", port, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });
const r = {};
setTimeout(() => { console.log("watchdog", JSON.stringify(r)); process.exit(3); }, 300000);
const skim = p => p.locator(".rehearsal-card-bar p").innerText().then(t => t.replace(/\s+/g, " "));
try {
  // Restore the fixture in a desktop-size context, then study in a touch phone context on the same origin storage.
  const { ctx: setup, page: s } = await fresh(browser, base, { width: 1280, height: 850 });
  await s.waitForTimeout(3000);
  const state = await setup.storageState({ indexedDB: true });
  await setup.close();
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, colorScheme: "light", storageState: state });
  let p = await ctx.newPage(); p.setDefaultTimeout(8000);
  const shot = async n => { await expect(p.locator("main .page-loading")).toHaveCount(0); await p.screenshot({ path: `${out}/${n}.png`, animations: "disabled" }); };
  const drawer = async () => { await p.locator(".shelf-toggle").tap(); await expect(p.locator(".shelf.open")).toBeInViewport(); };
  await p.goto(base + "?shell=study");
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
  await expect(p.locator(".shelf-bar")).toBeVisible();
  await expect(p.locator(".shelf")).not.toBeInViewport();
  await shot("1-launch");
  await drawer();
  await shot("2-drawer");
  const ax = await new AxeBuilder({ page: p }).include(".shelf").include(".shelf-bar").analyze();
  r.axeDrawer = ax.violations.map(v => v.id + ":" + v.nodes.length);
  r.tapTargetsUnder44 = await p.locator(".shelf.open button:visible").evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent.trim().slice(0, 30) || b.getAttribute("aria-label")));
  expect(r.tapTargetsUnder44).toEqual([]);

  // Flip a card set: the drawer closes and the card is on screen.
  await p.getByRole("button", { name: "Flip cards in Organelles (synthetic)" }).tap();
  await expect(p.locator(".shelf.open")).toHaveCount(0);
  await expect(p.locator("main .flashcard")).toBeInViewport();
  await p.locator("main .flashcard").tap();
  r.flipSession = new URL(p.url()).hash;
  await shot("3-flip");

  // Lesson, skim to 3, detour to Settings, come back.
  await drawer();
  await p.locator(".shelf section[aria-labelledby=shelf-lessons]").getByRole("button", { name: "Study lab lessons" }).tap();
  await expect(p.getByRole("button", { name: "Next" })).toBeInViewport();
  await p.getByRole("button", { name: "Next" }).tap(); await p.getByRole("button", { name: "Next" }).tap();
  r.skimBefore = await skim(p);
  await shot("4-lesson");
  await drawer();
  await p.getByRole("button", { name: "Workshop" }).tap();
  await p.getByRole("menuitem", { name: /Settings and backup/ }).tap();
  await expect(p.getByRole("heading", { name: "Settings & backup", level: 1 })).toBeVisible();
  await expect(p.locator(".shelf.open")).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Back to Study lab lessons" })).toBeInViewport();
  await shot("5-settings-back");
  await p.getByRole("button", { name: "Back to Study lab lessons" }).tap();
  r.skimAfterBack = await skim(p);
  expect(r.skimAfterBack).toBe(r.skimBefore);

  // Relaunch, then Continue to the flipped set.
  await p.waitForTimeout(1500);
  const n = await ctx.newPage(); n.setDefaultTimeout(8000); await p.close(); p = n;
  await p.goto("about:blank"); await p.goto(base);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
  r.relaunchSkim = await skim(p);
  expect(r.relaunchSkim).toBe(r.skimBefore);
  await expect(p.locator(".shelf-bar-here")).toHaveText("Study lab lessons");
  await drawer();
  await p.locator("[aria-labelledby=shelf-continue] .shelf-place", { hasText: "Organelles" }).tap();
  await expect(p.locator("main .flashcard")).toBeInViewport();
  r.continueSameSession = new URL(p.url()).hash === r.flipSession;
  expect(r.continueSameSession).toBe(true);
  await shot("6-continue-flip");
  r.horizontalOverflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  // Guide course by touch: open it in the shelf, go to Q2 through Contents, drill to Finish,
  // flip a card set, then come back through Continue to Q2.
  await drawer();
  await p.locator(".shelf section[aria-labelledby=shelf-courses]").getByRole("button", { name: "Number theory (synthetic)" }).tap();
  const desk = p.locator(".desk.embedded");
  await expect(desk.locator(".desk-shelf")).toBeAttached();
  await desk.locator(".desk-shelf-toggle").tap();
  await expect(desk.locator(".desk-shelf")).toBeInViewport();
  await desk.locator(".desk-shelf a", { hasText: "Q2" }).first().tap();
  await expect(desk.locator(".desk-shelf")).not.toBeInViewport();
  const spot = desk.locator('.desk-shelf a[aria-current="true"] b');
  await expect(spot).toHaveText("Q2", { useInnerText: false });
  await desk.locator(".desk-quick-drill").tap();
  let answered = 0;
  for (;;) {
    await p.locator(".desk-option").first().tap();
    await p.locator(".desk-drill-actions .primary", { hasText: "Check" }).tap();
    await expect(p.locator(".desk-feedback")).toBeVisible();
    answered++;
    const action = p.locator(".desk-drill-actions .primary");
    const finish = (await action.innerText()).includes("Finish");
    await action.tap();
    if (finish) break;
    expect(answered).toBeLessThan(6);
  }
  r.deskAnswered = answered;
  await expect(spot).toHaveText("Q2", { useInnerText: false });
  await shot("7-desk-after-drill");
  await drawer();
  await p.getByRole("button", { name: "Flip cards in Organelles (synthetic)" }).tap();
  await expect(p.locator("main .flashcard")).toBeInViewport();
  await drawer();
  await p.locator("[aria-labelledby=shelf-continue] .shelf-place", { hasText: "Number theory" }).tap();
  await expect(p.locator(".desk.embedded .desk-shelf")).toBeAttached();
  await p.waitForTimeout(1200);
  r.deskReturnSpot = await p.locator('.desk-shelf a[aria-current="true"] b').textContent();
  expect(r.deskReturnSpot).toBe("Q2");
  r.deskQ2InView = await p.locator("#guide-item-Q2").isVisible() && (await p.locator("#guide-item-Q2").boundingBox()).y < 844;
  expect(r.deskQ2InView).toBe(true);
  r.deskPageScrollY = await p.evaluate(() => scrollY);
  await shot("8-desk-returned");
  await ctx.close();
  console.log("PASS", JSON.stringify(r));
} finally {
  await writeFile(`${out}/result.json`, JSON.stringify(r, null, 1));
  await browser.close(); server.httpServer.close();
}
process.exit(0);
