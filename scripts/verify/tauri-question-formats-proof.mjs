// Build the proof binary with src-tauri/tauri.proof.conf.json, then run this on macOS.
// --ime adds a foreground check with the macOS Pinyin input method and real key presses.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { snapshotScript } from "./workspace-snapshot.mjs";

assert.equal(process.platform, "darwin");
const ime = process.argv.includes("--ime");
const binary = resolve("src-tauri/target/release/lumen-desktop");
const executable = await readFile(binary);
assert.ok(executable.includes("LUMEN_PROOF_STORE") && executable.includes("local.lumen.learning.proof"),
  "Build the separate Lumen Proof binary before running this check");
await mkdir("work", { recursive: true });
const profile = await mkdtemp(resolve("work", "mac-question-formats-"));
const store = randomUUID();
process.env.LUMEN_PROOF_DIR = profile;
const { run } = await import("./tauri-driver.mjs");
let app;

const fixture = JSON.parse(await readFile("src/fixtures/old-v1-backup.json", "utf8"));
const { workspace } = fixture;
const original = workspace.questionCollections[0].items[0];
const option = (text) => [{ id: "a", text, rationale: "" }];
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAIAAAC2BqGFAAAA9klEQVR4nO3QQQ2AMAAEwfrBEV7QyRsR/BFBQsN2khVwN+M6b33QmL5gkUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FWjQrUCDbgUadCvQoFuBBt0KNOhWoEG3Ag26FeiFoffteN/0F6BBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRo0KBBgwYNGjRogf5FoEG3Ag26FWjQrUCDbgUadCvQoFuBBt3qAUglGYPjURQuAAAAAElFTkSuQmCC";
const questions = [
  { format: "hotspot", rule: "image-region-v1", prompt: "Select the center.", key: ["35", "35", "65", "65"],
    options: option("Central region"), image: { src: image, alt: "Synthetic square" } },
  { format: "matrix", rule: "matrix-number-v1", prompt: "Enter the 5 × 5 identity matrix.",
    key: ["5", "5", ...Array.from({ length: 25 }, (_, i) => i % 6 === 0 ? "1" : "0")], options: option("Matrix") },
  { format: "plot-points", rule: "cartesian-points-v1", prompt: "Plot (2, −1).", key: ["2", "-1"], options: option("Grid") },
  { format: "polynomial", rule: "integer-polynomial-v1", prompt: "Enter x squared minus one.", key: ["a"], options: option("x^2-1") },
  { format: "numeric", rule: "numeric-tolerance-v1", prompt: "Enter a length of 1.5 meters.", key: ["1.5", "0", "convert-v1"], options: option("m") },
  { format: "short-answer", rule: "self-marked-rubric-v1", prompt: "Explain why identity matrices are useful.", key: ["a"],
    options: option("Says they leave the input unchanged."), explanation: "The model answer leaves the input unchanged." },
].map((item, i) => ({ ...original, id: `mac-q${i + 1}`, ...item }));
workspace.questionCollections = [{ id: "mac-quiz", title: "Synthetic Mac formats", items: questions, updated: 1 }];
for (const field of ["questionDrafts", "assessmentRuns", "questionAttempts", "questionMarks"]) delete workspace[field];

const helper = `
window.quizProof = {
  assert(value, message) { if (!value) throw Error(message); },
  async until(test, message) {
    for (let i = 0; i < 100; i++) {
      const result = test();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error(message + "\\n" + document.querySelector("main")?.innerText.slice(0, 900));
  },
  button(name, scope = "button") {
    return [...document.querySelectorAll(scope)].find(button => button.getClientRects().length &&
      (button.textContent.trim() === name || button.getAttribute("aria-label") === name));
  },
  async click(name, scope) {
    const button = await this.until(() => {
      const match = this.button(name, scope);
      return match && !match.disabled && match;
    }, "Missing button " + name);
    button.click();
  },
  async summary(name) {
    const summary = await this.until(() => [...document.querySelectorAll("summary")].find(node =>
      node.textContent.trim() === name), "Missing summary " + name);
    if (!summary.parentElement.open) summary.click();
  },
  input(name) {
    const field = [...document.querySelectorAll("input, textarea")].find(field =>
      field.getAttribute("aria-label") === name || [...(field.labels ?? [])].some(label => label.textContent.trim() === name));
    this.assert(field, "Missing field " + name);
    return field;
  },
  fill(name, value) {
    const field = this.input(name);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  },
  async point(selector, x, y) {
    const target = await this.until(() => {
      const node = document.querySelector(selector);
      return node && (node.tagName !== "IMG" || node.naturalWidth) && node;
    }, "Missing " + selector);
    const box = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent("click", {
      bubbles: true, clientX: box.left + box.width * x, clientY: box.top + box.height * y,
    }));
  },
  async saved() {
    await this.until(() => document.querySelector(".save-bar")?.textContent.includes("Saved on this device"), "Save incomplete");
  },
  async prompt(expected) {
    await this.until(() => document.querySelector(".quiz-prompt")?.textContent.includes(expected), "Wrong question");
  },
  async score(expected) {
    await this.until(() => document.querySelector(".quiz-summary h2")?.textContent === expected, "Wrong score");
  },
};
return !!window.lumenDesktop;`;

