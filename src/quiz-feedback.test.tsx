import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, checkPractice, newItem, setRunNote, startRun, submitRun, type AssessmentRun, type ChoiceItem } from "./assessment";
import QuizRunner, { unfinishedResponse } from "./QuizRunner";
import SubmittedAnswer from "./SubmittedAnswer";
import { quizDiagnostics } from "./QuizDiagnostics";
import { runLines } from "./emt";

const source = { id: "s", revision: "r", title: "Synthetic colors", excerpt: "Red is warm; blue is cool." };
const item = {
  ...newItem(source), id: "q", prompt: "Which color is warm?",
  options: [
    { id: "red", text: "Red", rationale: "Red is warm." },
    { id: "blue", text: "Blue", rationale: "Blue is cool." },
  ], key: ["red"], explanation: "Use the passage's warm and cool groups.",
};
const noop = () => {};
function fixture(mode: AssessmentRun["mode"]) {
  const w = startRun(blank(), { id: "c", title: "Synthetic", items: [item], updated: 1 }, mode, [item]);
  const id = w.assessmentRuns![0].id;
  return { w: answerRun(w, id, item.id, ["blue"]), id };
}
function render(w: ReturnType<typeof blank>, id: string, review = false) {
  return renderToStaticMarkup(<QuizRunner w={w} runId={id} change={noop} openSource={noop}
    openRun={noop} exit={noop} reviewItemId={review ? item.id : undefined} />);
}

describe("submitted quiz feedback", () => {
  it("uses the scored response for instant feedback and names incorrect and missing selections", () => {
    let { w, id } = fixture("practice");
    w = checkPractice(w, id, item.id);
    // A portable history can contain a different current response. Feedback must
    // explain the first scored attempt, which supplies the summary's result.
    w.assessmentRuns![0].responses[item.id] = ["red"];
    const html = render(w, id);
    expect(html).toContain('aria-label="Your submitted answer"');
    expect(html).toContain("<li>Blue</li>");
    expect(html).toContain("(incorrect, you selected this)");
    expect(html).toContain("(correct, you did not select this)");
  });

  it("reviews the scored response after a test is submitted", () => {
    let { w, id } = fixture("test");
    w = submitRun(w, id);
    w.assessmentRuns![0].responses[item.id] = ["red"];
    const html = render(w, id, true);
    expect(html).toContain("Question 1 · Missed");
    expect(html).toContain("<li>Blue</li>");
    expect(html).toContain("Blue is cool.");
  });

  it("does not disclose feedback during an open test", () => {
    const { w, id } = fixture("test");
    const html = render(w, id);
    expect(html).not.toContain("Your submitted answer:");
    expect(html).not.toContain("Blue is cool.");
    expect(html).not.toContain(item.explanation);
  });

  it("preserves literal typed punctuation, newlines and spaces without rendering Markdown", () => {
    const html = renderToStaticMarkup(<SubmittedAnswer item={{ ...item, format: "exact-text" }} response={["  **literal**\n<x>  "]} />);
    expect(html).toContain("white-space:pre-wrap");
    expect(html).toContain("  **literal**\n&lt;x&gt;  ");
    expect(html).not.toContain("<strong>literal</strong>");
  });

  it("distinguishes unanswered from written text awaiting a rubric mark", () => {
    expect(renderToStaticMarkup(<SubmittedAnswer item={item} response={[]} />)).toContain("Unanswered");
    const html = renderToStaticMarkup(<SubmittedAnswer item={{ ...item, format: "short-answer" }} response={["My answer", "#marked", "red"]} />);
    expect(html).toContain("<li>My answer</li>");
    expect(html).toContain("Rubric points met: 1 of 1");
    expect(html).not.toContain("#marked");
  });
});

