import { useMemo, useState } from "react";
import { QuestionPager } from "./QuestionPager";
import "./ReviewedTopics.css";
export interface ReviewedTopic { key: string; label: string; items: number; tried: number; missed: number }
export const TOPICS_PER_PAGE = 10;
export function reviewedTopicPage(rows: readonly ReviewedTopic[], query: string, page = 0) {
  const search = query.trim().toLocaleLowerCase();
  const matches = search ? rows.filter(row => row.label.toLocaleLowerCase().includes(search)) : rows;
  const safePage = Math.max(0, Math.min(Number.isInteger(page) ? page : 0, Math.ceil(matches.length / TOPICS_PER_PAGE) - 1));
  const first = safePage * TOPICS_PER_PAGE;
  return { total: matches.length, first, rows: matches.slice(first, first + TOPICS_PER_PAGE) };
}
export default function ReviewedTopics({ rows, selected, choose }: {
  rows: readonly ReviewedTopic[]; selected?: string; choose: (id?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const visible = useMemo(() => open ? reviewedTopicPage(rows, query, page) : { total: 0, first: 0, rows: [] }, [rows, query, page, open]);
  return <details className="reviewed-topics" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Browse reviewed topics ({rows.length})</summary>
    {open && <section aria-label="Reviewed topic browser">
      <p className="muted small">Find a collection and choose it to preview your session. Your course and other setup choices stay the same. Counts use current reviewed questions; missed means the latest checked answer was wrong.</p>
      <label>Find reviewed topics<input type="search" value={query} maxLength={200} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
      <div className="row wrap">
        <button type="button" aria-pressed={!selected} onClick={() => choose()}>Use all reviewed topics</button>
        {query && <button type="button" onClick={() => { setQuery(""); setPage(0); }}>Clear topic search</button>}
      </div>
      <p role="status">{visible.total ? `Topics ${visible.first + 1} to ${visible.first + visible.rows.length} of ${visible.total}` : "No reviewed topics match this search."}</p>
      <ul className="reviewed-topics-list" aria-label="Reviewed topics">{visible.rows.map(row => <li className="panel" key={row.key}>
        <strong>{row.label}</strong>
        <p>{row.tried}/{row.items} current questions tried · {row.missed} missed last time</p>
        <button type="button" aria-label={`Choose topic: ${row.label}`} aria-pressed={selected === row.key} onClick={() => choose(row.key)}>Choose topic</button>
      </li>)}</ul>
      <QuestionPager label="Reviewed topic pages" first={visible.first} total={visible.total} size={TOPICS_PER_PAGE} onPage={setPage} />
    </section>}
  </details>;
}
