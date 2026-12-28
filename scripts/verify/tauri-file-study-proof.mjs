// The staged proof executable runs hidden, with a new synthetic WebKit store.
// npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
import { longChoice } from "./long-choice.mjs";
import { playlistEdit } from "./playlist-edit.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const base = resolve("work/rehearsal/delivery");
await mkdir(base, { recursive: true });
const dir = await mkdtemp(join(base, "native-"));
const binary = resolve(process.argv[2] ?? "src-tauri/target/release/lumen-desktop");
const executable = await readFile(binary);
assert.ok(executable.includes("local.lumen.learning.proof") && executable.includes("LUMEN_PROOF_BACKGROUND"),
  "Use a proof-feature executable compiled with the separate Lumen Proof identifier.");
const store = randomBytes(16).toString("hex");
process.env.LUMEN_PROOF_DIR = dir;
const { run } = await import("./tauri-driver.mjs");
const fixture = "studio/examples/rehearsal/";
const course = JSON.parse(await readFile(fixture + "study-lab.course.json", "utf8"));
const source = await readFile(fixture + "dispatch-handoff.md", "utf8");
course.lessons[1].challenge.tokens.find(token => token.id === "case").label = "Gold case tag";
course.lessons[1].challenge.placements.case = "south";
course.lessons[1].challenge.reason = "All three items have gold tags after the revision.";
const tickets = course.lessons.find(lesson => lesson.id === "tickets");
const [keepCase] = tickets.questions;
const renamed = { ...keepCase, id: "keep-renamed", prompt: keepCase.prompt.toLowerCase().replace("?", " ?"),
  options: [...keepCase.options].reverse().map(o => ({ ...o, id: "r-" + o.id })), key: "r-" + keepCase.key };
const edited = structuredClone(course);
const editedTickets = edited.lessons.find(lesson => lesson.id === "tickets");
editedTickets.questions = [renamed, ...tickets.questions.slice(1)];
const receipt = [];

