// Browser: serve the built app on port 5194. Native: build the isolated Tauri proof bundle.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
function pdf(pageTexts) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageTexts.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pageTexts.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let i = 0; i < pageTexts.length; i++) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    const stream = pageTexts[i]
      ? `BT /F1 16 Tf 50 700 Td (${pageTexts[i].replace(/[\\()]/g, "\\$&")}) Tj ET`
      : "";
    objects.push(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
  }
  let text = "%PDF-1.4\n",
    offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(text));
    text += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const offset = Buffer.byteLength(text);
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  return Buffer.from(text);
}

const fixture = pdf(
  Array.from({ length: 8 }, (_, index) => `Gesture fixture page ${index + 1}`),
);
const viewportSelector = ".pdf-scroll-viewport";
const zoomSelector = 'select[aria-label="Zoom"]';

function exercise() {
  const viewport = document.querySelector(".pdf-scroll-viewport");
  const page = viewport.querySelector('.page[data-page-number="3"]');
  const clip = viewport.getBoundingClientRect();
  const start = page.getBoundingClientRect();
  const x = clip.left + clip.width * 0.42;
  const y = Math.max(start.top, clip.top) + 110;
  const point = [
    (x - start.left) / start.width,
    (y - start.top) / start.height,
  ];
  const target = document.elementFromPoint(x, y);
  if (!viewport.contains(target)) throw Error("Gesture point is offscreen");
  window.gestureProof = {
    x,
    y,
    measure() {
      const r = page.getBoundingClientRect();
      return {
        xError: r.left + r.width * point[0] - x,
        yError: r.top + r.height * point[1] - y,
        zoom: document.querySelector('select[aria-label="Zoom"]').value,
        left: viewport.scrollLeft,
        top: viewport.scrollTop,
      };
    },
    gesture(type, scale, outside = false) {
      // GestureEvent is not constructible in WKWebView. Supply the fields that
      // the real event carries and exercise the same DOM dispatch path.
      const event = Object.assign(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
        }),
        { scale },
      );
      return !(outside ? document.body : target).dispatchEvent(event);
    },
  };
  return [x, y];
}

async function verifyWebKitEvents(evaluate) {
  const check = async (label, predicate) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(predicate)) {
        console.log("PASS", label);
        return;
      }
      await delay(50);
    }
    assert.fail(
      label +
        ": " +
        JSON.stringify(await evaluate(() => window.gestureProof.measure())),
    );
  };
  await evaluate(exercise);
  assert.equal(
    await evaluate(() => {
      const { gesture } = window.gestureProof;
      return (
        !gesture("gesturestart", 1, true) &&
        !gesture("gesturechange", 2) &&
        gesture("gesturestart", 1) &&
        gesture("gesturechange", 1.6) &&
        gesture("gestureend", 1.6, true)
      );
    }),
    true,
  );
  await check("WebKit event spread to 200%, anchored on the page", () => {
    const { zoom, xError, yError } = window.gestureProof.measure();
    return zoom === "2" && Math.abs(xError) <= 2 && Math.abs(yError) <= 2;
  });
  await evaluate(() => {
    const { gesture } = window.gestureProof;
    gesture("gesturestart", 1);
    gesture("gesturechange", 0.8);
    gesture("gestureend", 0.8);
  });
  await check("WebKit event pinch to 160%, anchored on the page", () => {
    const { zoom, xError, yError } = window.gestureProof.measure();
    return zoom === "1.6" && Math.abs(xError) <= 2 && Math.abs(yError) <= 2;
  });
}

