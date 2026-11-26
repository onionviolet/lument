import { useState } from "react";
import type { EditableQuestion } from "./QuestionFields";
import { Rich } from "./ui";

export function choiceExplanationPreview(q: EditableQuestion, optionId: string) {
  if (q.format !== "single-choice" && q.format !== "multiple-response") return;
  const option = q.options.find(item => item.id === optionId);
  if (!option) return;
  return { option, inKey: q.key.includes(option.id), explanation: q.explanation };
}
export default function AuthorChoiceFeedback({ q }: { q: EditableQuestion }) {
  const [selected, setSelected] = useState("");
  if (q.format !== "single-choice" && q.format !== "multiple-response") return null;
  const preview = choiceExplanationPreview(q, selected);
  return <details className="panel">
    <summary>Preview option explanations</summary>
    <p className="muted small">Choose a wrong or correct option to inspect its rendered explanation. This preview does not record a learner attempt or complete source review.</p>
    <label>Option to preview<select aria-label="Option to preview" value={preview ? selected : ""} onChange={event => setSelected(event.target.value)}>
      <option value="">Choose an option</option>
      {q.options.map((option, index) => <option key={option.id} value={option.id}>{index + 1}. {option.text || "Untitled option"}</option>)}
    </select></label>
    {preview && <section aria-label="Option explanation preview">
      <p role="status">{preview.inKey ? "Part of the current answer key" : "Not part of the current answer key"}</p>
      <h4>Selected option</h4><Rich text={preview.option.text} />
      <h4>Explanation for this option</h4>
      {preview.option.rationale.trim() ? <Rich text={preview.option.rationale} /> : <p role="status">No explanation for this option yet. Add an option rationale above, checking the cited passage.</p>}
      <h4>Overall question explanation</h4>
      {preview.explanation.trim() ? <Rich text={preview.explanation} /> : <p className="muted">No overall explanation yet.</p>}
    </section>}
  </details>;
}
