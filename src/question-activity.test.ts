import { expect, it } from "vitest";
import { blank } from "./model";
import { answerRun, blankFor, checkPractice, markTestRubric, newItem, saveCollection, startRun, submitRun } from "./assessment";
import { questionActivity, questionActivityBounds, RECENT_QUESTION_RUNS } from "./question-activity";

function fixture() {
  let w = blank();
  const source = { id: "source", revision: "r1", title: "Synthetic source", excerpt: "Synthetic answer is A." };
  w.sources = [{ id: source.id, title: source.title, location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const q = { ...newItem(source), id: "choice", prompt: "Synthetic question", options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"] };
  const written = { ...blankFor("short-answer", source), id: "written", prompt: "Synthetic explanation", options: [{ id: "p", text: "Mention A", rationale: "Fixture" }], key: ["p"], explanation: "The synthetic answer mentions A." };
  const c = { id: "collection", title: "Synthetic quiz activity", items: [q, written], updated: 1 };
  w = saveCollection(w, c);
  return { w, c, q, written };
}
const now = new Date(2026, 10, 25, 12).getTime();

it("shows completed quiz-only work and separates explicit pending written rubrics from scored answers", () => {
  let { w, c, q, written } = fixture();
  w = startRun(w, c, "test", [q, written], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = answerRun(w, id, q.id, ["a"], now - 90);
  w = answerRun(w, id, written.id, ["My explanation mentions A."], now - 80);
  w = submitRun(w, id, now - 70);
  const pending = questionActivity(w, 7, now);
  expect(pending).toMatchObject({ scored: 1, correct: 1, distinctQuestions: 1, sessions: 1, pendingRubric: 1, assisted: 0 });
  expect(pending.recentRuns[0]).toMatchObject({ id, title: c.title, scored: 1, pendingRubric: 1, inProgress: false });
  for (const key of ["items", "responses", "snapshot", "key"]) expect(pending.recentRuns[0]).not.toHaveProperty(key);
  w = markTestRubric(w, id, written.id, ["p"], now - 60);
  expect(questionActivity(w, 7, now)).toMatchObject({ scored: 2, correct: 2, distinctQuestions: 2, sessions: 1, pendingRubric: 0, assisted: 0, unknownIndependence: 1 });
});

it("counts checked partial practice retries once per attempt and never includes active-test answers", () => {
  let { w, c, q } = fixture();
  w = startRun(w, c, "practice", [q], 0, now - 100);
  const practice = w.assessmentRuns![0].id;
  w = checkPractice(answerRun(w, practice, q.id, ["b"], now - 90), practice, q.id, now - 80);
  w = checkPractice(answerRun(w, practice, q.id, ["a"], now - 70), practice, q.id, now - 60);
  const expected = questionActivity(w, 7, now);
  expect(expected).toMatchObject({ scored: 2, correct: 1, distinctQuestions: 1, sessions: 1, assisted: 1 });
  expect(expected.recentRuns[0]).toMatchObject({ id: practice, inProgress: true });
  w = { ...w, questionAttempts: [...w.questionAttempts!, w.questionAttempts![0], { ...w.questionAttempts![0], id: "orphan", runId: "missing" }] };
  w = startRun(w, c, "test", [q], 0, now - 50);
  const active = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, active, q.id, ["a"], now - 40);
  expect(questionActivity(w, 7, now)).toEqual(expected);
});

it("uses 7/30/all local calendar windows for checked attempts and retains retired snapshots for drill-down", () => {
  let { w, c, q } = fixture();
  for (const daysAgo of [31, 8, 0]) {
    const at = new Date(2026, 10, 25 - daysAgo, 10).getTime();
    w = startRun(w, c, "practice", [q], 0, at);
    const id = w.assessmentRuns!.at(-1)!.id;
    w = checkPractice(answerRun(w, id, q.id, ["a"], at + 1), id, q.id, at + 2);
    w = submitRun(w, id, at + 3);
  }
  expect(questionActivity(w, 7, now)).toMatchObject({ scored: 1, sessions: 1, distinctQuestions: 1 });
  expect(questionActivity(w, 30, now)).toMatchObject({ scored: 2, sessions: 2, distinctQuestions: 1 });
  const all = questionActivity(w, "all", now);
  expect(all).toMatchObject({ scored: 3, sessions: 3, distinctQuestions: 1 });
  const week = questionActivity(w, 7, now).intervals;
  const month = questionActivity(w, 30, now).intervals;
  expect(week.map(b => b.scored)).toEqual([0, 0, 0, 0, 0, 0, 1]);
  expect(month.map(b => b.correct)).toEqual([0, 0, 0, 0, 1, 1]);
  expect(month.at(-1)!.end).toBe(week.at(-1)!.end);
  expect(all.intervals).toEqual([]);
  expect(all.recentRuns.map((r) => r.id)).toEqual([...w.assessmentRuns!].reverse().map((r) => r.id));
  expect(questionActivity({ ...w, questionCollections: [] }, "all", now)).toEqual(all);
});

it("keeps local midnight bounds across daylight saving and returns an explicit empty result", () => {
  const previous = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    const at = new Date(2026, 2, 9, 12).getTime();
    const bounds = questionActivityBounds(7, at);
    expect(bounds.start).toBe(new Date(2026, 2, 3).getTime());
    expect(bounds.end).toBe(new Date(2026, 2, 10).getTime());
    expect(bounds.end - bounds.start!).toBe(7 * 86400000 - 3600000);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
  expect(questionActivity(blank(), "all", now)).toMatchObject({ start: null, scored: 0, correct: 0, sessions: 0, pendingRubric: 0, assisted: 0, recentRuns: [] });
});

it("counts all-written submissions as sessions pending marking and does not inspect a live test", () => {
  let { w, c, written } = fixture();
  w = startRun(w, c, "test", [written], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = submitRun(answerRun(w, id, written.id, ["My pending answer"], now - 90), id, now - 80);
  const expected = questionActivity(w, 7, now);
  expect(expected).toMatchObject({ scored: 0, correct: 0, sessions: 1, pendingRubric: 1 });
  const hidden = { ...w.assessmentRuns![0], id: "active", submitted: undefined,
    get items(): never { throw Error("Do not inspect active test items"); },
    get responses(): never { throw Error("Do not inspect active test answers"); } };
  expect(questionActivity({ ...w, assessmentRuns: [...w.assessmentRuns!, hidden] }, 7, now)).toEqual(expected);
});

it("bounds recent rows while keeping total session counts and ignores untracked/malformed grading records", () => {
  let { w, c, q } = fixture();
  w = startRun(w, c, "test", [q], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  w = submitRun(answerRun(w, id, q.id, ["a"], now - 90), id, now - 80);
  const template = w.assessmentRuns![0];
  w = { ...w, assessmentRuns: Array.from({ length: 100 }, (_, i) => ({ ...template, id: `run-${i}`, attemptIds: [], submitted: now - 1000 + i })),
    questionAttempts: [{ ...w.questionAttempts![0], id: "not-listed", runId: "run-0" }] };
  const result = questionActivity(w, 7, now);
  expect(result).toMatchObject({ scored: 0, sessions: 100 });
  expect(result.recentRuns).toHaveLength(RECENT_QUESTION_RUNS);
  expect(result.recentRuns[0].id).toBe("run-99");
});

it("separates unknown independence from recorded help for retries and window-scoped rows without changing grades", () => {
  let { w, c, q } = fixture();
  w = startRun(w, c, "practice", [q], 0, now - 100);
  const id = w.assessmentRuns![0].id;
  for (let i = 0; i < 4; i++) w = checkPractice(answerRun(w, id, q.id, [i ? "a" : "b"], now - 90 + i * 2), id, q.id, now - 89 + i * 2);
  const assistance = ["unknown", "assisted", "revealed", "none"] as const;
  w = { ...w, questionAttempts: w.questionAttempts!.map((a, i) => ({ ...a, assistance: assistance[i] })) };
  const saved = JSON.stringify(w);
  const result = questionActivity(w, 7, now);
  expect(result).toMatchObject({ scored: 4, correct: 3, distinctQuestions: 1, assisted: 2, unknownIndependence: 1 });
  expect(result.recentRuns[0]).toMatchObject({ scored: 4, correct: 3, assisted: 2, unknownIndependence: 1 });
  expect(JSON.stringify(w)).toBe(saved);
  const future = now + 40 * 86400000;
  expect(questionActivity(w, 7, future)).toMatchObject({ scored: 0, assisted: 0, unknownIndependence: 0, recentRuns: [] });
  expect(questionActivity(w, "all", future)).toMatchObject({ scored: 4, assisted: 2, unknownIndependence: 1 });
});
