import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ActivityPage from "./ActivityPage";
import { blank, newCard, newSet, type Attempt, type Card, type Review, type Workspace } from "./model";
import { answerRun, blankFor, checkPractice, newItem, saveCollection, startRun, submitRun } from "./assessment";

const now = new Date(2026, 10, 25, 12).getTime();
const noop = () => {};
let savedRange: string | null;
beforeEach(() => {
  savedRange = null;
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.stubGlobal("sessionStorage", { getItem: () => savedRange, setItem: (_key: string, value: string) => { savedRange = value; } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fixture() {
  let w = blank();
  const source = { id: "source", revision: "r1", title: "Synthetic source", excerpt: "Synthetic answer is A." };
  w.sources = [{ id: source.id, title: source.title, location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const q = { ...newItem(source), id: "choice", prompt: "Synthetic question", explanation: "Synthetic correct answer is A.", options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"] };
  const written = { ...blankFor("short-answer", source), id: "written", prompt: "Synthetic explanation", explanation: "Synthetic model answer mentions A.", options: [{ id: "p", text: "Mention A", rationale: "Fixture" }], key: ["p"] };
  const collection = { id: "collection", title: "Synthetic quiz activity", items: [q, written], updated: 1 };
  w = saveCollection(w, collection);
  return { w, collection, q, written };
}
function render(w: Workspace, extras: Partial<Parameters<typeof ActivityPage>[0]> = {}) {
  return renderToStaticMarkup(<ActivityPage w={w} allAttempts={[]} checked={[]} correct={0} known={0} due={[]} reviews={[]}
    activeCards={[]} resumeStudy={noop} go={noop} openQuizResult={noop} {...extras} />);
}

it("shows quiz-only scores and pending rubrics without claiming this is the learner's first session", () => {
  let { w, collection, q, written } = fixture();
  w = startRun(w, collection, "test", [q, written], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = answerRun(w, id, q.id, ["a"], now - 90);
  w = answerRun(w, id, written.id, ["Synthetic written response"], now - 80);
  w = submitRun(w, id, now - 70);
  const html = render(w);
  expect(html).not.toContain("Your first session starts here");
  expect(html).toContain('aria-label="Quiz activity"');
  expect(html).toContain("1/1 correct");
  expect(html).toContain("<dt>Awaiting rubric marking</dt><dd>1</dd>");
  expect(html).toContain("<dt>Distinct scored questions</dt><dd>1</dd>");
  expect(html).toContain("<dt>Quiz sessions</dt><dd>1</dd>");
  expect(html).toContain('aria-label="Review quiz: Synthetic quiz activity"');
  expect(html).toContain("Daily quiz responses");
  expect(html).toContain("No card practice recorded yet.");
  expect(html).not.toContain("Checked card responses");
});

it("labels assisted practice retries and offers the existing unfinished run as a resume action", () => {
  let { w, collection, q } = fixture();
  w = startRun(w, collection, "practice", [q], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = checkPractice(answerRun(w, id, q.id, ["b"], now - 90), id, q.id, now - 80);
  w = checkPractice(answerRun(w, id, q.id, ["a"], now - 70), id, q.id, now - 60);
  const html = render(w);
  expect(html).toContain("1/2 correct");
  expect(html).toContain("<dt>Assisted responses</dt><dd>1</dd>");
  expect(html).toContain('aria-label="Resume quiz: Synthetic quiz activity"');
  expect(html).toContain("In progress");
});

it("restores the validated per-tab range and keeps an honest period-empty state for old quiz history", () => {
  let { w, collection, q } = fixture();
  const at = new Date(2026, 9, 1, 12).getTime();
  w = startRun(w, collection, "test", [q], 0, at);
  const id = w.assessmentRuns![0].id;
  w = submitRun(answerRun(w, id, q.id, ["a"], at + 1), id, at + 2);
  savedRange = "all";
  expect(render(w)).toContain('<button type="button" aria-pressed="true">All time</button>');
  expect(render(w)).toContain("1/1 correct");
  savedRange = "not-a-period";
  const defaultRange = render(w);
  expect(defaultRange).toContain('<button type="button" aria-pressed="true">7 days</button>');
  expect(defaultRange).toContain("No scored quiz responses in this period.");
  expect(defaultRange).not.toContain("Your first session starts here");
  savedRange = "30";
  expect(render(w)).toContain('<button type="button" aria-pressed="true">30 days</button>');
});

it("preserves the explicitly named card review flow beside quiz totals", () => {
  const { w } = fixture();
  const card = { ...newCard(), id: "card", term: "Synthetic due card" };
  const due: Review = { cardId: card.id, revision: card.revision, correct: 1, wrong: 0, known: 0, streak: 1, due: now - 1, last: now - 100, interval: 1 };
  const attempt: Attempt = { id: "card-attempt", cardId: card.id, revision: card.revision, prompt: "Synthetic", expected: "A", response: "A", correct: true, kind: "typed", time: now, latency: 60000 };
  const html = render(w, { allAttempts: [attempt], checked: [attempt], correct: 1, due: [due], reviews: [due], activeCards: [card], review: noop });
  expect(html).toContain("Card activity");
  expect(html).toContain("Card review queue");
  expect(html).toContain("Review due cards");
  expect(html).toContain("Synthetic due card");
  expect(html).toContain("1 minutes of recorded card response time");
});

it("keeps the genuinely fresh empty state and supports rendering without a quiz drill-down handler", () => {
  expect(render(blank())).toContain("Your first session starts here");
  let { w, collection, q } = fixture();
  w = startRun(w, collection, "test", [q], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = submitRun(answerRun(w, id, q.id, ["a"], now - 90), id, now - 80);
  const html = render(w, { openQuizResult: undefined });
  expect(html).toContain("Synthetic quiz activity");
  expect(html).toContain('<div class="quiz-activity-run">');
  expect(html).not.toContain('aria-label="Review quiz:');
});

it("shows unknown independence separately only when present and explains practice retry totals", () => {
  let { w, collection, q } = fixture();
  w = startRun(w, collection, "practice", [q], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = checkPractice(answerRun(w, id, q.id, ["b"], now - 90), id, q.id, now - 80);
  w = checkPractice(answerRun(w, id, q.id, ["a"], now - 70), id, q.id, now - 60);
  expect(render(w)).not.toContain("<dt>Independence unknown</dt>");
  w = { ...w, questionAttempts: w.questionAttempts!.map((a, i) => i === 0 ? { ...a, assistance: "unknown" as const } : a) };
  const html = render(w);
  expect(html).toContain("<dt>Assisted responses</dt><dd>1</dd>");
  expect(html).toContain("<dt>Independence unknown</dt><dd>1</dd>");
  expect(html).toContain("1 assisted");
  expect(html).toContain("1 independence unknown");
  expect(html).toContain("Practice totals count every check, including retries; saved quiz summaries use the first check per question.");
});

it("lists cards that keep slipping with their set, miss count and existing actions", () => {
  const { w } = fixture();
  const card: Card = { ...newCard(), id: "slip", term: "Synthetic slipping card", sourceId: "source" };
  const plain = { ...newCard(), id: "ok", term: "Synthetic steady card" };
  const set = { ...newSet(), id: "set", title: "Synthetic set", cards: [card, plain] };
  const rv = (c: Card, wrong: number): Review => ({ cardId: c.id, revision: c.revision, correct: 0, wrong, known: 0, streak: 0, due: now, last: now, interval: 0 });
  const withSet = { ...w, sets: [set], reviews: [rv(card, 5), rv(plain, 3)] };
  const html = render(withSet, { reviews: withSet.reviews, openCard: noop, openSource: noop });
  expect(html).toContain("Cards that keep slipping");
  expect(html).toContain("Synthetic slipping card");
  expect(html).toContain("Synthetic set · missed 5 times");
  expect(html).toContain("Edit set");
  expect(html).toContain("Open source");
  expect(html).not.toContain("Synthetic steady card");
  expect(render({ ...withSet, reviews: [rv(plain, 3)] }, { reviews: [rv(plain, 3)] })).not.toContain("Cards that keep slipping");
});

it("shows a Coming up forecast with text counts and hides it when nothing is scheduled", () => {
  const { w } = fixture();
  const a: Card = { ...newCard(), id: "fa", term: "Synthetic forecast a" };
  const b: Card = { ...newCard(), id: "fb", term: "Synthetic forecast b" };
  const set = { ...newSet(), id: "fs", title: "Synthetic forecast set", cards: [a, b] };
  const rv = (c: Card, due: number): Review => ({ cardId: c.id, revision: c.revision, correct: 1, wrong: 0, known: 0, streak: 1, due, last: now, interval: 1 });
  const day = 86_400_000;
  const withSet = { ...w, sets: [set], reviews: [rv(a, now - 3 * day), rv(b, now + day)] };
  const html = render(withSet, { reviews: withSet.reviews });
  expect(html).toContain('aria-label="Coming up"');
  expect(html).toContain("2 card reviews scheduled in the next 7 days");
  expect(html).toContain("Today");
  expect(html).toContain("Tomorrow");
  expect(render({ ...withSet, sets: [{ ...set, archived: true }] }, { reviews: withSet.reviews })).not.toContain("Coming up");
  expect(render(w)).not.toContain("Coming up");
});