describe("unfinished response review", () => {
  it("distinguishes missing, partial, complete wrong and pending written submissions", () => {
    const table: ChoiceItem = { ...item, format: "options-table", rule: "exact-table-v1",
      rows: [{ id: "r1", text: "First row", rationale: "" }, { id: "r2", text: "Second row", rationale: "" }], key: ["r1=red", "r2=blue"] };
    const matrix: ChoiceItem = { ...item, format: "matrix", rule: "matrix-number-v1", key: ["2", "2", "1", "2", "3", "4"] };
    const order: ChoiceItem = { ...item, format: "ordering", rule: "exact-sequence-v1", key: ["red", "blue"] };
    const multiple: ChoiceItem = { ...item, format: "multiple-response", key: ["red", "blue"] };
    const written: ChoiceItem = { ...item, format: "short-answer", rule: "self-marked-rubric-v1" };
    expect(unfinishedResponse(item, [], "test", true)).toBe("unanswered");
    expect(unfinishedResponse(table, ["r1=red"], "test", true)).toBe("incomplete");
    expect(unfinishedResponse(table, ["r1=blue", "r2=red"], "test", true)).toBeUndefined();
    expect(unfinishedResponse(matrix, ["1", "", "", ""], "test", true)).toBe("incomplete");
    expect(unfinishedResponse(matrix, ["", "", "", ""], "test", true)).toBe("unanswered");
    expect(unfinishedResponse(order, ["blue"], "test", true)).toBe("incomplete");
    expect(unfinishedResponse(order, ["blue", "red"], "test", true)).toBeUndefined();
    expect(unfinishedResponse(multiple, ["red"], "test", true)).toBe("incomplete");
    expect(unfinishedResponse(item, ["blue"], "test", true)).toBeUndefined();
    expect(unfinishedResponse(written, ["Learner text"], "test", false)).toBeUndefined();
    expect(unfinishedResponse(written, ["   ", "#marked"], "practice", true)).toBe("unanswered");
    expect(unfinishedResponse(written, ["Learner text"], "practice", false)).toBe("incomplete");
    expect(unfinishedResponse(item, ["red"], "practice", false)).toBe("unchecked");
    // Build-list completion intentionally does not infer the answer key length.
    expect(unfinishedResponse({ ...order, format: "build-list" }, ["red"], "test", true)).toBeUndefined();
  });

  it("offers an accurate unfinished count without changing scores, snapshots or pending marks", () => {
    const partial: ChoiceItem = { ...item, id: "partial", format: "options-table", rule: "exact-table-v1",
      rows: [{ id: "r1", text: "First row", rationale: "" }, { id: "r2", text: "Second row", rationale: "" }], key: ["r1=red", "r2=blue"] };
    const wrong = { ...item, id: "wrong" };
    const written: ChoiceItem = { ...item, id: "written", format: "short-answer", rule: "self-marked-rubric-v1", key: ["red", "blue"] };
    const items = [item, partial, wrong, written];
    let w = startRun(blank(), { id: "c", title: "Synthetic unfinished", items, updated: 1 }, "test", items);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, partial.id, ["r1=red"]);
    w = answerRun(w, id, wrong.id, ["blue"]);
    w = answerRun(w, id, written.id, ["Learner text"]);
    w = submitRun(w, id);
    const saved = structuredClone(w);
    const html = render(w, id, true);
    expect(html).toContain("Review unfinished responses (2)");
    expect(html).toContain('value="unfinished">Unanswered or unfinished');
    expect(html).toContain("1 unanswered · 1 incomplete · 0 not checked.");
    expect(html).toContain("Question 1 · Missed · Unanswered");
    expect(html).toContain("Question 2 · Missed · Incomplete response");
    expect(html).toContain("Question 3 · Missed");
    expect(html).toContain("Question 4 · Awaiting mark");
    expect(html).toContain("0 of 3 correct");
    expect(w).toEqual(saved);
  });

  it("uses the recorded scored response when the current response differs", () => {
    let { w, id } = fixture("practice");
    w = checkPractice(w, id, item.id);
    w = submitRun(w, id);
    w.assessmentRuns![0].responses[item.id] = [];
    expect(render(w, id, true)).not.toContain("Review unfinished responses (");
  });

  it("uses the caller's exit label for missing runs and completed results", () => {
    let { w, id } = fixture("test");
    w = submitRun(w, id);
    for (const runId of [id, "missing"]) {
      const html = renderToStaticMarkup(<QuizRunner w={w} runId={runId} change={noop} openSource={noop}
        openRun={noop} exit={noop} exitLabel="Back to course" />);
      expect(html).toContain("Back to course");
      expect(html).not.toContain("Back to quizzes");
    }
  });
});

