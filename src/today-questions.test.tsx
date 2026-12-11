import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Today from "./TodayPage";
import { blank } from "./model";
import { answerRun, newItem, saveCollection, startRun, submitRun } from "./assessment";
import { buildDueQuestions } from "./weak-spots";
import { HOME_MIXED_ID } from "./quiz-practice";

const DAY = 86_400_000;
const now = 100 * DAY;
const noop = () => {};
function fixture() {
  let w = blank();
  w.sources = [{ id: "synthetic", title: "Synthetic", location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: "Synthetic passage.", original: "Synthetic passage.", name: "synthetic.txt", created: 1, modified: 1 }] }];
  const q = { ...newItem({ id: "synthetic", revision: "r1", title: "Synthetic", excerpt: "Synthetic passage." }),
    id: "synthetic-question", prompt: "Synthetic: which value?", key: ["a"],
    options: [{ id: "a", text: "First", rationale: "Synthetic correct." }, { id: "b", text: "Second", rationale: "Synthetic incorrect." }],
    explanation: "Synthetic explanation.", meta: { status: "reviewed" as const } };
  w = saveCollection(w, { id: "synthetic-collection", title: "Synthetic collection", items: [q], updated: 1 });
  w = startRun(w, w.questionCollections![0], "test", [q], 0, now - 3 * DAY);
  const run = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, run, q.id, ["a"], now - 3 * DAY + 1);
  return submitRun(w, run, now - 3 * DAY + 2);
}
function render(w = fixture(), enabled = true) {
  return renderToStaticMarkup(<Today w={w} now={now} enabled={enabled} read={noop} openNote={noop}
    openSchedule={noop} markRead={noop} resumeStudy={noop} resumeQuiz={noop} review={noop}
    reviewQuestions={noop} browse={noop} openLibrary={noop} openPracticeQuestions={noop} startMixedQuestions={noop} add={noop} />);
}

it("surfaces due quiz questions on Today while retaining card review", () => {
  const html = render();
  expect(html).toContain("1 question to review today.");
  expect(html).toContain('aria-label="Question review"');
  expect(html).toContain("Review due questions (1)");
  expect(html.indexOf("Review due questions (1)")).toBeGreaterThan(html.indexOf("Next up"));
  expect(html).not.toContain("Nothing scheduled for today.");
});

it("offers only the existing resume action when a due review is unfinished", () => {
  let w = fixture();
  const items = buildDueQuestions(w, 10, now).items.map((p) => p.q);
  w = startRun(w, { id: "quiz:due", title: "Due review", items, updated: now }, "practice", items, 0, now);
  const html = render(w);
  expect(html).toContain("Resume Due review");
  expect(html).not.toContain("Review due questions (1)");
});

it("does not enable a new question review while an active test blocks studying", () => {
  let w = fixture();
  const collection = w.questionCollections![0];
  w = startRun(w, collection, "test", collection.items, 0, now);
  expect(render(w, false)).toMatch(/<button class="(primary|quiet)" disabled=""[^>]*>Review due questions \(1\)<\/button>/);
});

it("ranks unfinished work first and says why each row is there", () => {
  let w = fixture();
  w = startRun(w, w.questionCollections![0], "practice", w.questionCollections![0].items, 0, now);
  const html = render(w);
  expect(html.indexOf("Resume Synthetic collection")).toBeLessThan(html.indexOf("Review due questions (1)"));
  expect(html).toMatch(/<button class="primary"[^>]*>Resume Synthetic collection<\/button>/);
  expect(html).toContain("Quiz · question 1 of 1");
});

it("offers sized mixed practice from Home and an unfinished run only once", () => {
  let w = fixture();
  expect(render(w)).toContain("Start mixed practice (1)");
  const { items } = w.questionCollections![0];
  w = startRun(w, { id: HOME_MIXED_ID, title: "Mixed practice", items, updated: now }, "practice", items, 0, now);
  const html = render(w);
  expect(html.match(/resume mixed practice/gi)).toHaveLength(1);
  expect(html).not.toContain("Start mixed practice (1)");
});
