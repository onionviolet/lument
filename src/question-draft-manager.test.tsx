import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionDraftManager } from "./QuestionDraftManager";
import Assessments from "./Assessments";
import { blank } from "./model";
import { newItem, type QuestionDraft } from "./assessment";
import { prepareQuestionDraftImport } from "./agent-question-drafts";
import { importDraftBody, pool } from "./emt";
import { indexQuestionDrafts, findQuestionDrafts, questionDraftTarget } from "./question-draft-lookup";

const noop = () => undefined;
function markup(drafts: QuestionDraft[]) {
  return renderToStaticMarkup(<QuestionDraftManager drafts={drafts} openDraft={noop} />);
}
function draft(id: string, title: string, count: number, updated: number): QuestionDraft {
  return { id: "manual:" + id, collectionId: id, updated,
    body: JSON.stringify({ id, title, items: Array.from({ length: count }, () => ({ meta: { keyOrigin: "agent" } })) }) };
}

it("opens the existing manager with newest updates first and question counts without mutating stored order", () => {
  const drafts = [draft("older", "Older draft", 2, 10), draft("newest", "Newest draft", 1, 30), draft("middle", "Middle draft", 0, 20)];
  const html = markup(drafts);
  expect(html).toContain('<details class="panel" open="">');
  expect(html.indexOf("Review Newest draft")).toBeLessThan(html.indexOf("Review Middle draft"));
  expect(html.indexOf("Review Middle draft")).toBeLessThan(html.indexOf("Review Older draft"));
  expect(html).toContain("1 question");
  expect(html).toContain("2 questions");
  expect(html).toContain("0 questions");
  expect(html).toContain("not available for practice");
  expect(drafts.map((d) => d.collectionId)).toEqual(["older", "newest", "middle"]);
  expect(html).not.toContain("Imported in background");
});

it("identifies actual background-created records, while file imports with agent keys remain unlabeled", () => {
  const w = blank();
  const source = { id: "synthetic", revision: "r1", title: "Synthetic source", excerpt: "SYNTHETIC passage." };
  w.sources = [{ id: source.id, title: source.title, author: "fixture", kind: "text", location: "", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "synthetic.txt", created: 1, modified: 1 }] }];
  const collection = { id: "synthetic:import", title: "Incoming synthetic questions", updated: 1, items: [{ ...newItem(source),
    prompt: "SYNTHETIC choose A", options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }],
    key: ["a"], explanation: "Synthetic explanation." }] };
  const background = prepareQuestionDraftImport(w, collection, 100).workspace;
  expect(markup(background.questionDrafts!)).toContain("Imported in background");
  expect(pool(background)).toEqual([]);
  const file = importDraftBody(w, JSON.stringify(collection), 100).workspace;
  expect(markup(file.questionDrafts!)).not.toContain("Imported in background");
  const appended = prepareQuestionDraftImport(file, { ...collection, items: [{ ...collection.items[0], id: "synthetic-second-question" }] }, 200).workspace;
  // Background appends to a pre-existing manual/file draft do not prove that
  // the entire draft originated in the background.
  expect(markup(appended.questionDrafts!)).toContain("2 questions");
  expect(markup(appended.questionDrafts!)).not.toContain("Imported in background");
  const mismatched = { ...background.questionDrafts![0], collectionId: "other" };
  expect(markup([mismatched])).not.toContain("Imported in background");
});

it("retains readable unavailable states for empty and malformed historical drafts", () => {
  expect(markup([])).toContain("No unfinished drafts are available.");
  const html = markup([{ id: "old", collectionId: "Historical collection", body: "not JSON", updated: 1 }]);
  expect(html).toContain("Review Historical collection");
  expect(html).toContain("Question count unavailable");
  expect(html).not.toContain("Imported in background");
});

it("resolves exact receipt identifiers ahead of matching titles and targets the actual editor page", () => {
  const a = draft("batch:a", "Duplicate title", 17, 10);
  const body = JSON.parse(a.body);
  body.items.forEach((item: { id: string }, index: number) => { item.id = `receipt-question:${index}`; });
  a.body = JSON.stringify(body);
  const b = draft("batch:b", "receipt-question:12", 1, 20);
  const entries = indexQuestionDrafts([a, b]);
  expect(findQuestionDrafts(entries, "Duplicate").map((entry) => entry.draft.id)).toEqual([a.id]);
  for (const query of [a.id, a.collectionId]) expect(findQuestionDrafts(entries, query).map((entry) => entry.draft.id)).toEqual([a.id]);
  const matches = findQuestionDrafts(entries, " receipt-question:12 ");
  expect(matches.map((entry) => entry.draft.id)).toEqual([a.id]);
  expect(matches[0].itemIndex).toBe(12);
  expect(questionDraftTarget([a, b], a.id, "receipt-question:12")).toMatchObject({ draft: a, page: 1, itemId: "receipt-question:12" });
  expect(findQuestionDrafts(entries, "unavailable-id")).toEqual([]);
  expect(() => questionDraftTarget([], a.id)).toThrow(/saved or removed/);
  expect(() => questionDraftTarget([a], a.id, "removed-item")).toThrow(/no longer/);
});

it("places one draft manager ahead of author/import controls in the existing question hub", () => {
  const w = blank();
  w.questionDrafts = [draft("one", "Synthetic incoming draft", 3, 10)];
  const html = renderToStaticMarkup(<Assessments w={w} change={noop} act={noop} organizeLatest={noop} openSource={noop} assist={noop} />);
  expect(html.match(/Manage unfinished drafts/g)).toHaveLength(1);
  expect(html.indexOf("Review Synthetic incoming draft")).toBeLessThan(html.indexOf("Create from a source passage"));
  expect(html).toContain("3 questions");
});
