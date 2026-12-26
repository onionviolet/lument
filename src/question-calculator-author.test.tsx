import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import QuestionFields, { type EditableQuestion } from "./QuestionFields";
import StructuredDraftEditor from "./StructuredDraftEditor";
import { blank, type AIArtifact } from "./model";
import { newItem, saveCollection, validateAssessmentWorkspace, type ChoiceItem } from "./assessment";

function fixture() {
  const w = blank();
  const source = { id: "synthetic", revision: "r1", title: "Synthetic", excerpt: "Synthetic arithmetic passage." };
  w.sources = [{ id: source.id, title: source.title, author: "fixture", location: "", kind: "text", current: source.revision, missing: false,
    revisions: [{ id: source.revision, name: "synthetic.txt", text: source.excerpt, original: source.excerpt, created: 1, modified: 1 }] }];
  const q: ChoiceItem = { ...newItem(source), prompt: "Synthetic: choose the sum.",
    options: [{ id: "a", text: "4", rationale: "Synthetic correct." }, { id: "b", text: "5", rationale: "Synthetic distractor." }],
    key: ["a"], explanation: "Synthetic explanation.", meta: { status: "reviewed", keyOrigin: "learner" } };
  return { w, q };
}
function calculatorControl(q: EditableQuestion) {
  const html = renderToStaticMarkup(<QuestionFields q={q} edit={() => {}} />);
  const label = html.match(/<select aria-label="Calculator allowed"[^>]*>[\s\S]*?<\/select>/)?.[0];
  expect(label).toBeDefined();
  return label!;
}

it("leaves calculator permission off for existing questions without an opt-in", () => {
  const { q } = fixture();
  expect(q).not.toHaveProperty("calculator");
  expect(calculatorControl(q)).toContain('<option value="" selected="">None</option>');
});

it.each(["basic", "scientific", "graphing"] as const)("saves the author's %s permission when the reviewed collection is reopened offline", (calculator) => {
  const { w, q } = fixture();
  const draft = JSON.parse(JSON.stringify({ ...q, calculator })) as ChoiceItem;
  w.questionDrafts = [{ id: "synthetic-author-draft", collectionId: "synthetic-collection", body: JSON.stringify({ id: "synthetic-collection", title: "Synthetic collection", items: [draft], updated: 1 }), updated: 1 }];
  expect(() => validateAssessmentWorkspace(w)).not.toThrow();
  expect(calculatorControl(JSON.parse(w.questionDrafts[0].body).items[0])).toContain(`value="${calculator}" selected=""`);
  const saved = saveCollection(w, { id: "synthetic-collection", title: "Synthetic collection", items: [draft], updated: 1 });
  const reopened = JSON.parse(JSON.stringify(saved)).questionCollections[0].items[0] as ChoiceItem;
  expect(reopened.calculator).toBe(calculator);
  expect(calculatorControl(reopened)).toContain(`value="${calculator}" selected=""`);
});

it("keeps generated structured drafts on their supported path and points to the saved author editor", () => {
  const { q } = fixture();
  const artifact = { action: "assessment", body: JSON.stringify({ title: "Synthetic draft", items: [q] }) } as AIArtifact;
  const html = renderToStaticMarkup(<StructuredDraftEditor artifact={artifact} edit={() => {}} />);
  expect(html).not.toContain('aria-label="Calculator allowed"');
  expect(html).toContain("Enable calculator permission in the saved collection editor after accepting this draft.");
});

it("takes no picture for a question an AI drafted, and lets one it already has be described or removed", () => {
  const { q } = fixture(), html = (item: ChoiceItem) => renderToStaticMarkup(<StructuredDraftEditor artifact={{ action: "assessment", body: JSON.stringify({ title: "Synthetic draft", items: [item] }) } as AIArtifact} edit={() => {}} />);
  expect(html(q)).not.toContain("Question image file"); expect(html(q)).toContain("Add an image in the saved collection editor after accepting this draft.");
  const had = html({ ...q, image: { src: "lumen-blob:" + "a".repeat(64), alt: "dot" } }); expect(had).not.toContain("Question image file"); expect(had).toContain("Remove image"); expect(had).toContain("Image alt text");
  expect(renderToStaticMarkup(<QuestionFields q={q} edit={() => {}} />)).toContain("Question image file");
});

it("removes permission through the editor's merge-and-autosave path and reopens it off", () => {
  const { w, q } = fixture();
  const previous: ChoiceItem = { ...q, calculator: "basic" };
  const changes: EditableQuestion = { ...previous, calculator: undefined };
  const draft = JSON.parse(JSON.stringify({ ...previous, ...changes })) as ChoiceItem;
  const saved = saveCollection(w, { id: "synthetic-collection", title: "Synthetic collection", items: [draft], updated: 2 });
  const reopened = saved.questionCollections![0].items[0];
  expect(reopened).not.toHaveProperty("calculator");
  expect(calculatorControl(reopened)).toContain('<option value="" selected="">None</option>');
});
