// Actual production app, isolated browser contexts and synthetic content only.
import { chromium, webkit } from "playwright";
import { expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
const base = process.env.LUMEN_URL || "http://127.0.0.1:5197";
const fixture = JSON.parse(
  await readFile("scripts/verify/fixtures/category-sort-v1.json", "utf8"),
);
await mkdir("work/drag-tauri", { recursive: true });
const results = [];
async function journey(type, touch = false) {
  const browser = await type.launch(
    type === chromium
      ? { channel: "chrome", headless: true }
      : { headless: true },
  );
  const ctx = await browser.newContext({
    viewport: touch
      ? { width: 390, height: 844 }
      : { width: 1360, height: 940 },
    hasTouch: touch,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  console.log("START", touch ? "phone" : "desktop");
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.route(base + "/", (r) =>
      r.fulfill({ contentType: "text/html", body: "<html></html>" }),
    );
    await page.goto(base);
    await page.evaluate(
      (w) =>
        new Promise((resolve, reject) => {
          const r = indexedDB.open("lumen-learning", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("workspace");
          r.onsuccess = () => {
            const tx = r.result.transaction("workspace", "readwrite");
            tx.objectStore("workspace").put(w, "data");
            tx.oncomplete = () => {
              r.result.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      fixture,
    );
    await page.unroute(base + "/");
    await page.reload();
    const nav = async () => {
      const toggle = page.getByRole("button", { name: "Toggle navigation" });
      if (await toggle.isVisible()) await toggle.click();
      await page
        .locator("#workspace-side")
        .getByRole("button", { name: "Practice quizzes", exact: true })
        .click();
    };
    await page
      .getByRole("button", { name: "Resume SYNTHETIC sorting", exact: true })
      .click();
    const bucket = (id) => page.locator(`[data-category-target="${id}"]`);
    const token = (text) =>
      page.getByRole("button", { name: text, exact: true });
    await expect(
      bucket("angular").getByText("Circle token", { exact: true }),
    ).toBeVisible();
    // Tap selection survives runner clock rerenders, then moves and restores focus.
    await token("Circle token").click();
    await page.waitForTimeout(1200);
    await expect(token("Circle token")).toHaveAttribute("aria-pressed", "true");
    await bucket("round")
      .getByRole("button", {
        name: "Place selected token in Round",
        exact: true,
      })
      .click();
    await expect(
      bucket("round").getByText("Circle token", { exact: true }),
    ).toBeVisible();
    await expect(token("Circle token")).toBeFocused();
    await page
      .getByRole("button", { name: "Undo last move", exact: true })
      .click();
    await expect(
      bucket("angular").getByText("Circle token", { exact: true }),
    ).toBeVisible();
    await token("Circle token").click();
    await page.keyboard.press("Escape");
    await expect(token("Circle token")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // Real mouse movement, capture, hit testing and pointer-up, rather than dispatching a drop.
    const handle = page.getByRole("button", {
      name: "Drag Circle token, or select to place",
      exact: true,
    });
    await handle.scrollIntoViewIfNeeded();
    await bucket("round").scrollIntoViewIfNeeded();
    const a = await handle.boundingBox();
    const b = await bucket("round").boundingBox();
    if (!touch) {
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        b.x + b.width / 2,
        Math.max(160, b.y + Math.min(200, b.height - 30)),
        { steps: 15 },
      );
      console.log("DRAG", touch);
      await expect(page.locator(".category-preview")).toBeVisible();
      await expect(bucket("round")).toHaveClass(/category-over/);
      await page.mouse.up();
      await expect(
        bucket("round").getByText("Circle token", { exact: true }),
      ).toBeVisible();
      await expect(token("Circle token")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      results.push(
        "Real mouse drag, preview, destination highlighting and no accidental re-selection",
      );
      const h = await handle.boundingBox();
      await page.mouse.move(h.x + 20, h.y + 20);
      await page.mouse.down();
      await page.mouse.move(5, 5, { steps: 12 });
      await page.mouse.up();
      await expect(
        bucket("round").getByText("Circle token", { exact: true }),
      ).toBeVisible();
    } else {
      await token("Circle token").tap();
      await page
        .locator(".category-destinations")
        .getByRole("button", { name: "Round", exact: true })
        .tap();
      const session = await ctx.newCDPSession(page);
      // Both ends of a touch drag must be on screen, clear of the fixed action bar.
      await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const h = await handle.boundingBox();
      // Scroll the destination into reach before the touch drag.
      const dest = await bucket("angular").boundingBox();
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: h.x + 20, y: h.y + 20 }],
      });
      for (let i = 1; i <= 12; i++)
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: h.x + 20 + ((dest.x + 60 - h.x - 20) * i) / 12,
              y: h.y + 20 + ((dest.y + 60 - h.y - 20) * i) / 12,
            },
          ],
        });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(
        bucket("angular").getByText("Circle token", { exact: true }),
      ).toBeVisible();
      results.push(
        "Phone tap-to-place and touch drag via browser input events",
      );
      await token("Circle token").tap();
      await page
        .locator(".category-destinations")
        .getByRole("button", { name: "Round", exact: true })
        .tap();
    }
    await token("Triangle token").focus();
    await page.keyboard.press("Enter");
    await bucket("angular")
      .getByRole("button", {
        name: "Place selected token in Has corners",
        exact: true,
      })
      .focus();
    await page.keyboard.press("Enter");
    await token(
      "Square token with a deliberately long label to check wrapping on narrow screens",
    ).click();
    await page
      .locator(".category-destinations")
      .getByRole("button", { name: "Has corners", exact: true })
      .click();
    await expect(page.locator(".category-progress")).toHaveText(
      "3 of 3 tokens placed.",
    );
    await expect(page.locator(".save-bar")).toContainText(
      "Saved on this device",
    );
    await page.reload();
    // A reload returns straight to the running quiz; Today's Resume button is the fallback.
    const resume = page.getByRole("button", {
      name: "Resume SYNTHETIC sorting",
      exact: true,
    });
    await expect(resume.or(bucket("round"))).toBeVisible();
    if (await resume.isVisible()) await resume.click();
    await expect(
      bucket("round").getByText("Circle token", { exact: true }),
    ).toBeVisible();
    await expect(
      bucket("angular").getByText("Triangle token", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Check answer", exact: true })
      .click();
    await expect(page.getByRole("list", {name: "Response parts"})).toContainText(
      "Round: no corners",
    );
    await expect(page.locator(".category-handle:enabled")).toHaveCount(0);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator(".category-progress")).toHaveText(
      "0 of 3 tokens placed.",
    );
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
    )
      throw Error("Horizontal overflow");
    await page.screenshot({
      path: `work/drag-tauri/${touch ? "phone" : "desktop"}-sorting.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
    results.push(
      `${touch ? "Phone" : "Desktop"}: old partial answer, undo, Escape, keyboard, empty category, reload/resume, rationale, lock and question isolation`,
    );
  } catch (error) {
    await page.screenshot({
      path: `work/drag-tauri/failure-${touch}.png`,
      fullPage: true,
    });
    throw error;
  } finally {
    await browser.close();
  }
}
await journey(chromium);
await journey(chromium, true);
await writeFile(
  "work/drag-tauri/browser-proof.json",
  JSON.stringify({ results }, null, 2),
);
console.log(results.join("\n"));