async function native() {
  const dir = await mkdtemp(resolve("work/pdf-gesture-native-"));
  process.env.LUMEN_PROOF_DIR = dir;
  const { run } = await import("./tauri-driver.mjs");
  const app = spawn(
    resolve(
      "src-tauri/target/release/bundle/macos/Lumen Proof.app/Contents/MacOS/lumen-desktop",
    ),
    [],
    { stdio: "inherit" },
  );
  const evaluate = (fn) => run(`return (${fn})();`);
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const loaded = await run(
        "return !!document.querySelector('.sidebar');",
        2500,
      ).catch(() => false);
      if (loaded) break;
      if (attempt === 4) throw Error("Native proof workspace did not load");
      await delay(250);
    }
    await run(
      `
      const wait = async (fn) => {
        for (let i = 0; i < 250; i++) {
          const value = fn();
          if (value) return value;
          await new Promise((r) => setTimeout(r, 50));
        }
        throw Error("Timed out opening fixture: " + document.title);
      };
      const button = (text, root = document) => [...root.querySelectorAll("button")].find(e => e.textContent.trim() === text);
      (await wait(() => button("Sources & notes", document.querySelector(".sidebar") || document))).click();
      button("All workspace")?.click();
      const sources = [...document.querySelectorAll("button")].find(e => e.textContent.trim().startsWith("Sources ·"));
      sources?.click();
      await new Promise((r) => setTimeout(r, 100));
      const existing = [...document.querySelectorAll(".source-card h2")].find(e => /^Gesture fixture(\.pdf)?$/.test(e.textContent.trim()));
      if (existing?.closest("button")) existing.closest("button").click();
      else if (!button("Original page")) {
        (await wait(() => button("Add source"))).click();
        const input = await wait(() => document.querySelector("input[type=file]"));
        const file = new File([Uint8Array.from(atob("${fixture.toString("base64")}"), c => c.charCodeAt(0))], "Gesture fixture.pdf", { type: "application/pdf" });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        (await wait(() => { const b = button("Preserve document source"); return b && !b.disabled && b; })).click();
      }
      if (!document.querySelector("${viewportSelector}"))
        (await wait(() => button("Original page"))).click();
      const zoom = await wait(() => { const z = document.querySelector('${zoomSelector}'); return z && !z.disabled && z; });
      const choose = (element, value) => { element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); };
      choose(zoom, "1.25");
      choose(document.querySelector('select[aria-label="PDF page"]'), "3");
      const viewport = document.querySelector("${viewportSelector}");
      viewport.scrollIntoView({ block: "center" });
      await wait(() => viewport.querySelector('.page[data-page-number="3"] .textLayer')?.textContent.includes("Gesture fixture page 3"));
      return { gestureEvent: typeof GestureEvent, platform: navigator.platform };
    `,
      30000,
    ).then(console.log);
    await verifyWebKitEvents(evaluate);
  } finally {
    await run(
      'setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 100); return true;',
      2000,
    ).catch(() => app.kill());
  }
}

async function browser() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 900 },
    });
    page.setDefaultTimeout(9000);
    await page.goto("http://127.0.0.1:5194/");
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Sources & notes", exact: true })
      .click();
    await page.getByRole("button", { name: "Add source", exact: true }).click();
    await page.locator("input[type=file]").first().setInputFiles({
      name: "Gesture fixture.pdf",
      mimeType: "application/pdf",
      buffer: fixture,
    });
    await page
      .getByRole("button", { name: "Preserve document source" })
      .click();
    await page
      .getByRole("button", { name: "Original page", exact: true })
      .click();
    const zoom = page.locator(zoomSelector);
    const viewport = page.locator(viewportSelector);
    await zoom.selectOption("1.25");
    await page.getByLabel("PDF page", { exact: true }).selectOption("3");
    await viewport.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect(
      page.locator('.page[data-page-number="3"] .textLayer'),
    ).toContainText("Gesture fixture page 3");
    await verifyWebKitEvents((fn) => page.evaluate(fn));
    const [x, y] = await page.evaluate(exercise);
    await page.mouse.move(x, y);
    const measure = () => page.evaluate(() => window.gestureProof.measure());
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -27);
    await page.keyboard.up("Control");
    await expect(zoom).toHaveValue("2.1");
    assert.ok(Math.abs((await measure()).xError) <= 2);
    assert.ok(Math.abs((await measure()).yError) <= 2);
    const before = await measure();
    await page.mouse.wheel(65, 110);
    await expect
      .poll(async () => (await measure()).left)
      .toBeGreaterThan(before.left + 50);
    await expect
      .poll(async () => (await measure()).top)
      .toBeGreaterThan(before.top + 90);
    await expect(zoom).toHaveValue("2.1");
    await viewport.press("0");
    await expect(zoom).toHaveValue("page-width");
    await expect(
      page.locator('.page[data-page-number="3"] .textLayer'),
    ).toContainText("Gesture fixture page 3");
    console.log(
      "PASS Chromium pinch input, unmodified wheel pan on both axes, keyboard reset, selectable text layer",
    );
  } finally {
    await browser.close();
  }
}

if (process.argv.includes("--native")) await native();
else await browser();
