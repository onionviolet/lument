import { pdf } from "./pdf-fixture.mjs";
// Browser proof for the source reader: reader bar, PDF page jump, menu dismissal,
// focus view, Chinese word card pin and Escape, and Cmd/Ctrl +/- zoom.
// Run `npm run build` first. Serves dist/ on port 5195 (never 5173) in an isolated
// in-memory Chrome context with synthetic sources only. Not human acceptance.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";

const port = Number(process.env.LUMEN_PROOF_PORT || 5195);
if (port === 5173) throw new Error("Refusing to use the real-data origin port 5173.");
const origin = `http://127.0.0.1:${port}`;
const mod = process.platform === "darwin" ? "Meta" : "Control";


let passed = 0;
async function step(label, fn) {
  await fn();
  passed++;
  console.log("PASS", label);
}

const server = spawn(
  "npx",
  ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: "ignore" },
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
let code = 1;
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (server.exitCode !== null) throw new Error(`Preview exited early; is port ${port} in use?`);
    await sleep(200);
  }
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin);
  const sidebar = page.locator("#workspace-side");
  const openSources = () => openSidebarPage(page, "Sources & notes");

  // Synthetic sources: a four-page PDF and a short Chinese text.
  await openSources();
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page.locator(".modal input[type=file]").first().setInputFiles({
    name: "Reader fixture.pdf",
    mimeType: "application/pdf",
    buffer: pdf(["Reader page 1", "Reader page 2", "Reader page 3", "Reader page 4"]),
  });
  await page.getByRole("button", { name: "Preserve document source" }).click();
  const bar = page.getByRole("group", { name: "Reading layout" });

  await step("reader bar shows view, page and size controls for a PDF", async () => {
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "Reading text" })).toBeVisible();
    await expect(bar.getByLabel("PDF page", { exact: true })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Increase source text size" })).toBeVisible();
  });

  await step("page jump: select, next and previous", async () => {
    const select = bar.getByLabel("PDF page", { exact: true });
    await select.selectOption("3");
    await expect(page.getByText("Reader page 3")).toBeVisible();
    await bar.getByRole("button", { name: "Next page" }).click();
    await expect(select).toHaveValue("4");
    await expect(bar.getByRole("button", { name: "Next page" })).toBeDisabled();
    await bar.getByRole("button", { name: "Previous page" }).click();
    await expect(select).toHaveValue("3");
  });

  await step("More menu closes on an outside press and on Escape", async () => {
    const more = page.locator(".reader-bar details.reader-more");
    await more.locator("summary").click();
    await expect(more).toHaveAttribute("open", "");
    await page.locator("h1, h2").first().click({ force: true });
    await expect(more).not.toHaveAttribute("open", "");
    await more.locator("summary").click();
    await expect(more).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(more).not.toHaveAttribute("open", "");
  });

  await step("Page layout menu in the original PDF view closes on Escape", async () => {
    await bar.getByRole("button", { name: "Original page", exact: true }).click();
    const layout = page.locator(".pdf-original details.reader-more, details.reader-more:has(> summary:text('Page layout'))").first();
    await layout.locator("summary").click();
    await expect(layout).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(layout).not.toHaveAttribute("open", "");
    await page.mouse.click(5, 5);
    await bar.getByRole("button", { name: "Reading text" }).click();
  });

  await step("focus view hides chrome; Escape with a menu open closes only the menu", async () => {
    await bar.getByRole("button", { name: "Focus view" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await expect(sidebar).toBeHidden();
    await expect(page.locator(".path-up")).toBeHidden();
    const more = page.locator(".reader-bar details.reader-more");
    await more.locator("summary").click();
    await page.keyboard.press("Escape");
    await expect(more).not.toHaveAttribute("open", "");
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
    await expect(sidebar).toBeVisible();
  });

  await step("leaving a source in focus view does not carry focus to the next source", async () => {
    await bar.getByRole("button", { name: "Focus view" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.goBack();
    await expect(bar).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
    await page.locator(".source-card", { hasText: "Reader fixture" }).first().click();
    await expect(bar).toBeVisible();
    await expect(page.locator(".path-up")).toBeVisible();
    await expect(bar.getByRole("button", { name: "Focus view" })).toHaveAttribute("aria-pressed", "false");
  });

  // Chinese text source.
  await page.locator(".path-up").click();
  await page.getByRole("button", { name: "Add source", exact: true }).click();
  await page.getByLabel("Title").fill("Reader Chinese fixture");
  await page.getByLabel("Original text").fill("我们学习中文。今天天气很好。");
  await page.getByRole("button", { name: "Preserve text source" }).click();

  await step("word card: hover glance, click pins, Escape closes without leaving focus view", async () => {
    await bar.getByRole("button", { name: "Chinese reading aid" }).click();
    const word = page.locator(".chinese-word").first();
    await expect(word).toBeVisible();
    await bar.getByRole("button", { name: "Focus view" }).click();
    await word.hover();
    await expect(page.locator(".word-card")).toBeVisible();
    await word.click();
    await expect(page.locator(".word-card[data-pinned]")).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(page.locator(".word-card[data-pinned]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".word-card")).toHaveCount(0);
    await expect(page.locator("body")).toHaveAttribute("data-source-focus", "");
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).not.toHaveAttribute("data-source-focus", "");
  });

  await step("Cmd/Ctrl +/- and 0 change the reading size", async () => {
    const size = () =>
      page.locator(".chinese-word").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    await page.locator(".chinese-word").first().click();
    await page.keyboard.press("Escape");
    const start = await size();
    await page.keyboard.press(`${mod}+=`);
    await expect.poll(size).toBeGreaterThan(start);
    await page.keyboard.press(`${mod}+-`);
    await page.keyboard.press(`${mod}+-`);
    await expect.poll(size).toBeLessThan(start);
    await page.keyboard.press(`${mod}+0`);
    await expect.poll(size).toBe(start);
  });

  await step("word card colours follow the dark theme", async () => {
    const colours = async () => {
      await page.locator(".chinese-word").first().click();
      const bg = await page.locator(".word-card").evaluate((el) => getComputedStyle(el).backgroundColor);
      await page.keyboard.press("Escape");
      return bg;
    };
    // Lumen starts dark.
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    const light = await colours();
    await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    const dark = await colours();
    assert.notEqual(light, dark);
  });

  const lessonContext = await browser.newContext({ viewport: { width: 390, height: 740 } });
  const lessonPage = await lessonContext.newPage();
  await lessonContext.addInitScript(() => {
    const lessonName = "L19_Fixture_Canvas词汇.md";
    const scanName = "Simplified L19.pinyin.json";
    const fixture = {
      [lessonName]: "# Lesson fixture\n\n{{处理|chǔ lǐ|handle a matter}}。",
      "L19_Fixture_词汇句型_悬停.md": [
        "# Vocabulary and patterns", "## 词汇",
        "{{处理|chǔlǐ|to take care of a problem; to manage a situation in an orderly way}}",
        "## 句型", "她会{{处理|chǔlǐ|handle}}这个问题。", "请先{{处理|chǔlǐ|handle}}这封信。",
      ].join("\n\n"),
      "L19_Fixture_朗读文本_悬停.md": "# Passage\n\n## 课文\n\n他们已经{{处理|chǔlǐ|handle}}了这件事。",
      // A plain 词汇 word list with no 词汇 heading: a teacher's list and the full book list.
      "L21_Plain_词汇_悬停.md": [
        "# Plain word list", "## Teacher's list", "{{关怀|guānhuái|warm solicitude; show care for}}",
        "## Full textbook list", "{{关怀|guānhuái|warm solicitude; show care for}}、{{寻找|xúnzhǎo|look for}}",
      ].join("\n\n"),
      "L21_Plain_朗读文本_悬停.md": "# Passage\n\n## 课文\n\n老人需要{{关怀|guānhuái|care}}。",
      [scanName]: JSON.stringify({
        title: "Synthetic scan",
        pages: [{
          number: 224, image: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==",
          lines: [{ text: "处理", boxes: [[.1, .1, .1, .1], [.2, .1, .1, .1]] }],
        }],
      }),
    };
    window.lumenDesktop = {
      ready: async () => {},
      onCapture: () => {},
      onFile: () => {},
      reader: {
        onOpen: () => {},
        onError: () => {},
        state: async () => ({ folder: "/synthetic", last: lessonName }),
        open: async (path) => ({ folder: "/synthetic", last: path }),
        list: async () => Object.keys(fixture).map((name) => ({ name, path: name, directory: false })),
        read: async (path) => fixture[path],
      },
    };
  });
  await lessonPage.goto(origin);

  await step("lesson vocabulary and examples show in mobile-width hover and keyboard details", async () => {
    const term = lessonPage.getByRole("article", { name: "Open lesson" }).first().getByRole("button", { name: /^处理:.*Textbook vocabulary note/s });
    await term.hover();
    const glimpse = lessonPage.getByRole("tooltip");
    await expect(glimpse).toContainText("to take care of a problem; to manage a situation in an orderly way");
    await expect(glimpse).toContainText("她会处理这个问题。");
    await expect(glimpse).not.toContainText("请先处理这封信。");
    const bounds = await glimpse.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 740);
    await term.focus();
    await lessonPage.keyboard.press("Enter");
    const details = lessonPage.getByRole("group", { name: "处理 details" });
    await expect(details).toContainText("handle a matter");
    await expect(details).toContainText("请先处理这封信。");
    await expect(details).toContainText("他们已经处理了这件事。");
    await expect(details).toContainText("CC-CEDICT");
    await lessonPage.keyboard.press("Tab");
    await expect(details.getByRole("button", { name: "Listen" })).toBeFocused();
    await lessonPage.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(term).toBeFocused();
  });

  await step("a scanned page uses the matching companion and restores the clean scan when aid is off", async () => {
    await expect(lessonPage.getByRole("navigation", { name: "Files in this lesson" })).toBeVisible();
    await lessonPage.getByRole("button", { name: "Browse lessons" }).click();
    await lessonPage.getByRole("button", { name: "Simplified L19", exact: true }).click();
    // Lesson files show as one group, with tabs over the open lesson.
    await expect(lessonPage.getByRole("list", { name: "L19 Fixture" })).toBeVisible();
    // Opening a file keeps the list open so another lesson stays one click away.
    await expect(lessonPage.getByRole("navigation", { name: "Lesson files" })).toBeVisible();
    await expect(lessonPage.getByRole("button", { name: "Simplified L19", exact: true })).toHaveAttribute("aria-current", "page");
    const term = lessonPage.getByRole("article", { name: "Open book section" }).getByRole("button", { name: /^处理:.*Textbook vocabulary note/s });
    await term.hover();
    await expect(lessonPage.getByRole("tooltip")).toContainText("她会处理这个问题。");
    await term.click();
    await expect(lessonPage.getByRole("group", { name: "处理 details" })).toContainText("CC-CEDICT");
    await lessonPage.getByRole("button", { name: "Chinese reading aid" }).first().click();
    await expect(term).toHaveCount(0);
    await expect(lessonPage.getByAltText("Textbook scan, printed page 224")).toBeVisible();
  });
  await step("a lesson whose word list is plain 词汇 still gives word help", async () => {
    // The lesson list stays open after the previous step opened a file.
    const browse = lessonPage.getByRole("button", { name: "Browse lessons" });
    if (await browse.isVisible()) await browse.click();
    await lessonPage.getByRole("list", { name: "L21 Plain" }).getByRole("button", { name: /朗读文本/ }).click();
    const term = lessonPage.getByRole("article").first().getByRole("button", { name: /^关怀:.*Textbook vocabulary note/s });
    await term.hover();
    await expect(lessonPage.getByRole("tooltip")).toContainText("warm solicitude; show care for");
  });
  await lessonContext.close();

  console.log(`${passed} reader checks passed`);
  code = 0;
} catch (error) {
  console.error("FAIL", error);
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