async function stop() {
  if (!app || app.exitCode !== null || app.signalCode !== null || !app.pid) return;
  const exited = once(app, "exit");
  app.kill();
  await exited;
}

async function launch() {
  const endpoint = join(profile, "endpoint");
  await rm(endpoint, { force: true });
  app = spawn(binary, [], { env: { ...process.env, LUMEN_PROOF_STORE: store.replaceAll("-", "") }, stdio: "inherit" });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    assert.equal(app.exitCode, null, "Proof app exited early");
    try { await access(endpoint); ready = true; break; } catch { await sleep(100); }
  }
  assert.ok(ready, "Proof endpoint did not appear");
  await run(helper);
  await verify("await p.until(() => window.lumenDesktop, 'Missing native desktop bridge'); await p.saved();");
}

const verify = (command, timeout) => run("const p = window.quizProof;\n" + command, timeout);
const snapshot = () => run(snapshotScript);
const modelAnswer = "The model answer leaves the input unchanged.";

async function waitForIme(command, description, seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const result = await verify(command);
    if (result) return result;
    await sleep(500);
  }
  throw Error(description + ". Trace: " + JSON.stringify(await verify("return window.imeTrace;")));
}

try {
  await writeFile(join(profile, "electron-transfer.lumen.zip"), JSON.stringify(fixture));
  await launch();
  const seeded = await snapshot();
  assert.deepEqual(seeded.workspace.questionCollections.map(c => c.id), ["mac-quiz"]);
  assert.equal(Object.keys(seeded.media).length, 1);
  await verify(`
    await p.click("Practice", "#workspace-side button");
    await p.click("Question collections", ".beside button");
    const collection = await p.until(() => [...document.querySelectorAll("button")].findLast(button =>
      button.getClientRects().length && button.textContent.trim().startsWith("Synthetic Mac formats")), "Missing synthetic collection");
    collection.click();
    await p.until(() => p.button("Start test (6)"), "Missing test setup");
    const shuffle = p.input("Shuffle questions");
    if (shuffle.checked) shuffle.click();
    await p.click("Start test (6)");
    await p.prompt("Select the center.");
    await p.point(".diagram-frame img", .5, .5);
    p.assert(Math.abs(Number(p.input("% from left").value) - 50) < 1, "Wrong hotspot");
    p.assert(!document.querySelector(".diagram-region"), "Hotspot key leaked");
    await p.click("Next");
    await p.prompt("identity matrix");
    p.fill("Row 1, column 1", "+1.0");
    await p.saved();
  `);
  const before = (await snapshot()).workspace.assessmentRuns.at(-1);
  await stop();
  await launch();
  assert.deepEqual((await snapshot()).workspace.assessmentRuns.at(-1), before);
  await verify(`
    await p.prompt("identity matrix");
    p.assert(p.input("Row 1, column 1").value === "+1.0", "Partial matrix was lost");
    for (let i = 1; i < 25; i++) {
      p.fill("Row " + (Math.floor(i / 5) + 1) + ", column " + (i % 5 + 1), i === 5 ? "2" : i % 6 === 0 ? "1" : "0");
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await p.click("Next");
    await p.prompt("Plot (2, −1).");
    await p.point(".coordinate-grid", .7, .6);
    p.assert(p.input("Point 1 X").value === "2" && p.input("Point 1 Y").value === "-1", "Wrong plot point");
    await p.click("Next");
    await p.prompt("Enter x squared minus one.");
  `);
  console.log("PASS hotspot, partial matrix across restart, and plot point in WKWebView");

  if (ime) {
    await verify(`
      window.imeTrace = [];
      for (const type of ["compositionstart", "compositionend", "keydown"]) {
        window.addEventListener(type, event => {
          if (event.isTrusted && (type !== "keydown" || event.key === "Enter" || event.code === "Enter" || event.keyCode === 229)) {
            window.imeTrace.push({ type, key: event.key, physical: event.code, composing: event.isComposing, code: event.keyCode, data: event.data });
          }
        }, true);
      }
      p.input("Your answer").focus();
    `);
    console.log("IME_READY", app.pid);
    const trace = await waitForIme(`
      const trace = window.imeTrace;
      if (trace.some(event => event.type === "compositionstart") && trace.some(event => event.type === "compositionend" && event.data)) {
        return [...trace];
      }
    `, "No committed Pinyin composition seen", 180);
    await sleep(250);
    const stayed = await verify(`return document.querySelector(".quiz-prompt")?.textContent.includes("Enter x squared minus one.");`);
    console.log("IME_TRACE", JSON.stringify({ trace, stayed }));
    assert.ok(stayed, "Composing Return advanced the quiz");
    await verify(`window.imeTrace = []; p.fill("Your answer", "(x+1)(x-1)");`);
    console.log("IME_REGULAR_ENTER_READY");
    const regular = await waitForIme(`
      if (document.querySelector(".quiz-prompt")?.textContent.includes("1.5 meters")) return window.imeTrace;
    `, "Regular Return never advanced", 120);
    assert.ok(regular.some(event => event.type === "keydown" && event.key === "Enter" && !event.composing),
      "Expected a regular trusted Return keydown");
    console.log("PASS regular Return advanced after Pinyin committed");
  } else {
    await verify(`p.fill("Your answer", "(x+1)(x-1)"); await p.click("Next");`);
  }
  await verify(`
    await p.prompt("1.5 meters");
    p.assert(p.input("Your answer").inputMode === "text", "Conversion input needs a text keyboard");
    p.fill("Your answer", "150 cm");
    await p.click("Next");
    await p.prompt("identity matrices");
    p.fill("Your answer", "They leave the input unchanged.");
    p.assert(!document.body.innerText.includes(${JSON.stringify(modelAnswer)}), "Written key leaked");
    await p.click("Review and submit");
    await p.click("Submit exam");
    await p.score("4 of 5 correct");
    p.assert(document.body.innerText.includes("1 awaiting rubric marks"), "Pending written mark missing");
    await p.click("Back to quizzes");
    await p.saved();
  `);
  await stop();
  await launch();
  await verify(`
    await p.click("Practice quizzes", ".beside button");
    await p.summary("Past quizzes and results");
    await p.click("Review results: Synthetic Mac formats");
    await p.score("4 of 5 correct");
    await p.click("Mark written answers (1)");
    p.assert(document.body.innerText.includes(${JSON.stringify(modelAnswer)}), "Missing pending model answer");
    p.input("Says they leave the input unchanged.").click();
    await p.click("Save rubric mark");
    await p.score("5 of 6 correct");
    p.assert(document.body.innerText.includes(${JSON.stringify(modelAnswer)}), "Saved model answer disappeared");
    p.assert(document.body.innerText.includes("Row 2, column 1: 2 (correct: 0)"), "Missing matrix feedback");
    p.assert(!!document.querySelector(".diagram-region"), "Missing hotspot feedback");
    await p.saved();
  `);
  let final = await snapshot();
  for (let i = 0; i < 30 && final.workspace.questionAttempts.length < 6; i++) {
    await sleep(100);
    final = await snapshot();
  }
  assert.deepEqual(final.media, seeded.media);
  assert.deepEqual(final.workspace.questionAttempts.map(a => a.correct), [true, false, true, true, true, true]);
  assert.equal(final.workspace.assessmentRuns.at(-1).responses["mac-q6"][0], "They leave the input unchanged.");
  console.log("PASS all six WKWebView formats, pending and settled rubric review, exact answer text and image digest");
} finally {
  await stop();
  const stores = join(homedir(), "Library", "WebKit", "local.lumen.learning.proof", "WebsiteDataStore");
  await rm(join(stores, store), { recursive: true, force: true });
  await rm(profile, { recursive: true, force: true });
}
