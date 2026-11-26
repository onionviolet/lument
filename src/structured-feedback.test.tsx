import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import StructuredFeedback, { structuredFeedbackParts } from "./StructuredFeedback";
import QuizRunner from "./QuizRunner";
import { blank } from "./model";
import { MARKED } from "./formats";
import { answerRun, blankFor, newItem, saveCollection, startRun, submitRun, type ChoiceItem } from "./assessment";

const source = { id: "source", revision: "r1", title: "Synthetic source", excerpt: "Synthetic identity matrix." };
const noop = () => {};
const matrix = (): ChoiceItem => ({ ...blankFor("matrix", source), id: "matrix", prompt: "Synthetic: enter the identity matrix.",
  key: ["2", "2", "1", "0", "0", "1"], options: [{ id: "matrix-label", text: "Identity matrix", rationale: "Synthetic authored rationale." }], explanation: "Synthetic explanation: use the authored entries." });

it("reuses matrix numeric review decisions and distinguishes blank cells from incorrect cells", () => {
  const item = matrix();
  const response = ["+1.0", "9", "", "1"];
  const before = structuredClone({ item, response });
  const parts = structuredFeedbackParts(item, response);
  expect(parts.map((part) => part.status)).toEqual(["correct", "incorrect", "unanswered", "correct"]);
  expect(parts[1].text).toContain("Row 1, column 2: 9 (correct: 0)");
  const html = renderToStaticMarkup(<StructuredFeedback item={item} response={response} />);
  expect(html).toContain("2/4 parts correct · 1 incorrect · 1 unanswered");
  expect(html).toContain("Review missed parts (2)");
  expect(html).toContain('aria-label="Response parts"');
  expect(html).toContain("The question is still scored all or nothing");
  expect({ item, response }).toEqual(before);
});

it("keeps classification snapshot row order and authored rationales", () => {
  const item: ChoiceItem = { ...newItem(source), format: "options-table", rule: "exact-table-v1",
    options: [{ id: "a", text: "Alpha", rationale: "Authored Alpha." }, { id: "b", text: "Beta", rationale: "Authored Beta." }],
    rows: [{ id: "r2", text: "Second row", rationale: "Authored second-row explanation." }, { id: "r1", text: "First row", rationale: "Authored first-row explanation." }, { id: "r3", text: "Third row", rationale: "Authored third-row explanation." }],
    key: ["r1=a", "r2=b", "r3=b"] };
  const parts = structuredFeedbackParts(item, ["r1=a", "r2=a"]);
  expect(parts.map((part) => part.id)).toEqual(["r2", "r1", "r3"]);
  expect(parts.map((part) => part.status)).toEqual(["incorrect", "correct", "unanswered"]);
  expect(parts[0].rationale).toBe("Authored second-row explanation.");
  expect(renderToStaticMarkup(<StructuredFeedback item={item} response={["r1=a", "r2=a"]} />)).toContain("Authored second-row explanation.");
});

it("includes omitted sequence positions and preserves authored expected order", () => {
  const item: ChoiceItem = { ...newItem(source), format: "ordering", rule: "exact-sequence-v1",
    options: [{ id: "a", text: "First", rationale: "Authored first." }, { id: "b", text: "Second", rationale: "Authored second." }, { id: "c", text: "Third", rationale: "Authored third." }], key: ["b", "a", "c"] };
  const parts = structuredFeedbackParts(item, ["b", "c"]);
  expect(parts.map((part) => part.status)).toEqual(["correct", "incorrect", "unanswered"]);
  expect(parts[1].text).toContain("correct: First");
  expect(parts[2].text).toContain("correct: Third");
});

it("keeps self-marked rubric status as met/not met rather than treating a missing tick as an unanswered cell", () => {
  const item: ChoiceItem = { ...blankFor("short-answer", source), explanation: "Synthetic model answer.",
    options: [{ id: "p1", text: "First authored point", rationale: "" }, { id: "p2", text: "Second authored point", rationale: "" }], key: ["p1", "p2"] };
  const parts = structuredFeedbackParts(item, ["Synthetic response", MARKED, "p1"]);
  expect(parts.map((part) => part.status)).toEqual(["met", "not-met"]);
  const html = renderToStaticMarkup(<StructuredFeedback item={item} response={["Synthetic response", MARKED, "p1"]} />);
  expect(html).toContain("1/2 rubric points met · 1 not met");
  expect(html).toContain("Second authored point");
});

it("does not expose structured feedback in an active test and keeps the submitted all-or-nothing score", () => {
  let w = blank();
  w.sources = [{ id: source.id, title: source.title, location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const item = matrix();
  const collection = { id: "matrix-collection", title: "Synthetic matrix", items: [item], updated: 1 };
  w = saveCollection(w, collection);
  w = startRun(w, collection, "test", [item], 0, 1000);
  const id = w.assessmentRuns![0].id;
  w = answerRun(w, id, item.id, ["1", "9", "", "1"], 1100);
  const render = (reviewItemId?: string) => renderToStaticMarkup(<QuizRunner w={w} runId={id} reviewItemId={reviewItemId} change={noop} openSource={noop} openRun={noop} exit={noop} />);
  expect(render()).not.toContain('aria-label="Part-by-part feedback"');
  w = submitRun(w, id, 1200);
  const frozen = structuredClone(w);
  const html = render(item.id);
  expect(html).toContain("0 of 1 correct");
  expect(html).toContain("2/4 parts correct · 1 incorrect · 1 unanswered");
  expect(w.assessmentRuns![0]).toMatchObject({ score: 0, denominator: 1 });
  expect(w).toEqual(frozen);
  const frozenRun = structuredClone(w.assessmentRuns);
  w.questionCollections![0].items[0].key = ["2", "2", "1", "9", "0", "1"];
  const afterLiveEdit = render(item.id);
  expect(afterLiveEdit).toContain("Row 1, column 2: 9 (correct: 0)");
  expect(afterLiveEdit).toContain("2/4 parts correct · 1 incorrect · 1 unanswered");
  expect(w.assessmentRuns).toEqual(frozenRun);
});
