import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { answerRun, blankFor, markTestRubric, newItem, saveCollection, startRun, submitRun, type AssessmentRun, type ChoiceAttempt, type ChoiceItem } from "./assessment";
import { importGuide } from "./guide";
import { blank, type Workspace } from "./model";
import QuizRunner, { MissesByGuide, ResultsByPart } from "./QuizRunner";
import type { StudySheet } from "./study-sheet";

const noop = () => {};
const sheet = (): StudySheet => JSON.parse(readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"));
const src = { id: "s", revision: "r", title: "Synthetic s", excerpt: "SYNTHETIC body" };

type Lines = Parameters<typeof ResultsByPart>[0]["lines"];
const line = (id: string, o: { pending?: boolean; correct?: boolean } = {}) =>
  ({ q: { id }, domain: undefined, answered: true, correct: !!o.correct, ...(o.pending ? { pending: true } : {}) }) as unknown as Lines[number];
const withParts = (parts: { id: string; label: string; items: string[] }[] | undefined) =>
  ({ id: "r", items: [], responses: {}, profile: parts ? { kind: "custom", scored: false, reviewedFallbacks: 0, parts } : undefined }) as unknown as AssessmentRun;
const countMatches = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("ResultsByPart", () => {
  it("renders nothing without parts", () => {
    expect(renderToStaticMarkup(<ResultsByPart run={withParts(undefined)} lines={[]} />)).toBe("");
    expect(renderToStaticMarkup(<ResultsByPart run={withParts([])} lines={[]} />)).toBe("");
  });

  it("counts correct over marked answers only and names missed ones", () => {
    const run = withParts([{ id: "a", label: "Part A", items: ["q1", "q2", "q3", "q4"] }]);
    const lines = [line("q1", { correct: true }), line("q2", { correct: true }), line("q3"), line("q4", { pending: true })];
    const html = renderToStaticMarkup(<ResultsByPart run={run} lines={lines} />);
    expect(html).toContain('data-label="Correct">2 of 3<');
    expect(html).toContain('data-label="Missed or unchecked">1<');
    expect(html).toContain('data-label="Awaiting mark">1<');
  });

  it("shows Not marked yet when every answer in a part is pending", () => {
    const run = withParts([{ id: "w", label: "Written", items: ["w1", "w2"] }]);
    const html = renderToStaticMarkup(<ResultsByPart run={run} lines={[line("w1", { pending: true }), line("w2", { pending: true })]} />);
    expect(html).toContain('data-label="Correct">Not marked yet<');
    expect(html).toContain('data-label="Missed or unchecked">Not marked yet<');
    expect(html).toContain('data-label="Awaiting mark">2<');
  });

  it("shows No questions for an empty part", () => {
    const html = renderToStaticMarkup(<ResultsByPart run={withParts([{ id: "e", label: "Empty", items: ["x"] }])} lines={[]} />);
    expect(countMatches(html, /No questions/g)).toBe(2);
    expect(html).toContain('data-label="Awaiting mark">0<');
  });

  it("names the region and the table with one label", () => {
    const html = renderToStaticMarkup(<ResultsByPart run={withParts([{ id: "a", label: "A", items: [] }])} lines={[]} />);
    expect(countMatches(html, /id="results-by-part-title"/g)).toBe(1);
    expect(countMatches(html, /aria-labelledby="results-by-part-title"/g)).toBe(2);
    expect(html).toMatch(/<h3 id="results-by-part-title">Results by part<\/h3>/);
    expect(html).toContain('role="region"');
  });
});

function setup() {
  const r = importGuide(blank(), sheet(), { now: 1 });
  const guide = { ...r.workspace.guides![0], courseId: "course-1" };
  return { w: { ...r.workspace, guides: [guide] } as Workspace, guide };
}
const item = (id: string, guideRef?: { guideId: string; revisionId: string; itemId: string }): ChoiceItem =>
  ({ ...newItem(src), id, prompt: `Prompt ${id}`, key: ["a"], ...(guideRef ? { meta: { guideRef } } : {}) });
function withRun(w: Workspace, items: ChoiceItem[], correct: string[], extra: Partial<AssessmentRun> = {}): { w: Workspace; run: AssessmentRun } {
  const attempts: ChoiceAttempt[] = items.map((q) => ({
    id: "a-" + q.id, runId: "run", collectionId: "c", snapshot: q, response: ["a"],
    correct: correct.includes(q.id), time: 2, assistance: "none", eventIds: [],
  }));
  const run = { id: "run", collectionId: "c", title: "T", mode: "test", items, responses: {}, events: [], started: 1, submitted: 5,
    attemptIds: attempts.map((a) => a.id), ...extra } as AssessmentRun;
  return { w: { ...w, assessmentRuns: [run], questionAttempts: attempts }, run };
}
const miss = (w: Workspace, run: AssessmentRun) => renderToStaticMarkup(<MissesByGuide w={w} run={run} />);

describe("MissesByGuide", () => {
  it("renders nothing when nothing was missed", () => {
    const { w, guide } = setup();
    const x = withRun(w, [item("ok", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" })], ["ok"]);
    expect(miss(x.w, x.run)).toBe("");
  });

  it("groups guide-linked misses by guide and section with links, unlinked last", () => {
    const { w, guide } = setup();
    const ref = (itemId: string) => ({ guideId: guide.id, revisionId: guide.current, itemId });
    const x = withRun(w, [item("m1", ref("Q1")), item("m2", ref("Q2")), item("m3", ref("Q3")), item("loose")], []);
    const html = miss(x.w, x.run);
    expect(html).toContain("Misses by guide section");
    expect(html).toContain(`<h4>${guide.title}</h4>`);
    expect(html).toContain("Remainders without the big number");
    expect(html).toContain("The Euclidean algorithm");
    expect(html).toContain("2 missed");
    expect(html).toContain(`href="#page=courses&amp;course=course-1&amp;guide=${guide.id}&amp;block=Q1"`);
    expect(html).toContain("Each link opens the guide item the question was made from.");
    expect(html.indexOf("Not linked to a guide")).toBeGreaterThan(html.indexOf("The Euclidean algorithm"));
    expect(html).toContain("Prompt loose");
  });

  it("lists everything under Not linked to a guide, without the link sentence, when no miss is linked", () => {
    const { w } = setup();
    const x = withRun(w, [item("u1"), item("u2")], []);
    const html = miss(x.w, x.run);
    expect(html).toContain("Not linked to a guide");
    expect(html).toContain("Prompt u1");
    expect(html).toContain("Prompt u2");
    expect(html).not.toContain("Each link opens");
  });

  it("adds a revision note only for a newer revision or a missing item, never for a current one", () => {
    const { w, guide } = setup();
    const current = withRun(w, [item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" })], []);
    const html = miss(current.w, current.run);
    expect(html).toContain("Prompt m1");
    expect(html).not.toContain("the guide has changed since");
    expect(html).not.toContain("item not found");

    const newer = importGuide(w, { ...sheet(), questions: sheet().questions.filter((q) => q.id !== "Q2") }, { now: 2 }).workspace;
    const g2 = { ...newer.guides![0], courseId: "course-1" };
    const old = { guideId: guide.id, revisionId: guide.current, itemId: "Q1" };
    const x = withRun({ ...newer, guides: [g2] }, [item("m1", old)], []);
    expect(miss(x.w, x.run)).toContain("written from revision 1; the guide has changed since");

    const gone = withRun(w, [item("m2", { guideId: guide.id, revisionId: guide.current, itemId: "NOPE" })], []);
    const goneHtml = miss(gone.w, gone.run);
    expect(goneHtml).toContain("item not found in that revision");
    expect(goneHtml).not.toContain("the guide has changed since");
  });

  it("names the part of each miss only when the run has parts", () => {
    const { w, guide } = setup();
    const items = [item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" }), item("loose")];
    const plain = withRun(w, items, []);
    expect(miss(plain.w, plain.run)).not.toContain("missed in");
    const profile = { kind: "custom", scored: false, reviewedFallbacks: 0,
      parts: [{ id: "a", label: "Part A", items: ["m1"] }, { id: "b", label: "Part B", items: ["loose"] }] } as unknown as AssessmentRun["profile"];
    const x = withRun(w, items, [], { profile });
    const html = miss(x.w, x.run);
    expect(html).toContain("missed in Part A");
    expect(html).toContain("missed in Part B");
  });
});

describe("QuizRunner exam summary headline", () => {
  it("shows N of M correct so far with a primary Mark written answers button", () => {
    const base = blank();
    base.sources = [{ id: "s", title: "Synthetic s", location: "synthetic", author: "fixture", kind: "text", current: "r", missing: false,
      revisions: [{ id: "r", text: "SYNTHETIC body", original: "x", name: "s.txt", modified: 1, created: 1 }] }];
    const mc: ChoiceItem = { ...newItem(src), id: "mc", prompt: "Pick red", key: ["red"],
      options: [{ id: "red", text: "Red", rationale: "r" }, { id: "blue", text: "Blue", rationale: "r" }] };
    const written = (id: string): ChoiceItem => ({ ...blankFor("short-answer", src), id, prompt: `Explain ${id}`,
      options: [{ id: "k", text: "Key point", rationale: "" }], key: ["k"], explanation: "synthetic" });
    const items = [mc, written("w1"), written("w2")];
    const c = { id: "c", title: "Synthetic bank", items, updated: 1 };
    let w = startRun(saveCollection(base, c), c, "test", items, 0, 100);
    const runId = w.assessmentRuns!.at(-1)!.id;
    w = answerRun(w, runId, "mc", ["red"], 101);
    w = answerRun(w, runId, "w1", ["First answer"], 102);
    w = answerRun(w, runId, "w2", ["Second answer"], 103);
    w = submitRun(w, runId, 104);
    w = markTestRubric(w, runId, "w1", ["k"], 105);
    const html = renderToStaticMarkup(<QuizRunner w={w} runId={runId} change={noop} openSource={noop} openRun={noop} exit={noop} />);
    expect(html).toContain("2 of 2 correct so far");
    expect(html).toContain("1 awaiting rubric marks");
    expect(html).toMatch(/<button class="primary"[^>]*>Mark written answers \(1\)/);
  });
});
