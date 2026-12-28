import type { Note, SetData, Workspace } from "./model";
import type { GuideMatch, QuestionMatch, SearchMatches } from "./set-library-data";
import type { OpenSource } from "./reading-intake";
import { SetTile } from "./SetTile";
import { Empty } from "./ui-core";

// Workspace search results: sets, original sources, notes, AI artifacts, courses.
export function SearchResults({
  w,
  query,
  setQuery,
  matches,
  clear,
  openSet,
  favoriteSet,
  studySet,
  openSource,
  openNote,
  openArtifact,
  openCourse,
  openQuestion,
  openGuide,
}: {
  w: Workspace;
  query: string;
  setQuery: (text: string) => void;
  matches: SearchMatches;
  clear: () => void;
  openSet: (s: SetData) => void;
  favoriteSet: (s: SetData) => void;
  studySet: (s: SetData) => void;
  openSource: OpenSource;
  openNote: (n: Note) => void;
  openArtifact: (id: string) => void;
  openCourse: (id: string) => void;
  openQuestion: (m: QuestionMatch) => void;
  openGuide: (m: GuideMatch) => void;
}) {
  const needle = query.trim().toLocaleLowerCase();
  return (
    <>
      <div className="page-top">
        <h1>Search</h1>
        <input id="workspace-search" type="search" aria-label="Search your workspace" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
        <button onClick={clear}>Clear search</button>
      </div>
      <div className="source-grid">
        {matches.sets.map((s) => (
          <SetTile key={s.id} w={w} set={s} open={openSet} favorite={favoriteSet} study={studySet} />
        ))}
        {matches.sources.map((s) => {
          const current = s.revisions.find((r) => r.id === s.current);
          return (
            <button
              className="panel"
              key={s.id}
              onClick={() =>
                openSource(
                  s.id,
                  s.current,
                  current?.extraction?.pages?.find((p) => p.text.toLocaleLowerCase().includes(needle))?.number,
                )
              }
            >
              <span className="badge">Original source</span>
              <h3>{s.title}</h3>
              <p>{current?.text.slice(0, 180)}</p>
            </button>
          );
        })}
        {matches.notes.map((n) => (
          <button className="panel" key={n.id} onClick={() => openNote(n)}>
            <span className="badge">
              {n.authorship} note · {w.sources.find((s) => s.id === n.sourceId)?.title || "Standalone"}
            </span>
            <h3>{n.title}</h3>
            <p>{n.body.slice(0, 180)}</p>
          </button>
        ))}
        {matches.artifacts.map((a) => (
          <button className="panel" key={a.id} onClick={() => openArtifact(a.id)}>
            <span className="badge">AI {a.status}</span>
            <h3>{a.title}</h3>
            <p>{a.body.slice(0, 180)}</p>
          </button>
        ))}
        {matches.courses.map((c) => (
          <button className="panel" key={c.id} onClick={() => openCourse(c.id)}>
            <span className="badge">Course</span>
            <h3>{c.title}</h3>
          </button>
        ))}
        {matches.questions.map((m) => (
          <button className="panel" key={m.collection.id + "/" + m.itemId} onClick={() => openQuestion(m)}>
            <span className="badge">Question</span>
            <h3>{m.collection.title}</h3>
            <p>{m.snippet}</p>
          </button>
        ))}
        {matches.guides.map((m) => (
          <button className="panel" key={m.guide.id + "/" + (m.blockId ?? "")} onClick={() => openGuide(m)}>
            <span className="badge">{m.blockId ? "Guide block" : "Study guide"}</span>
            <h3>{m.blockId ? `${m.guide.title}: ${m.blockTitle}` : m.guide.title}</h3>
            {m.blockId && <p>{m.snippet}</p>}
          </button>
        ))}
      </div>
      {(matches.more.questions > 0 || matches.more.guides > 0) && (
        <p className="muted">
          Showing the first {matches.questions.length} questions and {matches.guides.length} guide results.
          {matches.more.questions > 0 && ` ${matches.more.questions} more questions match.`}
          {matches.more.guides > 0 && ` ${matches.more.guides} more guide results match.`} Narrow the search to see them.
        </p>
      )}
      {!matches.sets.length && !matches.sources.length && !matches.notes.length && !matches.artifacts.length &&
        !matches.courses.length && !matches.questions.length && !matches.guides.length && (
        <Empty title="Nothing found yet">
          <p>Try a title, term, phrase or tag.</p>
        </Empty>
      )}
    </>
  );
}
