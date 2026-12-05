// npm run build && npx tauri build --features proof --no-bundle --config src-tauri/tauri.proof.conf.json
// node scripts/verify/tauri-launchpad-proof.mjs
// Drives the native WKWebView with disposable data. The normal app is untouched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pdf } from "./pdf-fixture.mjs";

const root = await mkdtemp(resolve("work/launchpad-native-"));
process.env.LUMEN_PROOF_DIR = root;
const { run } = await import("./tauri-driver.mjs");
let store = randomBytes(16).toString("hex");
const binary = resolve("src-tauri/target/release/lumen-desktop");

const now = Date.now();
const marker = {
  id: "marker", revision: 1, term: "Marker Alpha", definition: "",
  alternatives: [], explanation: "", notes: "", tags: "", starred: false,
  definitionImage: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=",
  hotspot: { x: .5, y: .5 },
};
const card = (id, term) => {
  const { definitionImage, hotspot, ...base } = marker;
  return { ...base, id, term, definition: "Answer for " + term };
};
const set = (id, title, cards, archived = false) =>
  ({ id, title, cards, archived, description: "", favorite: false, updated: now });
const review = (card, due) => ({
  cardId: card.id, revision: card.revision, due,
  last: now - 86400000, interval: 1, known: 0, correct: 1, wrong: 0, streak: 1,
});
const archived = card("archive", "Archived card");
const texts = ["Synthetic PDF first page", "Synthetic PDF gap", "Synthetic PDF third page", "Synthetic PDF last page"];
const source = {
  id: "pdf", title: "Synthetic shared PDF", location: "synthetic.pdf", author: "",
  kind: "PDF", missing: false, current: "pdf-r1",
  revisions: [{
    id: "pdf-r1", name: "synthetic.pdf", modified: now, created: now,
    original: "data:application/pdf;base64," + pdf(texts).toString("base64"),
    text: texts.map((text, i) => `Page ${i + 1}\n${text}`).join("\n\n"),
    extraction: { adapter: "pdfjs", version: "fixture", warnings: [],
      pages: texts.map((text, i) => ({ text, number: i + 1 })) },
  }],
};
const item = (id, title, page) => ({
  id, revision: 1, format: "single-choice", prompt: title,
  options: [
    { id: "a", text: "Alpha", rationale: "Supported by the fixture." },
    { id: "b", text: "Beta", rationale: "A synthetic distractor." },
  ],
  key: ["a"], rule: "exact-set-v1", hints: [], explanation: "Synthetic feedback.",
  source: { id: source.id, revision: source.current, title: source.title, page, excerpt: texts[page - 1] },
});
const day = (id, title, page, scope) => ({
  id, date: "2026-01-05", topic: title,
  items: [{ kind: "source", target: source.id, revision: source.current, title, page, scope }],
});
const cards = [card("a", "Card A"), card("b", "Card B"), card("c", "Card C")];
const fixture = (mixed) => ({
  format: "lumen-backup", version: 1, workspace: {
    schema: 1,
    sets: [
      set("diagrams", "Diagrams", [marker]),
      set("archived", "Archived set", [archived], true),
      ...(mixed ? [set("text", "Text cards", cards)] : []),
    ],
    reviews: [
      review(marker, now - 50000), review(archived, now + 86400000),
      ...(mixed ? cards.map((c) => review(c, now - 40000)) : []),
    ],
    sources: [source], notes: [], folders: [], evidence: [], sessions: [],
    courses: [{
      id: "class", title: "Synthetic class", subject: "Fixture", description: "", objectives: [],
      readingSchedule: [day("one", "First assignment", 1, "PDF pp. 1, 3."), day("two", "Second assignment", 4, "PDF p. 4.")],
    }],
    questionCollections: [{
      id: "quiz", title: "Synthetic quiz collection", updated: now,
      items: [item("q1", "Synthetic question one?", 1), item("q2", "Synthetic question two?", 3)],
    }],
    preferences: { goal: 10, theme: "light", aiEnabled: false,
      aiEndpoint: "http://localhost:11434/api/chat", aiModel: "llama3.2" },
  },
});

