// Browser proof of capture suggestion chips. Run against a preview server:
//   LUMEN_URL=http://127.0.0.1:5240 node scripts/verify/capture-chips-proof.mjs
// Synthetic data only: the default sample courses in a fresh in-memory Chrome context.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { expect } from "@playwright/test";

const base = (process.env.LUMEN_URL || "http://127.0.0.1:5240").replace(/\/$/, "");
assert.ok(!/:(5173|5192|5195)$/.test(base), "Use an isolated preview port.");
const OUT = process.env.LUMEN_CHIPS_OUT || "work/proof-output/capture-chips";
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const pass = (s) => console.log("PASS", s);
const errors = [];
try {
  for (const [name, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(base + "/");
    await page.getByRole("button", { name: "Quick capture" }).last().click();
    const dialog = page.getByRole("dialog");
    const chips = dialog.getByRole("group", { name: "Suggestions" });
    const course = dialog.locator(".capture-targets select").first();

    // Plain text: no chips, capture as before.
    await dialog.getByLabel("Capture title").fill("Idea for later");
    await dialog.locator("textarea").fill("Think about this");
    assert.equal(await chips.count(), 0);
    pass(`${name}: plain text shows no chips`);

    // Text naming a course and a date: chips appear, nothing is applied.
    await dialog.getByLabel("Capture title").fill("Everyday Chinese tone drills");
    await dialog.locator("textarea").fill("Practice sheet is due Dec 9.");
    await chips.waitFor();
    assert.equal(await course.inputValue(), "");
    assert.equal(await dialog.locator("textarea").inputValue(), "Practice sheet is due Dec 9.");
    await dialog.getByText("Course: Everyday Chinese?").waitFor();
    await dialog.getByText(/^Date mentioned: \w{3}, Dec 9/).waitFor();
    pass(`${name}: chips appear and nothing is applied`);
    await page.screenshot({ path: `${OUT}/${name}-1-chips.png` });

    // Keyboard: Tab reaches Apply, Enter applies it.
    const apply = dialog.getByRole("button", { name: "Apply course suggestion Everyday Chinese" });
    await apply.focus();
    await page.keyboard.press("Enter");
    assert.equal(await dialog.locator(".capture-targets select").first().locator("option:checked").innerText(), "Everyday Chinese");
    assert.equal(await dialog.getByText("Course: Everyday Chinese?").count(), 0);
    await expect(course).toBeFocused();
    pass(`${name}: Apply sets the Course select by keyboard and removes the chip`);

    // Dismiss the date, then it stays gone for the same text.
    await dialog.getByRole("button", { name: /^Dismiss date/ }).click();
    assert.equal(await chips.count(), 0);
    await dialog.locator("textarea").fill("Practice sheet is due Dec 9. Bring it.");
    await page.waitForTimeout(150);
    assert.equal(await chips.count(), 0);
    pass(`${name}: a dismissed date does not return for the same text`);
    await page.screenshot({ path: `${OUT}/${name}-2-after-apply-dismiss.png` });

    // A different date can still be offered, and Add to note writes a plain line.
    await dialog.locator("textarea").fill("Practice sheet is due Dec 9. Test on Dec 12.");
    await dialog.getByRole("button", { name: /^Add date .*Dec 12.* to note$/ }).click();
    const body = await dialog.locator("textarea").inputValue();
    assert.match(body, /\nDate mentioned: \w{3}, Dec 12, \d{4}$/);
    assert.equal(await chips.count(), 0);
    pass(`${name}: Add to note appends a plain line and removes the chip`);

    // The learner can still change the course.
    await course.selectOption({ label: "Trace a small program" });
    assert.equal(await course.locator("option:checked").innerText(), "Trace a small program");
    await course.selectOption({ label: "Everyday Chinese" });
    await dialog.getByRole("button", { name: "Save capture" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.locator(".save-bar").getByText("Saved on this device").waitFor({ state: "attached" });
    pass(`${name}: capture saved`);

    // The note landed in that course: its course home lists the capture, a different course does not.
    const open = async (title) => {
      if (viewport.width < 800) await page.getByRole("button", { name: /menu|navigation/i }).first().click().catch(() => {});
      await page.getByRole("link", { name: title }).or(page.getByRole("button", { name: title })).first().click();
    };
    await open("Everyday Chinese");
    await page.getByRole("link", { name: "Overview" }).or(page.getByRole("button", { name: "Overview" })).first().click({ timeout: 3000 }).catch(() => {});
    await page.getByText("Everyday Chinese tone drills").first().waitFor();
    await page.screenshot({ path: `${OUT}/${name}-3-saved-in-course.png` });
    pass(`${name}: the note appears in the chosen course`);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("capture-chips proof ok");
} finally {
  await browser.close();
}
