import type { Note, SetData, Workspace } from "./model";
import type { SearchMatches } from "./set-library-data";
import type { OpenSource } from "./reading-intake";
import { SetTile } from "./SetTile";
import { Empty } from "./ui-core";

// Workspace search results: sets, original sources, notes, AI artifacts, courses.
export function SearchResults({
  w,
  query,
  matches,
  clear,
  openSet,
  favoriteSet,
  studySet,
  openSource,
  openNote,
  openArtifact,
  openCourse,
}: {
  w: Workspace;
  query: string;
  matches: SearchMatches;
  clear: () => void;
  openSet: (s: SetData) => void;
  favoriteSet: (s: SetData) => void;
  studySet: (s: SetData) => void;
  openSource: OpenSource;
  openNote: (n: Note) => void;
  openArtifact: (id: string) => void;
  openCourse: (id: string) => void;
}) {
  const needle = query.trim().toLocaleLowerCase();
  return (
    <>
      <div className="page-top">
        <h1>Results for “{query}”</h1>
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
      </div>
      {!Object.values(matches).some((a) => a.length) && (
        <Empty title="Nothing found yet">
          <p>Try a title, term, phrase or tag.</p>
        </Empty>
      )}
    </>
  );
}