const helpers = `
  const find = (selector) => document.querySelector(selector);
  const shown = (el) => el && !!el.getClientRects().length;
  const button = (name, selector = 'button') => [...document.querySelectorAll(selector)]
    .find((el) => shown(el) && (el.getAttribute('aria-label') === name || el.textContent.trim() === name));
  const until = async (test, label) => {
    for (let i = 0; i < 120; i++) {
      if (test()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(label + ': ' + (find('main') || document.body).innerText.slice(0, 1700));
  };
  const click = async (name, selector) => {
    await until(() => button(name, selector) && !button(name, selector).disabled, 'Missing button ' + name);
    button(name, selector).click();
  };
  const nav = (name) => click(name, '.sidebar button');
  const saved = () => until(() => find('.save-bar')?.innerText.includes('Saved on this device'), 'Workspace save');
  const go = (page) => until(() => route('page') === page && !find('.page-loading'), 'Expected route ' + page);
  const route = (key) => new URLSearchParams(location.hash.slice(1)).get(key);
  const text = (selector, expected) => until(() => find(selector)?.innerText.includes(expected), expected);
  const visible = (selector) => until(() => shown(find(selector)), selector);
  const absent = (selector) => {
    if (shown(find(selector))) throw Error('Unexpected visible ' + selector);
  };
  const select = async (selector, value) => {
    await visible(selector);
    const el = find(selector);
    el.value = String(value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
`;

let app;
async function openApp() {
  await rm(root + "/endpoint", { force: true });
  const started = Date.now();
  app = spawn(binary, [], {
    env: { ...process.env, LUMEN_PROOF_STORE: store },
    stdio: ["ignore", "ignore", "inherit"],
  });
  await Promise.race([
    once(app, "exit").then(([code]) => { throw Error("Proof app exited before it was ready: " + code); }),
    (async () => {
      for (let i = 0; i < 120; i++) {
        const info = await stat(root + "/endpoint").catch(() => undefined);
        if (info?.mtimeMs >= started - 50) return;
        await sleep(50);
      }
      throw Error("Proof endpoint did not start");
    })(),
  ]);
  await native(`await saved(); if (!window.lumenDesktop) throw Error('Expected native bridge'); return true;`);
}

async function stopApp() {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exited = once(app, "exit");
  app.kill();
  await exited;
}
const native = (script) => run(helpers + script);
async function restore(mixed) {
  await native(`
    await nav('Settings & backup'); await go('settings'); await visible('input[type=file]');
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(JSON.stringify(fixture(mixed)))}], 'synthetic.json', { type: 'application/json' }));
    const file = find('input[type=file]'); file.files = files.files;
    file.dispatchEvent(new Event('change', { bubbles: true }));
    await click('Restore validated backup');
    await until(() => !button('Restore validated backup'), 'Backup restore');
    await saved(); await nav('Today'); await go('home');
  `);
}
function pass(name) {
  console.log("PASS", name);
}

