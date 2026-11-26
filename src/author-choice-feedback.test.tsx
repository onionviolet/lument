import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AuthorChoiceFeedback, { choiceExplanationPreview } from "./AuthorChoiceFeedback";
import QuestionFields from "./QuestionFields";
import StructuredDraftEditor from "./StructuredDraftEditor";
import { newItem } from "./assessment";
import type { AIArtifact } from "./model";
const q = { ...newItem({ id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic passage" }),
  options: [{ id: "right", text: "Alpha", rationale: "**Alpha** is supported." }, { id: "wrong", text: "Beta", rationale: "Beta contradicts the cited passage." }], key: ["right"], explanation: "The source supports Alpha." };
it("previews wrong/correct option explanations against the current key without altering the draft", () => {
  const before = JSON.stringify(q);
  expect(choiceExplanationPreview(q, "wrong")).toMatchObject({ inKey: false, option: { rationale: "Beta contradicts the cited passage." } });
  expect(choiceExplanationPreview(q, "right")).toMatchObject({ inKey: true });
  expect(choiceExplanationPreview({ ...q, options: [...q.options].reverse() }, "wrong")?.option.text).toBe("Beta");
  expect(choiceExplanationPreview({ ...q, options: q.options.slice(0, 1) }, "wrong")).toBeUndefined();
  expect(choiceExplanationPreview({ ...q, format: "multiple-response", key: ["right", "wrong"] }, "wrong")?.inKey).toBe(true);
  expect(choiceExplanationPreview({ ...q, format: "short-answer" }, "right")).toBeUndefined();
  expect(JSON.stringify(q)).toBe(before);
});
it("makes the preview available in the shared question editor and structured assessment drafts without source-review claims", () => {
  const standalone = renderToStaticMarkup(<AuthorChoiceFeedback q={q} />);
  expect(standalone).toContain("Preview option explanations");
  expect(standalone).toContain("does not record a learner attempt or complete source review");
  expect(standalone).not.toContain('aria-label="Option explanation preview"');
  const editor = renderToStaticMarkup(<QuestionFields q={q} edit={() => {}} />);
  expect(editor).toContain("Preview option explanations");
  expect(editor).toContain("Explain why this option does not fit the cited passage.");
  expect(editor).toContain('aria-label="Option rationale 2"');
  const artifact = { action: "assessment", body: JSON.stringify({ title: "Draft", items: [q] }) } as AIArtifact;
  expect(renderToStaticMarkup(<StructuredDraftEditor artifact={artifact} edit={() => {}} />)).toContain("Preview option explanations");
});
