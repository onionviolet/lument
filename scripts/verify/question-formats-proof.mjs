// Proof of authoring and grading the extended quiz formats. Run after npm run build.
// Uses Chrome on port 5196, or the Windows Tauri proof build with --webview2.
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { openSidebarPage } from "./sidebar-nav.mjs";
import { snapshotScript } from "./workspace-snapshot.mjs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { devtoolsResponse } from "./devtools-http.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { join, resolve } from "node:path";

const port = 5196;
const origin = `http://127.0.0.1:${port}`;
const nativeExe = process.argv[2] === "--webview2"
  ? resolve(process.env.LUMEN_NATIVE_PROOF_BINARY || "work/quiz-improvement-native-target/debug/lumen-desktop.exe")
  : undefined;
if (process.argv.length > 2 && !nativeExe) throw Error("Expected --webview2 or no arguments.");
let browser, server, app, profile;
const errors = [];

async function stopNative() {
  if (!app || app.exitCode !== null || app.signalCode !== null || !app.pid) return;
  const exited = once(app, "exit");
  app.kill();
  await exited;
}

async function launchNative() {
  const proofEndpoint = join(profile, "endpoint");
  await rm(proofEndpoint, { force: true });
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const debugPort = reservation.address().port;
  await new Promise((done) => reservation.close(done));
  // Exercise the real background launch path and leave the user's active
  // window alone. The synthetic read never changes the practice collection.
  const requestId = randomUUID();
  const request = join(profile, requestId + ".lumen-request.json");
  await writeFile(request, JSON.stringify({ version: 1, id: requestId, kind: "list-sets" }));
  app = spawn(nativeExe, ["request-background", request], {
    env: {
      ...process.env,
      LUMEN_PROOF_DIR: profile,
      WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
    },
    stdio: "inherit",
    windowsHide: true,
  });
  const endpoint = `http://127.0.0.1:${debugPort}`;
  let debuggerUrl;
  await expect.poll(async () => {
    if (app.exitCode !== null) throw Error(`Tauri exited with code ${app.exitCode}`);
    try {
      await access(proofEndpoint);
      const response = await devtoolsResponse(`${endpoint}/json/version`);
      if (!response.ok) return false;
      debuggerUrl = JSON.parse(response.body).webSocketDebuggerUrl;
      return typeof debuggerUrl === "string" && new URL(debuggerUrl).host === new URL(endpoint).host;
    } catch { return false; }
  }, { timeout: 15000 }).toBe(true);
  browser = await chromium.connectOverCDP(debuggerUrl);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 15000 });
  await page.waitForURL(/^(?:https?:\/\/tauri\.localhost|tauri:\/\/localhost)\//, { timeout: 15000 });
  expect(await page.evaluate(() => !!window.lumenDesktop)).toBe(true);
  const windowState = await page.evaluate(() => Promise.all([
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible", { label: "main" }),
    window.__TAURI_INTERNALS__.invoke("plugin:window|is_focused", { label: "main" }),
  ]));
  expect(windowState).toEqual([false, false]);
  return page;
}

function observe(page) {
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
}

async function restart(page) {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  if (!nativeExe) {
    await page.reload();
    return page;
  }
  await stopNative();
  await browser.close();
  const reopened = await launchNative();
  observe(reopened);
  return reopened;
}

async function snapshot(page) {
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  const { workspace, media } = await page.evaluate("(async () => {" + snapshotScript + "})()");
  return { runs: workspace.assessmentRuns, attempts: workspace.questionAttempts, media };
}

