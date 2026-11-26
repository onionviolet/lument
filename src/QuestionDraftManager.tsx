import { useMemo, useRef, useState } from "react";
import type { QuestionDraft } from "./assessment";
import { findQuestionDrafts, indexQuestionDrafts } from "./question-draft-lookup";

export function QuestionDraftManager({ drafts, openDraft }: {
  drafts: readonly QuestionDraft[];
  openDraft: (draft: QuestionDraft, itemId?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const entries = useMemo(() => indexQuestionDrafts(drafts), [drafts]);
  const matches = useMemo(() => findQuestionDrafts(entries, query), [entries, query]);
  return <details className="panel" open={entries.length > 0}>
    <summary>Manage unfinished drafts ({entries.length})</summary>
    <p>Newest updates first. Review the source and answer key before saving a reviewed collection. These drafts are not available for practice.</p>
    <label>Find unfinished draft
      <input ref={search} type="search" value={query} maxLength={8192} onChange={(event) => setQuery(event.target.value)} />
    </label>
    <p className="muted">Search a title, or paste an exact draft ID, collection ID or question ID from a receipt.</p>
    <button disabled={!query} onClick={() => { setQuery(""); search.current?.focus(); }}>Clear draft search</button>
    {!matches.length && <p role="status">{query.trim() ? "No unfinished draft matches. It may have been saved or removed. Clear the search to see available drafts." : "No unfinished drafts are available."}</p>}
    {matches.map(({ draft, title, count, background, itemIndex, itemIds }) => <div className="row wrap" key={draft.id}>
      <button onClick={() => openDraft(draft, itemIndex === undefined ? undefined : itemIds[itemIndex])}>Review {title}{itemIndex === undefined ? "" : ` · question ${itemIndex + 1}`}</button>
      <span className="muted">
        {count === undefined ? "Question count unavailable" : `${count} ${count === 1 ? "question" : "questions"}`}
        {background ? " · Imported in background" : ""}
      </span>
    </div>)}
  </details>;
}
