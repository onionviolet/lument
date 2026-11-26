import type { ChoiceAttempt, ChoiceItem } from "./assessment";
import type { Workspace } from "./model";
import { earlierChoices } from "./earlier-choices";
import { RichInline } from "./ui";

const assistance = (value: ChoiceAttempt["assistance"]) => value === "none" ? "Independent response"
  : value === "assisted" ? "After help or earlier feedback" : value === "revealed" ? "After an answer reveal" : "Assistance unknown";
function RecordedCheck({ attempt, label }: { attempt: ChoiceAttempt; label: string }) {
  const date = new Date(attempt.time);
  return <div>
    <h5>{label}</h5>
    <p>{Number.isFinite(date.getTime()) ? <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, {
      year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, timeZoneName: "short",
    })}</time> : `Recorded timestamp: ${attempt.time}`} · {assistance(attempt.assistance)}</p>
    <p>Selected: {attempt.snapshot.options.filter(option => attempt.response.includes(option.id)).map((option, i) => <span key={option.id}>{i > 0 && " · "}<RichInline text={option.text} /></span>)}</p>
    <p className="muted small">Source: {attempt.snapshot.source.title} · revision {attempt.snapshot.source.revision}{attempt.snapshot.source.page ? ` · page ${attempt.snapshot.source.page}` : ""}</p>
  </div>;
}

export default function EarlierChoices({ w, item, attemptId }: { w: Workspace; item: ChoiceItem; attemptId?: string }) {
  const history = earlierChoices(w, item, attemptId);
  if (!history) return null;
  return <details className="structured-feedback">
    <summary>Your earlier choices</summary>
    <section aria-label="Earlier answer choices">
      <p>Your {history.answered} earlier check{history.answered === 1 ? "" : "s"} with an answer to this question as written, before this check. Each count is how often you selected that option.</p>
      {item.format === "multiple-response" && <p>You could select several options per check, so row counts can add up to more than {history.answered}.</p>}
      {history.blank > 0 && <p>{history.blank} earlier blank submission{history.blank === 1 ? " is" : "s are"} excluded from these counts.</p>}
      {history.comparison && <details>
        <summary>Compare with previous miss</summary>
        <section aria-label="Previous choice comparison">
          <h4>This and your previous answered check were missed</h4>
          <RecordedCheck attempt={history.comparison.previous} label="Previous answered check" />
          <RecordedCheck attempt={history.comparison.current} label="This check" />
          {history.comparison.sameSelections && <p>You selected the same options in both checks.</p>}
          <ul aria-label="What changed between checks">{history.comparison.changes.map(change => <li key={change.id} data-change={change.change}>
            <strong>{change.change}:</strong> <RichInline text={change.text} />
          </li>)}</ul>
          <p className="muted small">Uses the immediately preceding answered check of this question as written. Blank submissions are skipped; saved source revisions and assistance labels above belong to each original check.</p>
        </section>
      </details>}
      <ul className="quiz-options-why" aria-label="Your previous option selections">
        {history.rows.map(row => <li key={row.id} data-option-id={row.id}><RichInline text={row.text} />: <strong>{row.chosen} of {history.answered}</strong> earlier checks</li>)}
      </ul>
      <p className="muted small">Your own answer history only, including checks after help. This does not change the score or measure mastery. Equal-time checks follow their saved order.</p>
    </section>
  </details>;
}
