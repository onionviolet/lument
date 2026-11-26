import { useMemo, useState } from "react";
import { distractorUsage, type Placed } from "./emt";
import type { Workspace } from "./model";
import { practiceRecord } from "./quiz-history";
import { QuestionPager, questionPageStart } from "./QuestionPager";

const pageSize = 20;

export default function QuestionOptionAudit({ w, placed }: { w: Workspace; placed: Placed[] }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const attempted = useMemo(() => placed.filter(({ q }) =>
    (q.format === "single-choice" || q.format === "multiple-response") && practiceRecord(w, q).attempts > 0
  ), [w, placed]);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = attempted.filter(({ q }) => q.prompt.toLocaleLowerCase().includes(normalized));
  const first = questionPageStart(page, matches.length, pageSize);
  return <section aria-label="Choice question audit">
    <h3>Single-learner option counts</h3>
    <p>See how often you selected each answer in the current version of a choice question. Multiple-response selections can add up to more than the number of attempts.</p>
    {attempted.length === 0 ? <p>No matching choice attempts yet.</p> : <>
      <label>Find an audited question<input type="search" value={query} onChange={event => {
        setQuery(event.target.value);
        setPage(0);
      }} /></label>
      <p role="status">{matches.length ? `Questions ${first + 1} to ${Math.min(first + pageSize, matches.length)} of ${matches.length}` : "No question prompts match this search."}</p>
      {matches.slice(first, first + pageSize).map(({ q }) => {
        const usage = distractorUsage(w, q);
        return <details key={q.id}>
          <summary>{q.prompt} · {usage.attempts} {usage.attempts === 1 ? "attempt" : "attempts"}</summary>
          <ul>{usage.rows.map(row => <li key={row.optionId}>
            <strong>{row.text}</strong>{row.key ? " (keyed)" : ""} · selected on {row.chosen} of {usage.attempts}
          </li>)}</ul>
        </details>;
      })}
      <QuestionPager label="Choice audit pages" first={first} total={matches.length} size={pageSize} onPage={setPage} />
    </>}
  </section>;
}