try {
  let page;
  if (nativeExe) {
    if (process.platform !== "win32") throw Error("The native proof argument requires Windows WebView2.");
    await access(nativeExe);
    await mkdir("work", { recursive: true });
    profile = await mkdtemp(resolve("work", "question-formats-native-"));
    page = await launchNative();
  } else {
    server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "ignore" });
    for (let i = 0; i < 50; i++) {
      if (server.exitCode !== null) throw Error("Preview exited");
      try { if ((await fetch(origin)).ok) break; } catch {}
      await sleep(150);
    }
    browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
    page = await context.newPage();
    await page.goto(origin);
  }
  observe(page);
  await openSidebarPage(page, "Settings & backup");
  await page.locator("input[type=file]").setInputFiles("src/fixtures/old-v1-backup.json");
  await page.getByRole("button", { name: "Restore validated backup", exact: true }).click();
  await expect(page.locator(".save-bar")).toContainText("Saved on this device");
  await openSidebarPage(page, "Question collections");
  await page.getByRole("button", { name: /^Old collection ·?/ }).last().click();
  await page.getByRole("button", { name: "Edit questions and keys" }).click();
  await page.getByLabel("Collection title", { exact: true }).fill("Extended format proof");
  async function question(format, prompt) {
    await page.getByLabel("New question format").selectOption(format);
    await page.getByRole("button", { name: "Add question", exact: true }).click();
    const item = page.locator("article.panel").filter({ has: page.getByLabel("Question prompt") }).last();
    await item.getByLabel("Question prompt").fill(prompt);
    await item.locator(".question-extras > summary").click();
    return item;
  }
  const spot = await question("hotspot", "Select the center of the synthetic image.");
  await spot.getByLabel("Question image file").setInputFiles({
    name: "synthetic-hotspot.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAIAAAC2BqGFAAAA9klEQVR4nO3QQQ2AMAAEwfrBEV7QyRsR/BFBQsN2khVwN+M6b33QmL5gkUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FeiFoffteN/0F6BBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRogf5FoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt3qAUglGYPjURQuAAAAAElFTkSuQmCC", "base64"),
  });
  await spot.getByLabel("Image alt text").fill("Synthetic square diagram with a center target.");
  await spot.getByLabel("Left edge (%)").fill("35");
  await spot.getByLabel("Top edge (%)").fill("35");
  await spot.getByLabel("Right edge (%)").fill("65");
  await spot.getByLabel("Bottom edge (%)").fill("65");
  await spot.getByLabel("Correct region description").fill("Central region");
  await expect(spot.locator(".diagram-region")).toBeVisible();

  const matrix = await question("matrix", "Enter the 5 × 5 identity matrix.");
  const allowCalculator = "Calculator allowed";
  await matrix.getByRole("combobox", { name: allowCalculator, exact: true }).selectOption("graphing");
  await matrix.getByRole("combobox", { name: /^Rows/ }).selectOption("5");
  await matrix.getByRole("combobox", { name: /^Columns/ }).selectOption("5");
  const matrixEntries = Array.from({ length: 25 }, (_, index) => {
    const row = Math.floor(index / 5) + 1, column = index % 5 + 1;
    return [`Row ${row}, column ${column}`, row === column ? "1" : "0"];
  });
  for (const [cell, number] of matrixEntries) {
    await matrix.getByLabel(cell, { exact: true }).fill(number);
  }
  const graph = await question("plot-points", "Plot the point (2, −1).");
  await graph.getByLabel("Point 1 X").fill("2");
  await graph.getByLabel("Point 1 Y").fill("-1");
  await expect(graph.locator(".coordinate-dot")).toHaveCount(1);
  const algebra = await question("polynomial", "Enter x squared minus one.");
  await algebra.getByLabel("Correct polynomial in x").fill("x^2-1");
  await algebra.getByRole("combobox", { name: allowCalculator, exact: true }).selectOption("scientific");
  const numeric = await question("numeric", "Enter a length of 1.5 meters.");
  const permission = numeric.getByRole("combobox", { name: allowCalculator, exact: true });
  await expect(permission.locator("option:checked")).toHaveText(/none/i);
  await permission.selectOption("basic");
  await numeric.getByLabel("Correct value").fill("1.5");
  await numeric.getByLabel("Unit", { exact: true }).fill("m");
  await numeric.getByLabel("Accept equivalent units").check();
  const written = await question("short-answer", "Explain why identity matrices are useful.");
  await written.getByLabel("Rubric point 1").fill("Says they leave the input unchanged.");
  await written.getByLabel("Explanation", { exact: true }).fill("The unique model answer leaves the input unchanged.");
  await page.getByRole("button", { name: "Save questions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit questions and keys" })).toBeVisible();
  console.log("PASS authored all six question variants");

  await page.getByText("Choose a subset (empty = all)", { exact: true }).click();
  for (const prompt of ["Select the center of the synthetic image.", "Enter the 5 × 5 identity matrix.", "Plot the point (2, −1).", "Enter x squared minus one.", "Enter a length of 1.5 meters.", "Explain why identity matrices are useful."]) {
    await page.getByRole("checkbox", { name: prompt, exact: true }).check();
  }
  await page.getByLabel("Shuffle questions").uncheck();
  await page.getByRole("button", { name: "Start test (6)", exact: true }).click();
  if (!nativeExe) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
  }
  const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
  const deviceImage = page.locator(".diagram-frame img");
  await expect(deviceImage).toBeVisible();
  await expect(page.getByRole("button", { name: /calculator/i })).toHaveCount(0);
  const imageBox = await deviceImage.boundingBox();
  await deviceImage.click({ position: { x: imageBox.width / 2, y: imageBox.height / 2 } });
  for (const axis of ["left", "top"]) {
    const percent = Number(await page.getByLabel(`% from ${axis}`).inputValue());
    expect(Math.abs(percent - 50)).toBeLessThan(1);
  }
  await expect(page.locator(".diagram-region")).toHaveCount(0);
  await next();
  await page.getByLabel("Row 1, column 1", { exact: true }).fill("+1.0");
  await page.getByLabel("Row 1, column 1", { exact: true }).press("Tab");
  await expect(page.getByLabel("Row 1, column 2", { exact: true })).toBeFocused();
  page = await restart(page);
  await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("+1.0");
  await expect(page.getByLabel("Row 1, column 2", { exact: true })).toHaveValue("");
  await page.getByRole("button", {name: "Review", exact: true}).click();
  await page.getByLabel("Exam review questions").selectOption("incomplete");
  const partialReview = page.getByRole("list", {name: "Questions", exact: true});
  await expect(partialReview.getByRole("button")).toHaveCount(1);
  await partialReview.getByRole("button", {name: /^Question 2: incomplete/}).click();
  await expect(page.getByLabel("Row 1, column 1", {exact:true})).toHaveValue("+1.0");
  console.log("PASS partial matrix response survives restart and pre-submit review returns to the partly answered question");
  if (!nativeExe) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator(".matrix-scroll").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  }
  if (!nativeExe) await page.context().setOffline(true);
  await page.getByRole("button", { name: "Show calculator", exact: true }).click();
  const graphMode = page.getByRole("combobox", { name: "Calculator mode" });
  await graphMode.selectOption("graphing");
  const scratchGraph = page.getByRole("region", { name: "Scratch graph" });
  await expect(scratchGraph.getByLabel("Function 1", { exact: true })).toHaveValue("");
  await scratchGraph.getByLabel("Function 1", { exact: true }).fill("1/x");
  await scratchGraph.getByLabel("Function 2", { exact: true }).fill("x^2");
  await expect(scratchGraph.locator('path[data-function="1"]')).toHaveAttribute("d", /M.*M/);
  await scratchGraph.getByText("Numerical values", { exact: true }).click();
  const zero = scratchGraph.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "0", exact: true }) });
  await expect(zero.getByRole("cell").first()).toHaveText(/undefined/i);
  await expect(zero.getByRole("cell").last()).toHaveText("0");
  if (!nativeExe) {
    await mkdir("work/proof-output", { recursive: true });
    await scratchGraph.getByRole("img", { name: "Function graph" }).evaluate((plot) => plot.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: "work/proof-output/quiz-graph-phone.png", animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await graphMode.selectOption("basic");
  await graphMode.selectOption("graphing");
  await expect(scratchGraph.getByLabel("Function 2", { exact: true })).toHaveValue("x^2");
  const graphQuestion = await page.locator(".quiz-prompt").textContent();
  // The End key scrolls the page instead of moving the caret on macOS, so place the caret explicitly.
  await scratchGraph.getByLabel("Function 2", { exact: true }).evaluate((input) => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); });
  await scratchGraph.getByLabel("Function 2", { exact: true }).press("1");
  await expect(scratchGraph.getByLabel("Function 2", { exact: true })).toHaveValue("x^21");
  await expect(page.locator(".quiz-prompt")).toHaveText(graphQuestion);
  await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("+1.0");
  await scratchGraph.getByLabel("Function 2", { exact: true }).press("Escape");
  await expect(page.getByRole("button", { name: "Show calculator", exact: true })).toBeFocused();
  await expect(scratchGraph).toBeHidden();
  await page.getByRole("button", { name: "Show calculator", exact: true }).click();
  await expect(scratchGraph.getByLabel("Function 2", { exact: true })).toHaveValue("x^21");
  await scratchGraph.getByLabel("Function 2", { exact: true }).press("Escape");
  await expect(page.getByRole("button", { name: "Show calculator", exact: true })).toBeFocused();
  await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("+1.0");
  if (!nativeExe) await page.context().setOffline(false);
  console.log("PASS graph scratch plots two functions, breaks at a pole and exposes numerical values without changing the matrix");
  for (const [cell, number] of matrixEntries.slice(1)) {
    await page.getByLabel(cell, { exact: true }).fill(cell === "Row 2, column 1" ? "2" : number);
  }
  await next();
  const grid = page.locator(".coordinate-grid");
  const gridBox = await grid.boundingBox();
  await grid.click({ position: { x: gridBox.width * 0.7, y: gridBox.height * 0.6 } });
  await expect(page.getByLabel("Point 1 X")).toHaveValue("2");
  await expect(page.getByLabel("Point 1 Y")).toHaveValue("-1");
  await next();
  const polynomialAnswer = page.getByLabel("Your answer", { exact: true });
  const showCalculator = page.getByRole("button", { name: "Show calculator", exact: true });
  const expression = page.getByLabel("Calculator expression", { exact: true });
  await showCalculator.click();
  const calculatorMode = page.getByRole("combobox", { name: "Calculator mode" });
  await calculatorMode.selectOption("scientific");
  await expect(calculatorMode.locator('option[value="graphing"]')).toHaveCount(0);
  await page.getByRole("combobox", { name: "Angle unit" }).selectOption("deg");
  await expression.fill("sin(30) + sqrt(9)");
  await expression.press("Enter");
  await expect(page.getByLabel("Calculator result")).toHaveText("3.5");
  await expect(polynomialAnswer).toHaveValue("");
  await expression.press("Escape");
  await expect(showCalculator).toBeFocused();
  await showCalculator.click();
  await expect(expression).toHaveValue("sin(30) + sqrt(9)");
  await expression.press("Escape");
  await polynomialAnswer.fill("(x+1)(x-1)");
  await polynomialAnswer.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(polynomialAnswer).toHaveValue("(x+1)(x-1)");
  await polynomialAnswer.press("Enter");
  const unitAnswer = page.getByLabel("Your answer", { exact: true });
  await showCalculator.click();
  await expect(calculatorMode.locator('option[value="scientific"], option[value="graphing"]')).toHaveCount(0);
  await expect(expression).toHaveValue("");
  await expression.fill("1.5");
  await page.getByRole("button", { name: "Multiply", exact: true }).click();
  await expression.press("End");
  await expression.pressSequentially("100");
  await expression.press("Enter");
  await expect(page.getByLabel("Calculator result")).toHaveText("150");
  await expect(unitAnswer).toHaveValue("");
  if (!nativeExe) expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expression.press("Escape");
  await expect(unitAnswer).toHaveAttribute("inputmode", "text");
  await unitAnswer.fill("150 cm");
  await next();
  await expect(showCalculator).toHaveCount(0);
  console.log("PASS author-permitted calculator survives desktop or browser restart, isolates keyboard and keypad input, and clears on question change");
  await page.getByLabel("Your answer", { exact: true }).fill("They leave the input unchanged.");
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show model answer and mark" })).toHaveCount(0);
  await page.getByRole("button", { name: "Review and submit" }).click();
  await expect(page.getByText(/6 answered · 0 unanswered/)).toBeVisible();
  await page.getByRole("button", { name: "Submit exam", exact: true }).click();
  await expect(page.getByRole("heading", { name: "4 of 5 correct" })).toBeVisible();
  await expect(page.getByText("1 awaiting rubric marks")).toBeVisible();
  console.log(`PASS ${nativeExe ? "Windows WebView2" : "phone-width Chrome"} test grades the wrong matrix cell while accepting the other scored answers`);
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  page = await restart(page);
  await openSidebarPage(page, "Practice quizzes");
  if (!await page.getByLabel("Find past quizzes").isVisible()) await page.getByText("Past quizzes and results", { exact: true }).click();
  await page.getByRole("button", { name: "Review results: Extended format proof", exact: true }).click();
  await expect(page.getByText("1 awaiting rubric marks")).toBeVisible();
  await expect(page.getByRole("button", { name: "Practice missed (1)" })).toBeEnabled();
  await page.getByRole("button", { name: "Mark written answers (1)" }).click();
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Says they leave the input unchanged." }).check();
  await page.getByRole("button", { name: "Save rubric mark" }).click();
  await expect(page.getByRole("heading", { name: "5 of 6 correct" })).toBeVisible();
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toBeVisible();
  await expect(page.getByText("Central region", { exact: true })).toBeVisible();
  await expect(page.locator(".diagram-region")).toBeVisible();
  const wrongCell = page.getByRole("listitem").filter({ hasText: "Row 2, column 1: 2 (correct: 0)" });
  await expect(wrongCell).toHaveAttribute("data-part-status", "incorrect");
  await expect(wrongCell).toContainText("Incorrect");
  await expect(page.getByText("Rubric points met: 1 of 1", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Practice missed (1)" })).toBeEnabled();
  await page.getByRole("button", { name: "Back to quizzes" }).click();
  if (!await page.getByLabel("Find past quizzes").isVisible()) await page.getByText("Past quizzes and results", { exact: true }).click();
  await page.getByRole("button", { name: "Review results: Extended format proof", exact: true }).click();
  await page.getByRole("button", { name: "Review answers", exact: true }).click();
  await expect(page.getByText("The unique model answer leaves the input unchanged.")).toBeVisible();
  console.log("PASS written rubric updates score and visual results show the correct region");

  await page.getByRole("button", { name: "Practice missed (1)", exact: true }).click();
  await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("");
  const beforeScratch = await snapshot(page);
  await page.getByRole("button", { name: "Show calculator", exact: true }).click();
  await page.getByRole("button", { name: "Hide calculator", exact: true }).click();
  expect(await snapshot(page)).toEqual(beforeScratch);
  await page.getByRole("button", { name: "Leave this quiz", exact: true }).click();
  console.log("PASS calculator access during missed-question practice preserves responses, attempts and assistance history");

  if (nativeExe) {
    await openSidebarPage(page, "Question collections");
    await page.getByRole("button", { name: /^Extended format proof/ }).last().click();
    await page.getByText("Choose a subset (empty = all)", { exact: true }).click();
    await page.getByRole("checkbox", { name: "Enter the 5 × 5 identity matrix.", exact: true }).check();
    await page.getByRole("checkbox", { name: "Enter a length of 1.5 meters.", exact: true }).check();
    await page.getByLabel("Shuffle questions").uncheck();
    const beforePartial = await snapshot(page);
    await page.getByRole("button", { name: "Start practice (2)", exact: true }).click();
    await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("");
    const partialStart = await snapshot(page);
    const partialRunId = partialStart.runs.at(-1).id;
    const skippedItemId = partialStart.runs.at(-1).items[0].id;
    const skip = page.getByRole("button", { name: "Skip for now", exact: true });
    await skip.focus();
    await skip.press("Enter");
    await expect(page.locator(".quiz-prompt")).toContainText("Enter a length of 1.5 meters.");
    expect((await snapshot(page)).attempts).toEqual(beforePartial.attempts);
    await page.getByLabel("Your answer", { exact: true }).fill("150 cm");
    await page.getByRole("button", { name: "Check answer", exact: true }).click();
    const checkedPartial = await snapshot(page);
    expect(checkedPartial.attempts.length).toBe(beforePartial.attempts.length + 1);
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    const review = page.getByRole("region", { name: "Practice review", exact: true });
    await expect(review).toContainText("You checked 1 of 2 questions.");
    await expect(review).toContainText("leaves 1 question unchecked");
    const returnUnchecked = page.getByRole("button", { name: "Return to first unchecked question", exact: true });
    await returnUnchecked.focus();
    await returnUnchecked.press("Enter");
    await expect(page.getByLabel("Row 1, column 1", { exact: true })).toHaveValue("");
    expect((await snapshot(page)).attempts).toEqual(checkedPartial.attempts);
    await page.getByRole("button", { name: "Skip for now", exact: true }).click();
    await expect(page.getByLabel("Your answer", { exact: true })).toHaveValue("150 cm");
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    const finishPartial = page.getByRole("button", { name: "Finish practice now", exact: true });
    await finishPartial.focus();
    await finishPartial.press("Enter");
    await expect(page.getByRole("heading", { name: "1 of 2 correct", exact: true })).toBeVisible();
    const finishedPartial = await snapshot(page);
    const partialResult = finishedPartial.runs.find((run) => run.id === partialRunId);
    expect(partialResult.submitted).toBeDefined();
    expect(partialResult.responses[skippedItemId]).toBeUndefined();
    expect(finishedPartial.attempts).toEqual(checkedPartial.attempts);
    expect(finishedPartial.attempts.filter((attempt) => attempt.runId === partialRunId)).toHaveLength(1);
    expect(finishedPartial.runs.filter((run) => run.id !== partialRunId)).toEqual(beforePartial.runs);
    const partialEvidence = resolve("work", `native-partial-practice-${Date.now()}.json`);
    await writeFile(partialEvidence, JSON.stringify({ result: "passed", binary: nativeExe, runId: partialRunId, skippedItemId,
      attemptsBefore: beforePartial.attempts.length, attemptsAfterCheck: checkedPartial.attempts.length, attemptsAfterFinish: finishedPartial.attempts.length,
      resultRun: partialResult, historicalRunsUnchanged: true, keyboardSkipReturnFinish: true }, null, 2));
    console.log("PASS Windows WebView2 learner skips an unchecked question, returns from partial review and finishes without manufacturing attempts or changing earlier results");
    console.log(`Partial-practice evidence retained in ${partialEvidence}`);
  }

  if (!nativeExe) {
    const before = await snapshot(page);
    const priorRun = before.runs.find((run) => run.title === "Extended format proof" && run.mode === "test" && run.submitted !== undefined);
    expect(priorRun.score).toBe(5);
    expect(priorRun.denominator).toBe(6);
    expect(Object.keys(before.media).length).toBeGreaterThan(0);
    await openSidebarPage(page, "Settings & backup");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download complete backup" }).click(),
    ]);
    const restoredContext = await browser.newContext();
    const restored = await restoredContext.newPage();
    observe(restored);
    await restored.goto(origin);
    await openSidebarPage(restored, "Settings & backup");
    await restored.locator("input[type=file]").setInputFiles({
      name: "extended-format-proof.lumen.zip",
      mimeType: "application/zip",
      buffer: await readFile(await download.path()),
    });
    await restored.getByRole("button", { name: "Restore validated backup", exact: true }).click();
    await expect(restored.getByText(/Backup imported into your workspace/)).toBeVisible();
    expect(await snapshot(restored)).toEqual(before);
    console.log("PASS new quiz run, attempt records and original image bytes survive a fresh-profile backup restore");
  }
  expect(errors).toEqual([]);
} finally {
  await stopNative();
  await browser?.close();
  server?.kill();
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
