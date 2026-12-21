import { execFileSync } from "node:child_process";
import { expect } from "@playwright/test";
import { preview } from "vite";
import { chromium, fresh } from "./common.mjs";

const out = "work/n4-captures";
const base = "http://127.0.0.1:5263/";
const cases = [
  { id: "Q2", format: "category-sort", label: "Drag-and-drop categories" },
  { id: "Q3", format: "options-table", label: "Options table" },
  { id: "Q4", format: "hotspot", label: "Image hotspot" },
];

function geometry(item) {
  return item.evaluate(el => {
    const reader = el.closest(".desk-read");
    const panel = document.querySelector(".desk-panel").getBoundingClientRect();
    return { width: panel.width, height: panel.height, left: panel.left, top: panel.top,
      readerWidth: reader.clientWidth, scroll: reader.scrollTop, itemY: el.getBoundingClientRect().top };
  });
}

function stationary(before, current) {
  expect(current.readerWidth).toBe(before.readerWidth);
  expect(Math.abs(current.scroll - before.scroll)).toBeLessThanOrEqual(4);
  expect(Math.abs(current.itemY - before.itemY)).toBeLessThanOrEqual(4);
}

// Hold a token at the edge of the phone sheet. The panel must keep scrolling under a still pointer.
async function checkEdgeDrag(page, panel) {
  const grip = panel.getByRole("button", { name: "Drag Left patch, or select to place" });
  await grip.evaluate(el => el.scrollIntoView({ block: "center" }));
  const handle = await grip.boundingBox();
  const bounds = await panel.boundingBox();
  const x = handle.x + handle.width / 2;
  const top = await panel.evaluate(el => el.scrollTop);
  await page.mouse.move(x, handle.y + handle.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(x, bounds.y + bounds.height - 25, { steps: 6 });
    await expect(panel.locator(".category-preview")).toBeVisible();
    await expect.poll(() => panel.evaluate(el => el.scrollTop)).toBeGreaterThan(top + 24);
  } finally {
    await page.mouse.up();
  }
}

async function answer(panel, format) {
  const check = panel.getByRole("button", { name: "Check answer", exact: true });
  await expect(check).toBeDisabled();
  if (format === "category-sort") {
    for (const [patch, tone] of [["Left patch", "Dark"], ["Right patch", "Light"]]) {
      await panel.getByRole("button", { name: patch, exact: true }).click();
      await panel.getByRole("button", { name: tone, exact: true }).click();
    }
  } else if (format === "options-table") {
    await panel.getByRole("radio", { name: "Left patch: Dark" }).check();
    await expect(check).toBeDisabled();
    await panel.getByRole("radio", { name: "Right patch: Light" }).check();
  } else {
    const image = panel.locator(".diagram.placing img");
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBe(200);
    const size = await image.boundingBox();
    await image.click({ position: { x: size.width / 4, y: size.height / 2 } });
  }
  await check.click();
  await expect(panel.locator(".quiz-result h3")).toContainText("✓ Correct");
}