try {
  await openApp();
  await restore(false);
  await native(`
    await text('#today-due', 'Due to review'); await text('.today-count', '1 card');
    await nav('Progress'); await go('stats'); await text('main', '1 due now');
    await click('Review due cards'); await go('study');
    await visible('.diagram-frame, .study-workspace img');
    await click('I know this'); await click('Continue'); await saved();
    await click('Return to Progress'); await go('stats'); await text('main', '0 due now');
    await nav('Today'); await go('home'); await text('.today-count', '0 cards');
  `);
  pass("F1 · Today and Progress agree and native review launches the diagram marker");

  await stopApp();
  store = randomBytes(16).toString("hex");
  await openApp();
  await restore(true);
  const session = await native(`
    await click('Review across sets'); await go('study');
    await click('I know this'); await click('Continue'); await saved();
    await text('.study-workspace', '2 / 4');
    return route('session');
  `);
  assert.ok(session);
  await stopApp();
  await openApp();
  const afterRestart = await native(`
    await go('study'); await text('.study-workspace', '2 / 4'); await click('Back to Today');
    await go('home'); absent('.study-toolbar');
    await click('Continue mixed review'); await go('study'); await text('.study-workspace', '2 / 4');
    const resumed = route('session');
    await click('Back to Today'); await go('home');
    await click(button('Review across sets') ? 'Review across sets' : 'Review due cards'); await go('study');
    return [resumed, route('session')];
  `);
  assert.deepEqual(afterRestart, [session, session]);
  pass("F2 · Native relaunch and both Today actions resume the exact mixed session and position");

  await native(`
    await click('Back to Today'); await go('home');
    await click('Quick capture', '.today button'); await text('[role=dialog]', 'Quick capture');
    await click('Close dialog');
    await until(() => !find('[role=dialog]'), 'Close capture');
    await click('Browse study sets'); await go('sets');
    await click('Grouped decks', '.hub-tabs button'); await go('decks'); await visible('.study-toolbar');
    await click('Study sets', '.hub-tabs button'); await go('sets');
    const diagrams = [...document.querySelectorAll('.set-title-button')].find((el) => el.innerText.includes('Diagrams'));
    diagrams.click(); await go('set'); await click('Set up Learn'); await go('setup');
    await click('Back to set'); await go('set');
    const test = [...document.querySelectorAll('.mode-row button')].find((el) => el.innerText.includes('Feedback after submission'));
    test.click(); await go('setup'); await click('Back to set'); await go('set');
    await until(() => button('Set up Learn'), 'Canceled setup preserved Learn');
    await nav('Practice'); await click('Study sets', '.hub-tabs button'); await go('sets'); await click('Create set', 'main button'); await go('editor');
    if (!button('Study set')?.disabled) throw Error('Blank set offered study');
    await click('Back to set'); await go('set'); await click('Finish set'); await go('editor');
  `);
  pass("F4 · Blank sets lead to editing, canceled setup preserves Learn, and grouped browse remains reachable");

  await native(`
    await nav('Practice'); await click('Practice quizzes', '.hub-tabs button'); await go('quiz');
    await click('Start practice');
    await text('.quiz-count', 'Question 1 of 2');
    await visible('.quiz-options input'); find('.quiz-options input').click(); await click('Check answer');
    await text('.quiz-result', 'Synthetic feedback.');
    const citation = [...find('.quiz-result').querySelectorAll('button')]
      .find((el) => el.innerText.startsWith('Read source'));
    const page = citation.innerText.split('p. ').at(-1);
    citation.click(); await go('sources');
    await until(() => route('p') === page, 'Citation opened its PDF page');
    await click('Return to quiz'); await go('quiz');
    await text('.quiz-count', 'Question 1 of 2'); await text('.quiz-result', 'Synthetic feedback.');
    await until(() => document.activeElement === find('.quiz-result'), 'Checked feedback has focus');
    await click('Next'); await text('.quiz-count', 'Question 2 of 2');
    await click('Leave this quiz'); await nav('Today'); await go('home');
    await click('Resume Mixed topic practice'); await go('quiz'); await text('.quiz-count', 'Question 2 of 2');
    await visible('.quiz-options input'); find('.quiz-options input').click();
    await click('Check answer'); await click('Finish');
    await click('Review answers');
    const answer = document.querySelectorAll('.quiz-review')[1];
    [...answer.querySelectorAll('button')].find((el) => el.innerText.startsWith('Read source')).click();
    await go('sources');
    await click('Return to quiz'); await go('quiz');
    await text('.quiz-summary', 'Question 2');
    await until(() => document.activeElement?.innerText.includes('Question 2'), 'Returned answer has focus');
  `);
  pass("F3 · Practice and results citations return to feedback and the reviewed answer, with Today quiz resume");

  await native(`
    await nav('Today'); await go('home'); await click('First assignment'); await go('sources');
    if (button('Return to quiz')) throw Error('Ordinary reading inherited quiz navigation');
    await select('select[aria-label="PDF page"]', 2);
    await text('.source-reader-wrap, main', 'Outside assigned ranges');
    await select('select[aria-label="PDF page"]', 3);
    const mark = () => [...document.querySelectorAll('label')].find((el) => el.innerText.trim() === 'Mark assignment read')?.querySelector('input');
    await until(() => mark() && !mark().checked, 'Final page must stay unread');
    mark().click(); await until(() => mark().checked, 'Assignment marked read');
    mark().click(); await until(() => !mark().checked, 'Assignment reverted');
    mark().click(); await saved();
    await click('Back to reading schedule'); await go('courses');
    const first = find('input[aria-label="Mark First assignment as read"]');
    const second = find('input[aria-label="Mark Second assignment as read"]');
    if (!first?.checked || !second || second.checked) throw Error('Wrong assignment completed');
    await nav('Today'); await go('home');
    await until(() => !button('First assignment') && button('Second assignment'), 'Only unread assignment remains on Today');
  `);
  pass("F5 · Native PDF completion is explicit, reversible and scoped to the selected assignment");
} finally {
  await stopApp();
  await rm(root, { recursive: true, force: true });
}
