import { useState } from "react";
import { isClassification, isSequence, type ChoiceItem } from "./assessment";
import { blankLabel, FORMATS } from "./formats";
import { RichInline } from "./ui";
import "./StructuredFeedback.css";

export type FeedbackPart = {
  id: string;
  status: "correct" | "incorrect" | "unanswered" | "met" | "not-met";
  text: string;
  rationale?: string;
};
const labels = { correct: "Correct", incorrect: "Incorrect", unanswered: "Unanswered", met: "Met", "not-met": "Not met" };
const missed = (part: FeedbackPart) => !["correct", "met"].includes(part.status);

// This describes parts of the frozen response. It never grades or changes the
// attempt: custom formats keep their existing review decisions and authored text.
export function structuredFeedbackParts(item: ChoiceItem, response: string[]): FeedbackPart[] {
  const option = (id?: string) => item.options.find((entry) => entry.id === id)?.text || "no answer";
  if (isClassification(item.format)) return item.rows!.map((row) => {
    const selected = response.find((entry) => entry.startsWith(row.id + "="))?.slice(row.id.length + 1);
    const expected = item.key.find((entry) => entry.startsWith(row.id + "="))?.slice(row.id.length + 1);
    const status = !selected ? "unanswered" : selected === expected ? "correct" : "incorrect";
    return { id: row.id, status, text: `${blankLabel(row.text)}: ${option(selected)}${status === "correct" ? "" : ` (correct: ${option(expected)})`}`, rationale: row.rationale };
  });
  const review = FORMATS[item.format].review;
  if (review) {
    const parts: FeedbackPart[] = review(item, response).map((part, index) => {
      let unanswered = false;
      if (item.format === "matrix") unanswered = !response[index]?.trim();
      else if (item.format === "cloze") {
        const row = item.rows![index];
        unanswered = !response.find((entry) => entry.startsWith(row.id + "="))?.slice(row.id.length + 1).trim();
      } else if (item.format === "answer-reason") unanswered = !response[index] || (index === 1 && response[index] === "why=");
      return { id: String(index), text: item.format === "tiered-order" ? `Position ${index + 1}: ${part.text}` : part.text, status: item.format === "short-answer" ? (part.ok ? "met" : "not-met")
        : part.ok ? "correct" : unanswered ? "unanswered" : "incorrect" };
    });
    if (item.format === "tiered-order") for (let index = parts.length; index < item.key.length; index++) {
      parts.push({ id: String(index), status: "unanswered", text: `Position ${index + 1}: no answer` });
    }
    return parts;
  }
  if (isSequence(item.format)) return Array.from({ length: Math.max(item.key.length, response.length) }, (_, index) => {
    const selected = response[index], expected = item.key[index];
    const status = !selected ? "unanswered" : selected === expected ? "correct" : "incorrect";
    return { id: String(index), status, text: `Position ${index + 1}: ${option(selected)}${status === "correct" ? "" : expected ? ` (correct: ${option(expected)})` : " (no additional step belongs here)"}` };
  });
  return [];
}

export default function StructuredFeedback({ item, response }: { item: ChoiceItem; response: string[] }) {
  const [missedOnly, setMissedOnly] = useState(false);
  const parts = structuredFeedbackParts(item, response);
  if (!parts.length) return null;
  const missedParts = parts.filter(missed);
  const visible = missedOnly ? missedParts : parts;
  const correct = parts.length - missedParts.length;
  const unanswered = parts.filter((part) => part.status === "unanswered").length;
  const incorrect = missedParts.length - unanswered;
  const rubric = item.format === "short-answer";
  return <section className="structured-feedback" aria-label="Part-by-part feedback">
    <h4>Review the parts</h4>
    <p>{correct}/{parts.length} {rubric ? "rubric points met" : "parts correct"} · {incorrect} {rubric ? "not met" : "incorrect"}{unanswered > 0 ? ` · ${unanswered} unanswered` : ""}</p>
    <div className="row wrap structured-feedback-controls" role="group" aria-label="Parts to review">
      <button type="button" aria-pressed={!missedOnly} onClick={() => setMissedOnly(false)}>All parts ({parts.length})</button>
      <button type="button" aria-pressed={missedOnly} disabled={!missedParts.length} onClick={() => setMissedOnly(true)}>Review missed parts ({missedParts.length})</button>
    </div>
    <p className="muted small">Parts are feedback only. The question is still scored all or nothing.</p>
    <p className="muted small" role="status">Showing {visible.length} of {parts.length} parts.</p>
    <ol className="structured-feedback-parts" role="list" aria-label="Response parts">
      {visible.map((part) => <li key={part.id} data-part-status={part.status}>
        <span className="structured-feedback-status">{labels[part.status]}</span>
        <div><RichInline text={part.text} />{part.rationale && <p className="muted small"><RichInline text={part.rationale} /></p>}</div>
      </li>)}
    </ol>
  </section>;
}