async function walk(browser, viewport) {
  const { page, ctx } = await fresh(browser, base, viewport, out + "/desk-wide.lumen.zip");
  try {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.waitForTimeout(3000); // The shell finishes restoring its workspace after its save bar changes.
    await page.goto("about:blank");
    await page.goto(base + "#desk&course=strip-course");
    const panel = page.locator(".desk-panel");
    const shelf = page.locator(".desk-shelf");
    const phone = viewport.width === 390;
    await expect(panel.locator(".desk-explore")).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    for (const { id, format, label } of cases) {
      const item = page.locator("#guide-item-" + id);
      const current = shelf.locator('a[aria-current="true"] b');
      const capture = state => page.screenshot({ path: `${out}/${viewport.width}-${format}-${state}.png` });
      await item.evaluate(el => el.scrollIntoView({ block: "start" }));
      await expect(current).toHaveText(id);
      if (phone) await panel.locator(".desk-sheet-handle").click();
      await expect(panel.locator(".desk-ways li").first()).toContainText(label);
      if (phone) await panel.locator(".desk-sheet-handle").click();

      const before = await geometry(item);
      expect(before.scroll).toBeGreaterThan(0);
      await capture("reading");
      const start = panel.locator(phone ? ".desk-quick-drill" : ".desk-explore > .desk-drill");
      await page.evaluate(() => {
        window.deskStartClicks = 0;
        window.countDeskClick = () => window.deskStartClicks++;
        document.addEventListener("click", window.countDeskClick, true);
      });
      await start.click();
      await expect(panel.locator(".quiz-card .badge").first()).toContainText(label);
      const clicks = await page.evaluate(() => {
        document.removeEventListener("click", window.countDeskClick, true);
        return window.deskStartClicks;
      });
      expect(clicks).toBe(1);
      await expect.poll(() => shelf.evaluate(el => getComputedStyle(el).opacity)).toBe("0.3");
      const wide = await geometry(item);
      stationary(before, wide);
      if (phone) {
        expect(wide.top).toBeCloseTo(0, 0);
        expect(wide.height).toBeCloseTo(viewport.height, 0);
      } else {
        expect(wide.width).toBeGreaterThan(before.width);
        expect(wide.left).toBeLessThan(before.left);
      }
      // The task leads: no clock or study tools above it, and its first control is on screen.
      await expect(panel.locator(".quiz-timer")).toHaveCount(0);
      await expect(panel.locator(".quiz-mark-controls")).toBeHidden();
      const control = format === "category-sort" ? panel.getByRole("button", { name: "Left patch", exact: true })
        : format === "options-table" ? panel.getByRole("radio", { name: "Left patch: Dark" }) : panel.locator(".diagram.placing img");
      const seen = await control.boundingBox(), bar = await panel.locator(".quiz-bar").boundingBox();
      expect(seen.y + seen.height).toBeLessThanOrEqual(bar.y);
      await capture("wide");
      if (phone && format === "category-sort") await checkEdgeDrag(page, panel);
      await answer(panel, format);
      stationary(before, await geometry(item));
      await panel.locator(".quiz-bar").getByRole("button", { name: "Next", exact: true }).click();
      const options = panel.getByRole("radiogroup", { name: "Answer choices" });
      await expect(options).toBeVisible();
      const narrow = await geometry(item);
      if (phone) expect(narrow.height).toBeLessThan(wide.height);
      else expect(narrow.width).toBe(before.width);
      stationary(before, narrow);
      await capture("narrow");
      await options.getByRole("radio", { name: /Dark/ }).click();
      await panel.getByRole("button", { name: /^Check/ }).click();
      await expect(panel.locator(".desk-feedback")).toContainText("Right.");
      await panel.getByRole("button", { name: new RegExp("^Back to " + id) }).click();
      await expect(item).toBeFocused();
      const returned = await geometry(item);
      stationary(before, returned);
      expect(returned.width).toBe(before.width);
      expect(returned.height).toBe(before.height);
      await expect.poll(() => shelf.evaluate(el => getComputedStyle(el).opacity)).toBe("1");
      await capture("returned");

      // Also leave directly from the wide question, with no intervening narrow render.
      await start.click();
      await expect(panel.locator(".quiz-card")).toBeVisible();
      await panel.getByRole("button", { name: "Back to " + id, exact: true }).click();
      await expect(item).toBeFocused();
      const direct = await geometry(item);
      stationary(before, direct);
      expect(direct.width).toBe(before.width);
      expect(direct.height).toBe(before.height);
      await expect(page.locator(".desk-save")).toHaveText("Saved on this device");
      await page.reload();
      await expect(current).toHaveText(id);
      await expect(shelf.locator(`a[href="#guide-item-${id}"] .desk-dot`)).toHaveClass("desk-dot ok");
      console.log(JSON.stringify({ viewport, format, clicks, before, wide, narrow, returned, direct,
        delta: Math.abs(returned.itemY - before.itemY), correctAfterReload: true }));
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
}

execFileSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/desk/desk-wide-fixture.test.ts"], {
  env: { ...process.env, DESK_WIDE_PROOF_OUT: out }, stdio: "inherit",
});
const server = await preview({ preview: { host: "127.0.0.1", port: 5263, strictPort: true } });
try {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const viewport of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) await walk(browser, viewport);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
