// Desktop comparison. Pass a directory of verified bundle assets or use dist/.
import { mkdir, readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import { playlistEdit } from "./playlist-edit.mjs";

const out = "work/desktop-lesson/pair-reach";
await mkdir(out, { recursive: true });
const root = "studio/examples/rehearsal/";
const course = JSON.parse(await readFile(root + "ticket-method.course.json", "utf8"));
const lesson = course.lessons[0];
const followUp = playlistEdit(course).lessons[0].questions.at(-1);
lesson.questions = [lesson.questions[0], followUp];
lesson.title = "Two selections";
const example = "How often will both tickets have stars? 2 of 5 have stars. The first star has chance 2/5. " +
  "Keep the first out. One star remains among four tickets, so 2/5 × 1/4 = 2/20. " +
  "Put it back. Both stars are available among five tickets again, so 2/5 × 2/5 = 4/25. " +
  "Multiply because both draws must succeed.";
const server = await preview({ build: { outDir: process.argv[2] ?? "dist" },
  preview: { host: "127.0.0.1", port: 5278, strictPort: true } });
const browser = await chromium.launch({ channel: "chrome" });
async function run(mode) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(6500);
    const lab = p.locator(".choice-lab");
    const button = name => p.getByRole("button", { name, exact: true });
    const click = name => button(name).click();
    const saved = () => expect(p.locator(".save-bar")).toContainText("Saved on this device");
    const shot = name => p.screenshot({ path: out + "/" + mode + "-" + name + ".png", animations: "disabled" });
    const file = structuredClone(course);
    if (mode === "static") file.lessons[0].model = { kind: "worked", example };
    await p.goto("http://127.0.0.1:5278/");
    await click("Start file study");
    await p.locator(".rehearsal input[type=file]").setInputFiles([
      { name: "pair.course.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) },
      { name: "tickets.md", mimeType: "text/markdown", buffer: await readFile(root + "tickets.md") },
    ]);
    await click("Save course revision");
    await expect(lab).toContainText("2 of 5 have stars");
    async function practiceReach(stage, action) {
      await p.evaluate(() => document.fonts.ready);
      const box = await button(action).boundingBox();
      console.log(mode, stage, action, { top: box.y, bottom: box.y + box.height,
        viewport: p.viewportSize().height, scroll: await p.evaluate(() => scrollY) });
      await shot(stage);
      // A Playwright click scrolls first and can mask a hidden practice action.
      await expect(lab.getByRole("heading", { name: "Worked example" })).toBeInViewport({ ratio: 1 });
      await expect(button(action)).toBeInViewport({ ratio: 1 });
      if (mode === "interactive") {
        await expect(lab.locator(".ticket-equation")).toBeInViewport({ ratio: 1 });
        await expect(lab.getByRole("slider", { name: "Inspect pair" })).toBeInViewport({ ratio: 1 });
      }
    }
    await practiceReach("opened", "Try multiple choice");
    const pair = lab.getByRole("slider", { name: "Inspect pair" });
    async function returned() {
      if (mode === "static") return expect(lab).toContainText(example);
      await expect(pair).toHaveValue("26");
      await expect(button("Put it back")).toHaveAttribute("aria-pressed", "true");
      await expect(lab.locator(".ticket-equation")).toHaveText("2/5 × 2/5 = 4/25");
      await expect(lab.locator(".lab-ticket")).toHaveText(["#1 · star", "#1 · star"]);
    }
    if (mode === "interactive") {
      // For the repository seed, pair 26 repeats the first star only with replacement.
      await pair.press("Home");
      for (let n = 1; n < 26; n++) await pair.press("ArrowRight");
      await expect(lab.locator(".lab-ticket")).toHaveText(["#1 · star", "#3 · plain"]);
      await expect(lab.locator(".ticket-equation")).toHaveText("2/5 × 1/4 = 2/20");
      await shot("kept");
      await click("Put it back");
    }
    await returned();
    await expect(lab).not.toContainText("4/11");
    await practiceReach("worked", "Try multiple choice");
    if (mode === "interactive") {
      const position = await p.evaluate(() => scrollY);
      await expect(button("Put it back")).toBeFocused();
      await p.keyboard.press("Tab");
      await expect(pair).toBeFocused();
      await p.keyboard.press("Tab");
      await expect(button("Try multiple choice")).toBeFocused();
      expect(await p.evaluate(() => scrollY)).toBe(position);
      await p.keyboard.press("Enter");
    } else await click("Try multiple choice");
    await click("Original source");
    await expect(p.locator("#rehearsal-source-replacement")).toBeFocused();
    await click("Back to study");
    await p.getByRole("radio", { name: /Yes, the first winner/ }).check();
    await click("Check answer");
    await expect(lab).toContainText("Correct. Example or source opened · assisted");
    await click("Return to example");
    await saved();
    await expect(lab.getByRole("heading", {name: "Worked example"})).toBeFocused();
    await practiceReach("returned", "Try another case");
    await p.reload();
    await returned();
    await practiceReach("reopened", "Try another case");
    await click("Try another case");
    await expect(lab.locator("legend")).toHaveText(followUp.prompt);
    await expect(lab.locator(".ticket-lab, .ticket-equation, input:checked, [data-picked=true]")).toHaveCount(0);
    await expect(lab).not.toContainText("2/5 ×");
    await expect(button("Check answer")).toBeDisabled();
    for (const option of followUp.options) {
      await expect(lab).not.toContainText(option.rationale);
      await expect(p.getByRole("radio", { name: option.label, exact: true })).toBeVisible();
    }
    await shot("unseen");
    await p.getByRole("radio", { name: "4/11", exact: true }).check();
    await saved();
    await p.getByText("Today", { exact: true }).first().click();
    await expect(p.locator("#today-file-position")).toContainText("Choice saved · 1 of 2 cases checked");
    await click("Resume file study");
    await expect(p.getByRole("radio", { name: "4/11", exact: true })).toBeChecked();
    await click("Check answer");
    await expect(lab).toContainText("Correct. Answered without help.");
    await expect(lab).toContainText("2 checks on this revision · 1 assisted");
    await click("Return to example");
    await returned();
    console.log("PASS", mode, "source-assisted check, worked return, unseen playlist, Today resume, separate check and final return");
  } finally { await context.close(); }
}
try {
  await run("static");
  await run("interactive");
} finally {
  await browser.close();
  server.httpServer.close();
}
