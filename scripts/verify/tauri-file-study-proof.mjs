// The staged proof executable runs hidden, with a new synthetic WebKit store.
// npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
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
  throw Error(label + " · last reply " + result);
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
  assert.equal(await evalPage(`const today = document.querySelector('.sidebar [data-warm-verb="study"]') || button("Today");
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

  const revised = source + "\n\nRevision note: the blue case tag becomes gold.\n";
  assert.equal(await evalPage(`
    const input = document.querySelector(".rehearsal input[type=file]");
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(course))}], "study-lab.course.json", { type: "application/json" }));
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
  await until("New revision is offered separately", 'button("Use latest revision")');
  await click("Use latest revision");
  await until("Latest worked example offers a new drill", 'button("Try an independent sort")');
  await click("Try an independent sort");
  await until("Updated gold case opens independently and unplaced", 'byLabel("Category for Gold case tag")?.value === ""');
  await stop();

  // Choice lesson: worked pair, help, edit, cold reopen, unseen case, renamed copy.
  start();
  await until("Cold reopen returns to file study", 'window.lumenDesktop && button("Sort a dispatch handoff")');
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
    'document.querySelector(".save-bar")?.textContent.includes("Saved on this device") && document.body.innerText.includes("This session is on an earlier course revision")');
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
    await answerNow([...edited.lessons.find(lesson => lesson.id === "tickets").questions]);
    await click("Check answer");
    if (onRenamed) break;
  }
  await until("Renamed copy is labeled seen before, after help",
    'document.querySelector(".choice-lab")?.innerText.includes("Seen before, after help. Not counted as independent.") && !document.querySelector(".choice-lab")?.innerText.includes("Answered without help")');
  await stop();
} finally {
  if (app && app.exitCode === null && !app.killed) app.kill();
  await writeFile(join(dir, "checks.json"), JSON.stringify(receipt, null, 2) + "\n");
}
