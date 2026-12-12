// Build first. Every journey uses a fresh Chrome context and an isolated preview origin.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { preview } from "vite";
import { fresh } from "../../src/desk/walk/common.mjs";
import { openSidebarPage } from "./sidebar-nav.mjs";

const root = "studio/examples/rehearsal";
const out = "work/rehearsal/p6";
const base = "http://127.0.0.1:5266/";
const viewport = { width: 1280, height: 850 };
const manifest = JSON.parse(await readFile(root + "/study-lab.course.json", "utf8"));
const [vocabulary] = manifest.lessons;
const dispatch = await readFile(root + "/dispatch-handoff.md", "utf8");

await mkdir(out, { recursive: true });
const fixture = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "src/rehearsal/lesson.test.ts"], {
  stdio: "inherit", env: { ...process.env, REHEARSAL_PROOF_OUT: out },
});
if (fixture.status !== 0) throw new Error("Could not generate the matched Desk backup.");

const server = await preview({ preview: { host: "127.0.0.1", port: 5266, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });

const button = (page, name) => page.getByRole("button", { name, exact: true });
const card = page => page.getByRole("region", { name: "Current item" });
const cue = (page, term) => card(page).getByRole("heading", { name: term, exact: true });
const saved = page => expect(page.locator(".save-bar")).toContainText("Saved on this device");
const capture = (page, name) => page.screenshot({ path: out + "/" + name + ".png", animations: "disabled" });

async function controlled(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

async function openCourse(page, start = true) {
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await button(page, start ? "Start file study" : "Resume file study").click();
}

async function selectLesson(page, title) {
  await page.getByRole("group", { name: "Course lessons" }).getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function place(page, token, bin) {
  const sort = page.getByRole("region", { name: "Independent sort" });
  await sort.getByRole("button", { name: token, exact: true }).click();
  await sort.getByRole("button", { name: "Place selected token in " + bin, exact: true }).click();
  await expect(sort.getByRole("region", { name: bin, exact: true })).toContainText(token);
}

async function importFiles(page, files) {
  await page.locator(".rehearsal input[type=file]").setInputFiles(files);
}

async function journey() {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(10_000);
  const errors = [], localRequests = [];
  context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
  context.on("request", request => localRequests.push(request.url()));
  let page = await context.newPage();
  const progress = () => page.getByRole("region", { name: "Lesson progress" });
  try {
    await openCourse(page);
    await expect(cue(page, "预订")).toBeVisible();
    await controlled(page);
    await capture(page, "01-skim-from-today");
    for (const [index, word] of vocabulary.items.entries()) {
      await expect(cue(page, word.hanzi)).toBeVisible();
      await expect(card(page)).toContainText(word.meaning);
      if (["cai", "jiu"].includes(word.id)) await button(page, "Mark for repeat").click();
      if (index < vocabulary.items.length - 1) await page.keyboard.press("ArrowRight");
    }
    await expect(progress()).toContainText("12 of 12 seen");
    await expect(progress()).not.toContainText("unaided matches");
    await button(page, "Repeat marked (2)").click();
    await expect(cue(page, "才")).toBeVisible();
    await expect(page.locator(".rehearsal-list li")).toHaveCount(2);
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog").locator("#rehearsal-source-cai")).toBeFocused();
    await capture(page, "02-original-source");
    await page.keyboard.press("Escape");
    await expect(button(page, "Original source")).toBeFocused();
    await expect(cue(page, "才")).toBeVisible();
    await button(page, "Recall meaning").click();
    await expect(card(page).getByText("only then", { exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "What does this mean here?" }).fill("Not until");
    await button(page, "Check meaning").click();
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await button(page, "Next").click();
    await page.getByRole("textbox", { name: "What does this mean here?" }).fill("Already");
    await saved(page);
    await selectLesson(page, "Sort a dispatch handoff");
    await selectLesson(page, "At the train station");
    await expect(page.getByRole("textbox", { name: "What does this mean here?" })).toHaveValue("Already");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog").locator("#rehearsal-source-jiu")).toBeFocused();
    await button(page, "Back to study").click();
    await expect(page.getByRole("textbox", { name: "What does this mean here?" })).toHaveValue("Already");
    await button(page, "Check meaning").click();
    await expect(progress()).toContainText("1 assisted reveal");
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await saved(page);

    await selectLesson(page, "Sort a dispatch handoff");
    const bin = name => page.locator(".rehearsal-bins").getByRole("region", { name, exact: true });
    await expect(bin("North bin")).toContainText("Blue bag tag");
    await expect(bin("South bin")).toContainText("Gold tube tag");
    await button(page, "Gold tag").click();
    await expect(bin("North bin")).not.toContainText("bag");
    await expect(bin("South bin")).toContainText("Gold bag tag");
    await expect(bin("South bin")).toContainText("Gold tube tag");
    await expect(progress()).toContainText("2 of 2 worked examples seen");
    await capture(page, "03-change-one-tag");
    await button(page, "Try an independent sort").click();
    await expect(page.getByText("Gold bag tag", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Answer key", { exact: true })).toHaveCount(0);
    await place(page, "Blue case tag", "North bin");
    await expect(button(page, "Check placements")).toBeDisabled();
    await saved(page);
    await openSidebarPage(page, "Study");
    await expect(button(page, "Resume file study")).toBeVisible();
    await page.close();

    const changed = structuredClone(manifest);
    const altered = changed.lessons[0].items.find(word => word.id === "cai");
    const originalCopy = altered.exampleMeaning;
    altered.exampleMeaning = "It wasn’t until eight that I found the ticket gate.";
    changed.lessons[1].challenge.tokens.find(token => token.id === "case").label = "Gold case tag";
    changed.lessons[1].challenge.placements.case = "south";
    changed.lessons[1].challenge.reason = "All three tags are gold in this handoff, so everything goes South.";
    const malformed = structuredClone(changed);
    malformed.lessons[1].source = "dispatch-handoff.md#missing";
    const coursePath = out + "/study-lab.course.json";
    const sourcePath = out + "/dispatch-handoff.md";
    const invalidPath = out + "/invalid.course.json";
    await writeFile(coursePath, JSON.stringify(changed, null, 2) + "\n");
    await writeFile(sourcePath, dispatch + "\nRevision note: the second case now uses a gold tag.\n");
    await writeFile(invalidPath, JSON.stringify(malformed));
    await writeFile(out + "/file-change.txt", `Vocabulary copy changed\n- ${originalCopy}\n+ ${altered.exampleMeaning}\n\nIndependent case switched from blue/North to gold/South and the source gained the corresponding note.\n`);

    await context.setOffline(true);
    page = await context.newPage();
    await openCourse(page, false);
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
    await importFiles(page, [invalidPath, sourcePath]);
    await expect(page.locator(".rehearsal").getByRole("alert")).toContainText("Missing source dispatch-handoff.md#missing");
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await importFiles(page, [coursePath, sourcePath]);
    await expect(page.getByRole("region", { name: "Review course revision" })).toContainText("1 changed answer keys");
    await capture(page, "04-review-edit-offline");
    await button(page, "Save course revision").click();
    await expect(page.getByText(/finishing a sort on its original course revision/)).toBeVisible();
    await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
    await saved(page);
    await page.close();

    page = await context.newPage();
    await page.goto(base);
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    await expect(page.getByText(/finishing a sort on its original course revision/)).toBeVisible();
    await expect(page.getByText("Answer key", { exact: true })).toHaveCount(0);
    await capture(page, "05-resume-original-sort-offline");
    await place(page, "Gold envelope tag", "South bin");
    await place(page, "Gold parcel tag", "South bin");
    await button(page, "Check placements").click();
    await expect(page.getByText(/All placements matched before help/)).toBeVisible();
    await expect(progress()).toContainText("1 of 1 unaided sorts matched");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog")).not.toContainText("Revision note");
    await page.keyboard.press("Escape");
    await button(page, "Return to worked example").click();
    await expect(button(page, "Gold tag")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Use latest revision").click();
    await expect(button(page, "Gold tag")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Original source").click();
    await expect(page.getByRole("dialog")).toContainText("Revision note");
    await page.keyboard.press("Escape");
    await button(page, "Try an independent sort").click();
    await expect(button(page, "Gold case tag")).toBeVisible();
    await expect(page.getByText("0 of 3 tokens placed.")).toBeVisible();
    await button(page, "Original source").click();
    await button(page, "Back to study").click();
    await place(page, "Gold case tag", "South bin");
    await place(page, "Gold envelope tag", "South bin");
    await place(page, "Gold parcel tag", "South bin");
    await button(page, "Check placements").click();
    await expect(progress()).toContainText("1 assisted sort");
    await expect(progress()).toContainText("1 of 1 unaided sorts matched");
    await button(page, "Toggle theme").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const dark = await new AxeBuilder({ page }).include(".rehearsal").analyze();
    expect(dark.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)])).toEqual([]);
    await button(page, "Toggle theme").click();

    await selectLesson(page, "At the train station");
    await expect(cue(page, "就")).toBeVisible();
    await expect(card(page)).toContainText("Answer revealed · assisted");
    await button(page, "Back to skim").click();
    await button(page, "Previous").click();
    await expect(card(page)).toContainText(altered.exampleMeaning);
    await expect(progress()).toContainText("12 of 12 seen");
    await expect(progress()).toContainText("1 of 1 unaided matches");
    await capture(page, "06-edited-vocabulary-offline");
    await openSidebarPage(page, "Study sets");
    await expect(page.getByRole("heading", { name: "Derivatives, from first principles" })).toBeVisible();
    expect(errors).toEqual([]);
    expect(localRequests.every(url => url.startsWith(base) || url.startsWith("blob:"))).toBe(true);
    console.log("PASS Today → vocabulary → repeat two → original citation and focus return → unaided, assisted and draft recovery.");
    console.log("PASS Worked tag change → partial sort → invalid import rejected → offline edit + reopen → old key/source → newer key/source + assisted sibling.");
    console.log("PASS Same vocabulary queue and results after editorial edit; existing study-set route is reachable. No remote requests.");
  } finally {
    await context.close();
  }
}

async function compareDesk() {
  const { ctx, page } = await fresh(browser, base, viewport, out + "/rehearsal-desk.lumen.zip");
  try {
    await controlled(page);
    await page.waitForTimeout(3000);
    await page.goto("about:blank");
    await page.goto(base + "#desk&course=mandarin-train-station&spot=cai");
    await expect(page.locator(".desk-explore h2")).toContainText("才");
    await capture(page, "baseline-desk");
    await page.locator(".desk-shelf a[href='#guide-item-jiu']").click();
    await page.locator(".desk-drill").click();
    await expect(page.locator(".desk-drill-q")).toContainText("就");
    await expect(page.locator(".desk-drill-head")).toContainText("1 of 3");
    await page.getByRole("radio", { name: /already by then/ }).click();
    const bookmarked = page.url();
    await page.close();
    await ctx.setOffline(true);
    const reopened = await ctx.newPage();
    await reopened.goto(bookmarked);
    await expect(reopened.locator(".desk-explore h2")).toContainText("就");
    await expect(reopened.locator(".desk-drillbox")).toHaveCount(0);
    console.log("PASS Matched Desk reopened the guide spot and dropped the unsubmitted drill UI.");
  } finally {
    await ctx.close();
  }
}

async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await openCourse(page);
    await expect(cue(page, "预订")).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Original source")).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Next")).toBeInViewport({ ratio: 1 });
    await capture(page, "07-phone-first-use");
    await button(page, "Mark for repeat").click();
    await button(page, "Next").click();
    await button(page, "Mark for repeat").click();
    await expect(button(page, "Repeat marked (2)")).toBeInViewport({ ratio: 1 });
    await button(page, "Repeat marked (2)").click();
    await expect(page.locator(".rehearsal-list li")).toHaveCount(2);
    for (const state of ["skim", "source", "sort"]) {
      if (state === "source") await button(page, "Original source").click();
      if (state === "sort") {
        await button(page, "Back to study").click();
        await selectLesson(page, "Sort a dispatch handoff");
        await button(page, "Try an independent sort").click();
        await page.evaluate(() => window.scrollTo(0, 0));
        const move = name => page.getByRole("combobox", { name: "Category for " + name, exact: true });
        await expect(move("Gold envelope tag")).toBeInViewport({ ratio: 1 });
        await move("Blue case tag").selectOption("north");
        await expect(move("Gold envelope tag")).toBeFocused();
        await saved(page);
        await openSidebarPage(page, "Study");
        const resume = button(page, "Resume file study");
        await expect(resume).toBeInViewport({ ratio: 1 });
        await expect(resume).toHaveAccessibleDescription(/Sort a dispatch handoff.*1 of 3 placed/);
        await capture(page, "08-phone-today-partial");
        await resume.click();
        await expect(move("Gold envelope tag")).toBeInViewport({ ratio: 1 });
        await expect(button(page, "Original source")).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole("region", { name: "North bin" })).toContainText("Blue case tag");
        await capture(page, "09-phone-resume-before-scroll");
        await page.evaluate(() => window.scrollTo(0, 180));
        const scroll = await page.evaluate(() => window.scrollY);
        expect(scroll).toBeGreaterThan(0);
        await button(page, "Original source").click();
        await expect(page.getByRole("dialog").locator("#rehearsal-source-tag-rule")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(button(page, "Original source")).toBeFocused();
        expect(Math.abs(await page.evaluate(() => window.scrollY) - scroll)).toBeLessThanOrEqual(2);
        await expect(move("Blue case tag")).toHaveValue("north");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      const { violations } = await new AxeBuilder({ page }).include(".rehearsal").analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]), state).toEqual([]);
    }
    console.log("PASS Phone shows saved work on Today, resumes with a usable move before scroll, and returns from the source with the same focus, scroll and answer. Axe passed skim, source and sort.");

    const authored = structuredClone(manifest);
    authored.id = "authoring-check";
    authored.title = "Authored check course";
    authored.provenance = "authored";
    authored.lessons.push(
      { ...authored.lessons[0], id: "station-copy", title: "Station vocabulary recap" },
      { ...authored.lessons[1], id: "sort-copy", title: "Dispatch recap" },
    );
    const authoredPath = out + "/authoring-check.course.json";
    await writeFile(authoredPath, JSON.stringify(authored, null, 2) + "\n");
    await importFiles(page, [authoredPath, root + "/train-station.md", root + "/dispatch-handoff.md"]);
    await expect(page.getByRole("region", { name: "Review course revision" })).toContainText("4 lessons · 2 validated source files");
    await button(page, "Save course revision").click();
    const lessonPicker = page.getByRole("combobox", { name: "Course lesson", exact: true });
    await expect(lessonPicker).toBeVisible();
    await lessonPicker.selectOption("sort-copy");
    await expect(page.getByRole("heading", { name: "Dispatch recap", exact: true })).toBeVisible();
    await page.getByText("Course authoring files", { exact: true }).click();
    const download = page.waitForEvent("download");
    await button(page, "Download course JSON").click();
    expect((await download).suggestedFilename()).toBe("authoring-check.course.json");
    await page.getByRole("combobox", { name: "Course", exact: true }).selectOption("study-lab");
    await expect(page.getByText("1 of 3 tokens placed.")).toBeVisible();
    console.log("PASS New authored course with four lessons uses compact selection, downloads its own manifest and preserves the sample course's partial sort.");
  } finally {
    await context.close();
  }
}

try {
  await journey();
  await compareDesk();
  await phone();
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
