import type { ChoiceItem } from "./assessment";
import type { Workspace } from "./model";
import { lastMiss } from "./last-miss";
import { isLiteral } from "./SubmittedAnswer";
import { RichInline } from "./ui";

const day = (time: number) => new Date(time).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

// Only ever beside a checked answer: the note can give the answer away.
export default function LastMiss({ w, item, attemptId }: { w: Workspace; item: ChoiceItem; attemptId?: string }) {
  const miss = lastMiss(w, item, attemptId);
  if (!miss) return null;
  const { lines, note } = miss, literal = isLiteral(item), sameDay = note && day(note.time) === day(miss.time);
  return <div className="last-miss" role="group" aria-label="When you last missed this">
    <p><strong>Last missed {day(miss.time)}{lines.length > 0 && ":"}</strong>{lines.length > 0 && <>{" "}<span className="last-miss-words">{lines.map((line, i) => <span key={i}>{i > 0 && " · "}{literal ? line : <RichInline text={line} />}</span>)}</span></>}</p>
    {note && <p><strong>{sameDay ? "Your note then:" : `Your note from ${day(note.time)}:`}</strong> <span className="last-miss-words">{note.text}</span></p>}
  </div>;
}
