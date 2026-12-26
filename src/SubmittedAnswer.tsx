import type { ChoiceItem } from "./assessment";
import { FORMATS, MARKED } from "./formats";
import { RichInline } from "./ui";

// Learner text is literal: Markdown and whitespace can be part of the answer.
export const isLiteral = (item: ChoiceItem) => ["short-answer", "fill-blank", "exact-text", "polynomial", "numeric", "number-line"].includes(item.format);
export const answerLines = (item: ChoiceItem, response: string[]) => isLiteral(item) ? response.slice(0, 1) : FORMATS[item.format].lines(item, response);
export default function SubmittedAnswer({ item, response }: { item: ChoiceItem; response: string[] }) {
  const literal = isLiteral(item), lines = answerLines(item, response);
  return <div className="answer-line">
    <strong>Your submitted answer:</strong>
    {lines.length ? <ol aria-label="Your submitted answer" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {lines.map((line, i) => <li key={i}>{literal ? line : <RichInline text={line} />}</li>)}
    </ol> : <p>Unanswered</p>}
    {item.format === "short-answer" && response[1] === MARKED && (
      <p>Rubric points met: {response.length - 2} of {item.key.length}</p>
    )}
  </div>;
}