let app;
function start() {
  const env = { ...process.env, LUMEN_PROOF_DIR: dir, LUMEN_PROOF_STORE: store, LUMEN_PROOF_BACKGROUND: "1" };
  delete env.LUMEN_PROOF_SINGLE_INSTANCE;
  delete env.LUMEN_PROOF_BACKUP_DIR;
  app = spawn(binary, [], {
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
}
const helpers = `
  const button = name => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === name);
  const inView = element => {
    const box = element?.getBoundingClientRect();
    return !!box && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
  };
  const byLabel = name => [...document.querySelectorAll("select")].find(s => s.getAttribute("aria-label") === name);
  const placed = name => [...document.querySelectorAll(".category-bucket")].find(el => el.getAttribute("aria-label") === name)?.innerText;
`;
const evalPage = (script, timeout = 2500) => run(helpers + script, timeout);
async function until(label, expression) {
  const end = Date.now() + 15000;
  let result;
  do {
    if (app.exitCode !== null) throw Error("Proof executable exited before " + label);
    result = await evalPage(`return Boolean(${expression});`).catch(error => error.message);
    if (result === true) {
      receipt.push(label);
      console.log("PASS", label);
      return;
    }
    await delay(120);
  } while (Date.now() < end);
  const state = await evalPage(`return {
    lesson: document.querySelector(".rehearsal h1")?.textContent,
    actions: [...document.querySelectorAll(".rehearsal-controls button")].map(b => b.textContent.trim()),
    focus: document.activeElement?.tagName,
    height: innerHeight,
    controlsBottom: document.querySelector(".rehearsal-controls")?.getBoundingClientRect().bottom,
    alert: document.querySelector("[role=alert]")?.textContent?.slice(0, 180)
  };`).catch(error => error.message);
  throw Error(label + " · last reply " + result + " · " + JSON.stringify(state));
}
async function click(label) {
  assert.equal(await evalPage(`const b = button(${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true;`),
    true, "Missing enabled action " + label);
}
async function pick(token, category) {
  assert.equal(await evalPage(`
    const control = byLabel(${JSON.stringify("Category for " + token)});
    if (!control) return false;
    control.value = ${JSON.stringify(category)};
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true, "Missing category picker for " + token);
}
async function stop() {
  const exited = once(app, "exit");
  await evalPage('setTimeout(() => window.__TAURI_INTERNALS__.invoke("desktop_quit"), 200); return true;');
  const [code, signal] = await Promise.race([exited, delay(6000, [null, "timeout"], { ref: false })]);
  assert.equal(signal, null);
  assert.equal(code, 0);
}

try {
  start();
  await until("Fresh hidden WKWebView opens Today on bundled assets",
    'window.lumenDesktop && location.protocol === "tauri:" && !document.hasFocus() && button("Start file study")');
  await click("Start file study");
  await until("First vocabulary cue and source button appear",
    'document.querySelector(".rehearsal-cue h2")?.textContent === "预订" && button("Original source")');
  await click("Sort a dispatch handoff");
  await until("Worked example offers the independent sort", 'button("Try an independent sort")');
  await click("Try an independent sort");
  await until("First placement control is available", 'byLabel("Category for Blue case tag")');
  await pick("Blue case tag", "north");
  await until("First response is recorded without locking the sort",
    'placed("North bin")?.includes("Blue case tag") && button("Check placements")?.disabled');
  assert.equal(await evalPage(`const today = document.querySelector('#workspace-side [data-warm-verb="study"]') || button("Today");
    if (!today) return false; today.click(); return true;`), true);
  await until("Today names the pending lesson and one saved placement",
    'document.querySelector("#today-file-position")?.textContent.includes("Sort a dispatch handoff") && document.querySelector("#today-file-position")?.textContent.includes("1 of 3 placed")');
  await click("Resume file study");
  await until("Resume returns to the previously placed token", 'placed("North bin")?.includes("Blue case tag")');
  await click("Original source");
  await until("Original passage receives focus",
    'document.querySelector("dialog[open]") && document.activeElement?.id === "rehearsal-source-tag-rule"');
  await click("Back to study");
  await until("Source return restores focus and keeps the partial response",
    '!document.querySelector("dialog") && document.activeElement === button("Original source") && placed("North bin")?.includes("Blue case tag")');

  const partial = structuredClone(course);
  for (const q of partial.lessons.find(l => l.id === "timing").questions.slice(1)) delete q.timing;
  const revised = source + "\n\nRevision note: the blue case tag becomes gold.\n";
  assert.equal(await evalPage(`
    const input = document.querySelector(".rehearsal input[type=file]");
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(partial))}], "study-lab.course.json", { type: "application/json" }));
    files.items.add(new File([${JSON.stringify(revised)}], "dispatch-handoff.md", { type: "text/markdown" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true);
  await until("Changed author files show a revision review", 'button("Save course revision")');
  await click("Save course revision");
  await until("Revision saves while the original attempt stays pinned",
    'document.querySelector(".save-bar")?.textContent.includes("Saved on this device") && document.body.innerText.includes("finishing a sort on its original course revision")');
  await stop();

  start();
  await until("Cold native reopen restores the pinned partial sort",
    'placed("North bin")?.includes("Blue case tag") && document.body.innerText.includes("finishing a sort on its original course revision")');
  await pick("Gold envelope tag", "south");
  await pick("Gold parcel tag", "south");
  await until("The original answers can be checked", 'button("Check placements") && !button("Check placements").disabled');
  await click("Check placements");
  await until("Original key and source assistance are both retained", 'document.body.innerText.includes("Checked with source help.") && button("Return to worked example")');
  await click("Return to worked example");
  await until("The accepted revision takes effect once the original sort is finished",
    'button("Try an independent sort") && !document.querySelector(".rehearsal-notice")');
  await click("Try an independent sort");
  await until("Updated gold case opens independently and unplaced", 'byLabel("Category for Gold case tag")?.value === ""');
  await stop();

  // Choice lesson: worked pair, help, edit, cold reopen, unseen case, renamed copy.
  start();
  await until("Cold reopen returns to file study", 'window.lumenDesktop && button("Sort a dispatch handoff")');
  await click("Compare 才 and 就");
  await click("Try multiple choice");
  await until("Library question opens", 'document.querySelector(".choice-lab legend")?.innerText.includes("library")');
  assert.equal(await evalPage(`
    const row = [...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.includes("才"));
    row.querySelector("input").click();
    return true;
  `), true);
  await click("Review timing comparisons");
  await until("Timing upgrade offers only six missing comparisons", 'document.querySelector(".rehearsal-review")?.innerText.includes("6 new timing comparisons")');
  await click("Save course revision");
  await until("Saved answer stays pinned during timing upgrade", 'document.querySelector(".choice-lab input:checked") && !button("Use latest revision") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen keeps the selected response on the original timing question", 'document.querySelector(".choice-lab input:checked")?.closest("label")?.innerText.includes("才") && button("Check answer") && !button("Use latest revision")');
  await click("Check answer");
  await click("Show when my choice fits");
  await until("Expecting eight makes the nine o’clock opening late", 'document.querySelector(".timing-line")?.textContent === "图书馆九点才开门。"');
  await click("Expect 10:00");
  await click("Original source");
  await until("Timing comparison opens its own source", 'document.activeElement?.id === "rehearsal-source-timing"');
  await click("Back to study");
  await until("Changed expectation saved", 'document.querySelector(".timing-line")?.textContent === "图书馆九点就开门了。" && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold restart keeps the nine o’clock opening and ten o’clock expectation", 'document.querySelector(".timing-line")?.textContent === "图书馆九点就开门了。" && button("Expect 10:00")?.getAttribute("aria-pressed") === "true"');
  await click("Back to answer review");
  await until("Timing comparison preserved one unassisted miss", 'document.querySelector(".choice-lab")?.innerText.includes("1 check on this revision · 0 assisted") && document.querySelector(".choice-lab label[data-picked=true]")?.innerText.includes("才")');
  await click("Use latest revision");
  await click("Try another case");
  await until("Train question follows the saved library miss", 'document.querySelector(".choice-lab legend")?.innerText.includes("train")');
  assert.equal(await evalPage(`
    const row = [...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.includes("就"));
    row.querySelector("input").click();
    return true;
  `), true);
  await click("Check answer");
  await click("Show when my choice fits");
  await until("New train comparison works and keeps the earlier check",
    'document.querySelector(".timing-line")?.textContent === "火车七点就到了。" && document.querySelector(".choice-lab")?.innerText.includes("1 check on 1 earlier revision")');
  await until("Lesson list offers the ticket lesson", 'button("Draw two tickets")');
  await click("Draw two tickets");
  await click("Put it back");
  await until("Worked pair shows the returned-ticket result", 'document.querySelector(".choice-lab")?.innerText.includes("4/25")');
  await click("Try multiple choice");
  const answerNow = async (questions) => assert.equal(await evalPage(`
    const stem = document.querySelector(".choice-lab legend")?.innerText.trim();
    const q = ${JSON.stringify(questions)}.find(entry => entry.prompt === stem);
    if (!q) return "unknown stem: " + stem;
    const label = q.options.find(o => o.id === q.key).label;
    const row = [...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.split("\\n")[0].trim() === label);
    if (!row) return "missing option " + label;
    row.querySelector("input").click();
    return true;
  `), true);
  await until("First case is on screen", `document.querySelector(".choice-lab legend")?.innerText.trim() === ${JSON.stringify(keepCase.prompt)}`);
  await click("Review example with help");
  await click("Try multiple choice");
  await answerNow(tickets.questions);
  await click("Check answer");
  await until("Help is recorded on the first check", 'document.querySelector(".choice-lab")?.innerText.includes("Example or source opened · assisted")');
  await until("Autosave finished", 'document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  assert.equal(await evalPage(`
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(edited))}], "study-lab.course.json", { type: "application/json" }));
    const input = document.querySelector(".rehearsal input[type=file]");
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true);
  await until("Edit renaming the answered case is offered for review", 'button("Save course revision")');
  await click("Save course revision");
  await until("Saved edit leaves the answered case on its earlier revision",
    'document.querySelector(".save-bar")?.textContent.includes("Saved on this device") && document.body.innerText.includes("version you answered") && button("Use latest revision") && document.querySelector(".choice-lab")?.innerText.includes("Example or source opened · assisted")');
  await stop();

  start();
  await until("Cold reopen keeps the assisted answer review", 'document.querySelector(".choice-lab")?.innerText.includes("Example or source opened · assisted") && button("Use latest revision")');
  await click("Use latest revision");
  await until("Latest revision starts with no checks of its own", 'document.querySelector(".choice-lab")?.innerText.includes("0 checks on this revision")');
  await click("Try another case");
  await until("The renamed copy is skipped for an unseen case", `document.querySelector(".choice-lab legend")?.innerText.trim() === ${JSON.stringify(tickets.questions[1].prompt)}`);
  await answerNow(tickets.questions);
  await click("Check answer");
  await until("Unseen case after help counts as answered without help", 'document.querySelector(".choice-lab")?.innerText.includes("Answered without help.")');
  for (let guard = 0; guard < 12; guard++) {
    await click("Return to example");
    assert.equal(await evalPage(`const b = button("Try another case") || button("Repeat a case"); if (!b) return false; b.click(); return true;`), true);
    const onRenamed = await evalPage('return document.querySelector(".choice-lab legend")?.innerText.trim();') === renamed.prompt;
    if (onRenamed) {
      // Deliberately choose replacement on a question that keeps the first ticket out.
      assert.equal(await evalPage(`
        const wrong = [...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.includes("3/6 × 3/6"));
        if (!wrong) return false;
        wrong.querySelector("input").click();
        return true;
      `), true);
    } else await answerNow(editedTickets.questions);
    await click("Check answer");
    if (onRenamed) break;
  }
  await until("Renamed copy is labeled seen before, after help",
    'document.querySelector(".choice-lab")?.innerText.includes("Seen before, after help. Not counted as independent.") && !document.querySelector(".choice-lab")?.innerText.includes("Answered without help")');
  await click("Show when my choice fits");
  await until("Comparison uses the six-ticket case and selected rule",
    'document.querySelector(".ticket-equation")?.textContent.includes("3/6 × 3/6 = 9/36")');
  await click("Keep the first out");
  await until("Switching rules keeps the same bag and saves",
    'document.querySelector(".ticket-equation")?.textContent.includes("3/6 × 2/5 = 6/30") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen preserves the comparison and the selected rule",
    'document.querySelector(".ticket-equation")?.textContent.includes("3/6 × 2/5 = 6/30") && button("Back to answer review")');
  await click("Back to answer review");
  await until("Returning preserves the original miss and prior help",
    'document.querySelector(".choice-lab")?.innerText.includes("That choice doesn’t fit this case. Seen before, after help.")');
  // Open a separate authored course through the same input as the learner.
  const method = JSON.parse(await readFile(fixture + "ticket-method.course.json", "utf8"));
  const passage = await readFile(fixture + "tickets.md", "utf8");
  assert.equal(await evalPage(`
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(method))}], "ticket-method.course.json", { type: "application/json" }));
    files.items.add(new File([${JSON.stringify(passage)}], "tickets.md", { type: "text/markdown" }));
    const input = document.querySelector(".rehearsal input[type=file]");
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true);
  await until("The method lesson and source open together", 'button("Save course revision") && document.querySelector(".rehearsal-review")?.innerText.includes("Probability practice")');
  await click("Save course revision");
  await until("The new lesson opens at the worked example", 'button("Try multiple choice") && document.querySelector(".rehearsal h1")?.innerText.includes("Can the same ticket win twice?")');
  const exampleVisible = 'inView(document.querySelector(".choice-lab h2")) && inView(document.querySelector(".ticket-equation")) && inView(document.querySelector(".ticket-lab input[type=range]"))';
  await until("Worked ticket example and first practice action fit before clicking", exampleVisible + ' && inView(button("Try multiple choice"))');
  await click("Try multiple choice");
  await click("Original source");
  await until("The method lesson cites the replacement passage", 'document.activeElement?.id === "rehearsal-source-replacement"');
  await click("Back to study");
  const cases = method.lessons[0].questions;
  await answerNow(cases);
  await click("Check answer");
  await until("The first response is assisted and saved", 'document.querySelector(".choice-lab")?.innerText.includes("1 check on this revision · 1 assisted") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen keeps the assisted method response", 'button("Return to example") && document.querySelector(".choice-lab")?.innerText.includes("Example or source opened · assisted")');
  await click("Return to example");
  await until("Returned example and next case are visible and saved", exampleVisible + ' && inView(button("Try another case")) && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen keeps the example and next case together", exampleVisible + ' && inView(button("Try another case"))');
  await click("Try another case");
  await until("The next case asks for a rule before arithmetic", 'document.querySelector(".choice-lab legend")?.innerText.includes("one handful")');
  await answerNow(cases);
  await click("Check answer");
  await until("The method choice is separate from the assisted example", 'document.querySelector(".choice-lab")?.innerText.includes("Correct. Answered without help.") && document.querySelector(".choice-lab")?.innerText.includes("2 checks on this revision · 1 assisted")');
  await click("Return to example");
  await click("Try another case");
  await until("The calculation still requires its own answer", 'document.querySelector(".choice-lab legend")?.innerText.includes("envelope") && button("Check answer")?.disabled');
  await click("Original source");
  await until("The calculation opens its source before checking", 'button("Back to study")');
  await click("Back to study");
  await answerNow(cases);
  await click("Check answer");
  await until("Calculation is recorded separately", 'document.querySelector(".choice-lab")?.innerText.includes("3 checks on this revision · 2 assisted")');
  const playlist = playlistEdit(method);
  assert.equal(await evalPage(`
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(playlist))}], "playlist.course.json", { type: "application/json" }));
    const input = document.querySelector(".rehearsal input[type=file]");
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true);
  await until("The new context is offered for review", 'button("Save course revision")');
  await click("Save course revision");
  await click("Use latest revision");
  await click("Try another case");
  await until("A product with added explanations is skipped in favor of the new context",
    'document.querySelector(".choice-lab legend")?.innerText.includes("shuffles 12 different songs") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen shows the playlist with no worked model or selected answer",
    'document.querySelector(".choice-lab legend")?.innerText.includes("shuffles 12 different songs") && !document.querySelector(".ticket-lab") && button("Check answer")?.disabled');
  await until("The resumed prompt and Check answer fit together",
    'inView(document.querySelector(".choice-lab legend")) && inView(button("Check answer"))');
  await answerNow(playlist.lessons[0].questions);
  await until("The selected playlist answer saves before closing",
    'document.querySelector(".choice-lab input:checked") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen focuses the saved choice with Check answer visible",
    'document.activeElement?.matches(".choice-lab input:checked") && inView(button("Check answer")) && !button("Check answer").disabled && document.querySelector(".choice-lab [role=status]")?.textContent.includes("Ready to check")');
  await click("Check answer");
  await until("The first playlist answer retains the three earlier checks",
    'document.querySelector(".choice-lab")?.innerText.includes("Correct. Answered without help.") && document.querySelector(".choice-lab")?.innerText.includes("3 checks on 1 earlier revision (2 assisted)")');
  await until("The verdict and return action fit together",
    'inView(document.querySelector(".choice-lab [role=status]")) && inView(button("Return to example"))');
  const expanded = longChoice(method);
  assert.equal(await evalPage(`
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(expanded))}], "long.course.json", { type: "application/json" }));
    const input = document.querySelector(".rehearsal input[type=file]");
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  `), true);
  await until("The edited long question is offered for review", 'button("Save course revision")');
  await click("Save course revision");
  await click("Use latest revision");
  await click("Try another case");
  await until("All six options are available before checking", 'document.querySelectorAll(".choice-lab label").length === 6');
  assert.equal(await evalPage(`
    const wrong = [...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.includes("spinning the drum"));
    if (!wrong) return false;
    wrong.querySelector("input").click();
    return true;
  `), true);
  await click("Check answer");
  const reviewFits = `inView(document.querySelector(".choice-lab legend")) &&
    inView(document.querySelector(".choice-lab [role=status]")) && inView(button("Return to example")) &&
    inView(document.querySelector(".choice-lab label[data-picked=true]")) &&
    inView([...document.querySelectorAll(".choice-lab label")].find(l => l.innerText.includes("· Correct")))`;
  await until("A long miss keeps the prompt, both explanations, verdict and return visible", reviewFits);
  await until("Long answer saved", 'document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen keeps the long review and original miss", reviewFits +
    ' && document.querySelector(".choice-lab [role=status]").innerText.includes("doesn’t fit this case")');
  await click("Original source");
  await until("The long review opens its cited section", 'document.activeElement?.id === "rehearsal-source-replacement"');
  await click("Back to study");
  await until("Source return keeps the miss and recognizes the familiar calculation",
    'document.querySelector(".choice-lab label[data-picked=true]")?.innerText.includes("spinning the drum") && document.querySelector(".choice-lab [role=status]")?.innerText.includes("Same calculation with more choices. Previously tried with help. Not counted as independent.")');
  await click("Return to example");
  await until("The worked example returns after the long review", 'button("Retry a missed case") && document.querySelector(".ticket-equation")');
  await click("Retry a missed case");
  await answerNow(expanded.lessons[0].questions);
  await click("Check answer");
  await until("Two expanded checks saved without new help",
    'document.querySelector(".choice-lab")?.innerText.includes("2 checks on this revision · 0 assisted") && document.querySelector(".save-bar")?.textContent.includes("Saved on this device")');
  await stop();
  start();
  await until("Cold reopen distinguishes earlier help from the unassisted repeat",
    'document.querySelector(".choice-lab [role=status]")?.innerText.includes("Correct. Seen before, after help. Not counted as independent.") && document.querySelector(".choice-lab")?.innerText.includes("2 checks on this revision · 0 assisted")');
  await stop();
} finally {
  if (app && app.exitCode === null && !app.killed) app.kill();
  await writeFile(join(dir, "checks.json"), JSON.stringify(receipt, null, 2) + "\n");
}
