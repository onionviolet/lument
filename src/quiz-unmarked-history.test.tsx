import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, blankFor, markTestRubric, saveCollection, startRun, submitRun } from "./assessment";
import { completedQuizHistory, unmarkedQuizAnswers } from "./quiz-unmarked-history";
import QuizHub from "./QuizHub";
import { clearUnmarkedQuizReview, prepareUnmarkedQuizReview, quizReviewSelection } from "./QuizRunner";
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  let w = blank();
  const source = { id: "s", revision: "r1", title: "Synthetic", excerpt: "Synthetic passage" };
  w.sources = [{ id: "s", title: "Synthetic", location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const q = { ...blankFor("short-answer", source), id: "written", prompt: "Synthetic written response", explanation: "Synthetic model answer", options: [{ id: "point", text: "Synthetic rubric point", rationale: "" }], key: ["point"] };
  const c = { id: "c", title: "Differently named quiz", items: [q], updated: 1 };w = saveCollection(w, c);
  w = startRun(w, c, "test", [q], 0, 100);const run = w.assessmentRuns![0];
  w = submitRun(answerRun(w, run.id, q.id, ["Learner response"], 101), run.id, 102);
  return { w, runId: run.id, q };
}
it("finds submitted unmarked responses across titles and removes settled rubrics without changing original records", () => {
  const { w, runId, q } = fixture();const before = JSON.stringify(w);
  expect(completedQuizHistory(w, "", true).map(run => run.id)).toEqual([runId]);
  expect(unmarkedQuizAnswers(w, w.assessmentRuns![0])).toEqual({ count: 1, itemId: q.id });
  expect(completedQuizHistory(w, "DIFFERENTLY", true)).toHaveLength(1);
  expect(completedQuizHistory(w, "unmatched", true)).toEqual([]);
  expect(JSON.stringify(w)).toBe(before);
  const marked = markTestRubric(w, runId, q.id, ["point"], 103);
  expect(completedQuizHistory(marked, "", true)).toEqual([]);
  expect(completedQuizHistory(marked, "")).toHaveLength(1);
});
it("leaves active tests uninspected and ordinary title search free of rubric scanning", () => {
  const { w } = fixture();const run = w.assessmentRuns![0];
  const closed = { ...run, id: "active", submitted: undefined };
  Object.defineProperty(closed, "items", { get() { throw Error("Do not inspect active test answers"); } });
  expect(completedQuizHistory({ ...w, assessmentRuns: [closed] }, "", true)).toEqual([]);
  const unread = { ...run };Object.defineProperty(unread, "items", { get() { throw Error("Title search needs no rubric scan"); } });
  expect(completedQuizHistory({ ...w, assessmentRuns: [unread] }, "Differently")).toEqual([unread]);
  const noop = () => {};
  const html = renderToStaticMarkup(<QuizHub w={{ ...blank(), assessmentRuns: [unread] }} change={noop} openSource={noop} openQuestions={noop} openCourse={noop} browseSets={noop} notify={noop} generateChapter={noop} />);
  expect(html).toContain("Past quizzes and results");expect(html).not.toContain("Awaiting my mark");
});
it("prepares a bounded exact-target pending handoff and clears only its own launch state", () => {
  const data = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  const { w } = fixture(), run = w.assessmentRuns![0];prepareUnmarkedQuizReview(run.id, "written");
  const saved = JSON.parse(data.get("lumen.quiz-citation-view.v1")!);
  expect(saved).toMatchObject({ runId: run.id, itemId: "written", filter: "pending", pendingLaunch: true });
  expect(quizReviewSelection(w, run, "written", { topic: "all", filter: "pending", grouping: "topic", page: 0 })).toMatchObject({ filter: "pending", page: 0 });
  clearUnmarkedQuizReview();expect(data.size).toBe(0);
  data.set("lumen.quiz-citation-view.v1", JSON.stringify({ runId: run.id, filter: "all" }));
  clearUnmarkedQuizReview();expect(data.size).toBe(1);
});
