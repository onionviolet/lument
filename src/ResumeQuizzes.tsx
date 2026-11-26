import { useState } from "react";
import type { AssessmentRun } from "./assessment";
import { QuestionPager, questionPageStart } from "./QuestionPager";

const pageSize = 5;

export default function ResumeQuizzes({ runs, resume }: {
  runs: AssessmentRun[];
  resume: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  if (!runs.length) return null;
  const searchable = runs.length > pageSize;
  const search = searchable ? query.trim().toLocaleLowerCase() : "";
  const matches = search ? runs.filter(run => run.title.toLocaleLowerCase().includes(search)) : runs;
  const first = questionPageStart(page, matches.length, pageSize);
  return <section className="panel" aria-label="Resume">
    <h2>Pick up where you left off</h2>
    {searchable && <label>Find unfinished quizzes<input type="search" value={query} onChange={event => {
      setQuery(event.target.value);
      setPage(0);
    }} /></label>}
    {searchable && <p role="status">{matches.length
      ? `Showing ${first + 1} to ${Math.min(first + pageSize, matches.length)} of ${matches.length}, newest starts first.`
      : "No unfinished quizzes match this title."}</p>}
    <ul className="quiz-history-list">{matches.slice(first, first + pageSize).map(run => <li key={run.id}>
      <button onClick={() => resume(run.id)}>Resume {run.title} · question {(run.position ?? 0) + 1} of {run.items.length}</button>
      <span>{run.mode === "test" ? "Test" : "Practice"} · Started {new Date(run.started).toLocaleString()}</span>
    </li>)}</ul>
    <QuestionPager label="Unfinished quiz pages" unit="quizzes" first={first} size={pageSize} total={matches.length} onPage={setPage} />
  </section>;
}
