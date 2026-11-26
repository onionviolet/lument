import { useState } from "react";
import { Flag } from "lucide-react";
import type { AssessmentRun, ChoiceItem } from "./assessment";

const groupSize = 20;

export default function QuizNavigator({ run, position, progressCount, answered, checked, go }: {
  run: AssessmentRun;
  position: number;
  progressCount: number;
  answered: (item: ChoiceItem) => boolean;
  checked: (item: ChoiceItem) => boolean;
  go: (position: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [browsing, setBrowsing] = useState<{ from: number; group: number }>();
  const total = run.items.length;
  const group = browsing?.from === position ? browsing.group : Math.floor(position / groupSize);
  const first = group * groupSize;
  const groups = Math.ceil(total / groupSize);
  return <details className="quiz-question-nav" onToggle={event => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) setBrowsing(undefined);
  }}>
    <summary>Questions in this run · {progressCount} of {total} {run.mode === "test" ? "complete" : "checked"}</summary>
    {open && <>
      {groups > 1 && <label>Question range
        <select value={group} onChange={event => setBrowsing({ from: position, group: Number(event.target.value) })}>
          {Array.from({ length: groups }, (_, i) => <option key={i} value={i}>
            Questions {i * groupSize + 1}–{Math.min((i + 1) * groupSize, total)}
          </option>)}
        </select>
      </label>}
      <ol className="quiz-grid" aria-label="Question navigator" start={first + 1}>{run.items.slice(first, first + groupSize).map((item, index) => {
        const number = first + index + 1;
        const complete = answered(item);
        const flagged = run.flags?.includes(item.id);
        const status = checked(item) ? "checked" : complete ? "complete" : run.responses[item.id]?.length ? "incomplete" : "not answered";
        return <li key={item.id}><button type="button" aria-current={number - 1 === position ? "step" : undefined}
          className={(complete ? "answered " : "") + (flagged ? "flagged" : "")}
          aria-label={`Go to question ${number}: ${status}${flagged ? ", flagged" : ""}`}
          onClick={() => go(number - 1)}>{number}{flagged && <Flag size={12} aria-hidden="true" />}</button></li>;
      })}</ol>
    </>}
  </details>;
}
