// U1 (F22, F23, F24): keyboard-only set test, test lock and focus handling.
// Runs a fresh browser context against the isolated dev server (demo data only).
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const base = process.env.LUMEN_URL || "http://127.0.0.1:5181/";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const p = await (await browser.newContext()).newPage();
// Confirmations are Lumen's own modal (askConfirm), not native dialogs: Cancel
// is focused first, the confirming button is reached by Tab. Messages are logged.
const dialogs = [];
const confirmDialog = async () => {
  const dialog = p.getByRole("dialog");
  await expect(dialog).toBeVisible();
  dialogs.push(await dialog.locator(".confirm-message").innerText());
  return dialog;
};
const observed = [];
const note = (s) => {
  observed.push(s);
  console.log("✓", s);
};
const active = () =>
  p.evaluate(() => {
    const e = document.activeElement;
    return {
      tag: e?.tagName,
      id: e?.id,
      cls: e?.className,
      text: (e?.textContent || e?.getAttribute("aria-label") || "").trim(),
      type: e?.getAttribute("type"),
    };
  });
// Press Tab until the focused element's text matches, then return it. Keyboard only.
async function tabTo(match, limit = 400) {
  for (let i = 0; i < limit; i++) {
    await p.keyboard.press("Tab");
    const a = await active();
    if (typeof match === "function" ? match(a) : a.text === match) return a;
  }
  throw new Error("Could not tab to " + match);
}
// Mode tiles read "<icon><Name><description>", e.g. "✓TestFeedback after submission".
const isMode = (a, name) =>
  a.tag === "BUTTON" && new RegExp("^\\S?\\s*" + name).test(a.text);
try {
  await p.goto(base);
  await expect(p.locator(".save-bar")).toContainText("Saved on this device");
  await tabTo("Practice");
  await p.keyboard.press("Enter");
  expect((await active()).id).toBe("main-content");
  note("page change moves focus to #main-content");
  await tabTo((a) => String(a.cls).includes("set-title-button"));
  await p.keyboard.press("Enter");
  await expect.poll(async () => (await active()).id).toBe("main-content");
  note("opening a set from its card moves focus to #main-content, not <body>");
  await tabTo((a) => isMode(a, "Test"));
  await p.keyboard.press("Enter");
  await tabTo((a) => /^Start test/i.test(a.text));
  await p.keyboard.press("Enter");
  await expect(p.getByRole("button", { name: "Leave test" })).toBeVisible();
  await expect(p.getByRole("button", { name: "Back to set" })).toHaveCount(0);
  note("unsubmitted set test shows Leave test instead of Back to set");
  // Declining the leave prompt keeps the test open.
  await tabTo("Leave test");
  await p.keyboard.press("Enter");
  await confirmDialog();
  expect(dialogs.at(-1)).toContain("Leave this test without submitting");
  expect((await active()).text).toBe("Cancel");
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await expect(p.getByText("Submit test")).toBeVisible();
  note("dismissing Leave test keeps the test open");
  // Sidebar navigation is blocked mid-test and definitions stay hidden.
  await tabTo("Practice");
  await p.keyboard.press("Enter");
  await expect(
    p.getByText("Submit the set test, or choose Leave test"),
  ).toBeVisible();
  await expect(p.getByText("Submit test")).toBeVisible();
  await expect(p.locator("#workspace-search")).toBeDisabled();
  note("sidebar navigation blocked and search disabled during set test");
  // Answer every question from the keyboard.
  const count = await p.locator(".test-question").count();
  for (let i = 0; i < count; i++) {
    const a = await tabTo(
      (a) =>
        (a.tag === "INPUT" || a.tag === "SELECT") &&
        a.id !== "workspace-search",
    );
    if (a.tag === "SELECT") {
      // Native select popups are not driven by ArrowDown on macOS Chrome; type-ahead
      // with the first character of the first real option selects it from the keyboard.
      const first = await p.evaluate(() => document.activeElement.options[1].text[0]);
      await p.keyboard.type(first);
    }
    else if (a.type === "radio") await p.keyboard.press("Space");
    else await p.keyboard.type("keyboard answer");
  }
  await tabTo("Submit test");
  await p.keyboard.press("Enter");
  await expect(p.locator(".result-hero")).toBeVisible();
  expect(String((await active()).cls)).toContain("result-hero");
  await expect(p.getByRole("button", { name: "Back to set" })).toBeVisible();
  note(
    `submitted a ${count}-question set test keyboard-only; focus moved to results`,
  );
  // Write practice: after Check answer, focus lands on Continue.
  await tabTo("Return to set");
  await p.keyboard.press("Enter");
  await tabTo((a) => isMode(a, "Write"));
  await p.keyboard.press("Enter");
  await tabTo((a) => /^Start write/i.test(a.text));
  await p.keyboard.press("Enter");
  await tabTo((a) => a.tag === "INPUT" && a.id !== "workspace-search");
  await p.keyboard.type("not it");
  await p.keyboard.press("Enter");
  expect((await active()).text).toMatch(/^Continue/);
  note("recorded answer moves focus to Continue");
  // Flashcards: Space on a focused button activates that button, not the flip shortcut.
  await p.keyboard.press("Enter");
  await tabTo((a) => a.text === "Back to set");
  await p.keyboard.press("Enter");
  await tabTo((a) => isMode(a, "Flashcards"));
  await p.keyboard.press("Enter");
  await tabTo((a) => /^Start flashcards/i.test(a.text));
  await p.keyboard.press("Enter");
  await tabTo((a) => a.text === "Autoplay");
  await p.keyboard.press("Space");
  await expect(p.getByRole("button", { name: "Pause autoplay" })).toBeVisible();
  await expect(p.locator(".flashcard")).toHaveAttribute("aria-label", /prompt/);
  note("Space on focused Autoplay toggles autoplay and does not flip the card");
  await p.keyboard.press("Space");
  await tabTo((a) => String(a.cls).includes("flashcard"));
  await p.keyboard.press("Space");
  await expect(p.locator(".flashcard")).toHaveAttribute("aria-label", /answer/);
  note("Space on the focused flashcard flips it exactly once");
  // Accepting Leave test discards the unsubmitted test and returns to the set.
  await tabTo((a) => a.text === "Back to set");
  await p.keyboard.press("Enter");
  const before = await p.locator(".resume-bar").count();
  await tabTo((a) => isMode(a, "Test"));
  await p.keyboard.press("Enter");
  await tabTo((a) => /^Start test/i.test(a.text));
  await p.keyboard.press("Enter");
  await tabTo("Leave test");
  await p.keyboard.press("Enter");
  await confirmDialog();
  await tabTo((a) => a.text === "Leave test" && a.cls === "danger");
  await p.keyboard.press("Enter");
  await expect(p.locator(".mode-grid")).toBeVisible();
  expect(await p.locator(".resume-bar").count()).toBe(before);
  note("accepting Leave test returns to the set and leaves no unfinished test");
  await writeFile(
    "outputs/set-test-keyboard-verification.json",
    JSON.stringify(
      { date: new Date().toISOString(), base, passed: observed, dialogs },
      null,
      2,
    ) + "\n",
  );
} catch (e) {
  await p.screenshot({ path: "outputs/set-test-keyboard-failure.png" });
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