describe("quiz diagnostic review", () => {
  it("keeps saved highlights and underlines distinct in answer review and offers the marked filter", () => {
    let { w, id } = fixture("test");
    w = submitRun(w, id);
    w = setRunNote(w, id, item.id, { highlights: ["color"], underlines: ["color"] });
    const before = structuredClone(w);
    const html = render(w, id, true);
    expect(html).toContain('value="marked">With marked passages');
    expect(html).toContain('value="notes">With my notes');
    expect(html).toContain('aria-label="Highlighted passages"');
    expect(html).toContain('aria-label="Underlined passages"');
    expect(html).toContain('aria-label="Remove highlight: color"');
    expect(html).toContain('aria-label="Remove underline: color"');
    expect(w).toEqual(before);
  });
  it("keeps pending written marks separate from misses and preserves saved topic labels", () => {
    const written: ChoiceItem = { ...item, id: "written", format: "short-answer", rule: "self-marked-rubric-v1",
      prompt: "Explain the color groups.", key: ["red", "blue"] };
    let w = startRun(blank(), { id: "c", title: "Original colors", items: [item, written], updated: 1 }, "test", [item, written]);
    const run = w.assessmentRuns![0];
    w = answerRun(w, run.id, written.id, ["Red is warm and blue is cool."]);
    w = submitRun(w, run.id);
    // Live collection labels must not turn a historical source into a new topic.
    w.questionCollections = [{ id: "c", title: "Renamed primary assessment collection", items: [item, written], updated: 2 }];
    const groups = quizDiagnostics(runLines(w, w.assessmentRuns![0]));
    expect(groups).toEqual([{ id: "source:s:r", label: source.title, correct: 0, missed: 1, unanswered: 1, pending: 1, total: 2 }]);
    const html = render(w, run.id, true);
    expect(html).toContain("Awaiting mark");
    expect(html).toContain("1 unanswered");
    expect(html).toContain(`aria-label="Review missed answers for ${source.title}"`);
    expect(html).toContain('aria-label="Result review topic"');
    expect(html).toContain('aria-label="Result review filter"');
    expect(html).toContain("Question 1 · Missed");
    expect(html).toContain("Question 2 · Awaiting mark");
  });

  it("uses explicit saved domains and chapters, keeping untagged sources visible in mixed tests", () => {
    const q = (id: string, meta?: ChoiceItem["meta"]) => ({ ...item, id, meta });
    const lines = [
      { q: q("correct", { nremtDomain: "operations" }), correct: true, answered: true },
      { q: q("missed", { nremtDomain: "operations" }), correct: false, answered: true },
      { q: q("chapter", { aaosChapter: 8 }), correct: false, answered: false },
      { q: q("source"), domain: "primary-assessment" as const, correct: true, answered: true },
    ];
    expect(quizDiagnostics(lines)).toEqual([
      { id: "domain:operations", label: "Operations", correct: 1, missed: 1, unanswered: 0, pending: 0, total: 2 },
      { id: "chapter:8", label: "AAOS chapter 8", correct: 0, missed: 1, unanswered: 1, pending: 0, total: 1 },
      { id: "source:s:r", label: source.title, correct: 1, missed: 0, unanswered: 0, pending: 0, total: 1 },
    ]);
  });
});
