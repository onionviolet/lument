import { useState, type ReactNode } from "react";
import { Pin, ArrowUpRight } from "lucide-react";
import type { Workspace, Course, Note, Session, SetData } from "./model";
import {
  courseResources,
  courseWebsites,
  courseTone,
} from "./course-workspace";
import { objectiveReview } from "./engine";
import {
  exampleStep,
  newExample,
  InteractiveExample,
} from "./InteractiveExample";
import { Rich, Empty } from "./ui";

const tabs = [
  "Overview",
  "Sources & notes",
  "Lessons & artifacts",
  "Practice & questions",
  "Websites",
];
export function CourseHome({
  w,
  course,
  tab,
  onTab,
  pinned,
  onPin,
  read,
  note,
  study,
  resume,
  questions,
  artifact,
  capture,
  change,
  children,
}: {
  w: Workspace;
  course: Course;
  tab: string;
  onTab: (t: string) => void;
  pinned: boolean;
  onPin: () => void;
  read: (id: string, revision?: string, page?: number) => void;
  note: (n: Note) => void;
  study: (s: SetData) => void;
  resume: (s: Session) => void;
  questions: (id: string) => void;
  artifact: (id: string) => void;
  capture: () => void;
  change: (w: Workspace) => void;
  children: ReactNode;
}) {
  const r = courseResources(w, course),
    links = courseWebsites(w, course);
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState("");
  const [editing, setEditing] = useState(false),
    [description, setDescription] = useState(course.description);
  const find = (text: string) =>
    text.toLowerCase().includes(filter.toLowerCase());
  const due = course.objectives.filter(
    (o) =>
      (objectiveReview(w.evidence, o.id)?.reviewDue || Infinity) <= Date.now(),
  );
  const firstSet =
    r.sets.find((s) =>
      s.cards.some((c) =>
        w.reviews.some(
          (r) =>
            r.cardId === c.id &&
            r.revision === c.revision &&
            r.due <= Date.now(),
        ),
      ),
    ) || r.sets[0];
  const examples = r.notes.filter((n) => exampleStep(n.body) !== null);
  return (
    <div className="course-home" data-tone={courseTone(course.id)}>
      <div className="course-hero">
        <div>
          <span className="eyebrow">YOUR COURSE, IN ONE PLACE</span>
          <span className="badge">{course.subject}</span>
          <h1>{course.title}</h1>
          <Rich text={course.description} />
        </div>
        <div className="row wrap">
          <button aria-pressed={pinned} onClick={onPin}>
            <Pin size={16} />
            {pinned ? "Unpin course" : "Pin course"}
          </button>
          <button className="primary" onClick={capture}>
            Capture for this course
          </button>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  location.href.split("#")[0] +
                    "#course=" +
                    encodeURIComponent(course.id),
                );
                setCopied("Course link copied");
              } catch {
                setCopied(
                  "Could not copy. Use the course link in an exported note.",
                );
              }
            }}
          >
            Copy course link
          </button>
          {copied && (
            <span className="small" role="status">
              {copied}
            </span>
          )}
        </div>
      </div>
      <div className="course-tabs" role="group" aria-label="Course sections">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            className={tab === t ? "active" : ""}
            onClick={() => onTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab !== "Overview" && tab !== "Lessons & artifacts" && (
        <label className="course-filter">
          Find in this course
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="A title or phrase"
          />
        </label>
      )}
      {tab === "Overview" && (
        <>
          <section className="course-next panel">
            <span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span>
            <h2>
              {r.sessions.length
                ? "Continue your practice"
                : due.length
                  ? "Return to a due objective"
                  : firstSet
                    ? "Make a little time for recall"
                    : "Start with something worth learning"}
            </h2>
            <p className="muted">
              {r.sessions.length
                ? "Your unfinished responses and original question snapshots are saved."
                : due.length
                  ? `${due.length} objective reviews are due, based on saved response evidence.`
                  : firstSet
                    ? "Open a linked set for a short session. Your source is always close by."
                    : "Capture a source, note or link, or open Lessons & artifacts to work through an objective."}
            </p>
            <div className="row wrap">
              {r.sessions[0] ? (
                <button
                  className="primary"
                  onClick={() => resume(r.sessions[0])}
                >
                  Resume {r.sessions[0].mode}
                </button>
              ) : due.length ? (
                <button
                  className="primary"
                  onClick={() => onTab("Lessons & artifacts")}
                >
                  Open due objectives
                </button>
              ) : firstSet ? (
                <button className="primary" onClick={() => study(firstSet)}>
                  Study {firstSet.title}
                </button>
              ) : (
                <button className="primary" onClick={capture}>
                  Capture material
                </button>
              )}
              <button onClick={() => onTab("Sources & notes")}>
                Browse course material
              </button>
            </div>
          </section>
          <div className="course-summary">
            {[
              [r.sources.length, "sources"],
              [r.notes.length, "notes"],
              [r.sets.length, "study sets"],
              [r.collections.length, "question collections"],
            ].map(([n, label]) => (
              <div className="panel" key={label}>
                <strong>{n}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <p className="muted small">
            Material counts describe your library, not mastery. Instructor dates
            and exam emphasis appear only when you supply them.
          </p>
          <h2>Recent notes</h2>
          <div className="source-grid">
            {r.notes
              .slice()
              .sort((a, b) => b.updated - a.updated)
              .slice(0, 4)
              .map((n) => (
                <button
                  className="panel"
                  key={n.id}
                  onClick={() => {
                    onTab("Sources & notes");
                    note(n);
                  }}
                >
                  <span className="eyebrow">NOTE</span>
                  <h3>{n.title}</h3>
                  <p>
                    {n.excerpt?.slice(0, 160) ||
                      n.body.replace(/\[Course:[^\n]+\n*/, "").slice(0, 100)}
                  </p>
                </button>
              ))}
          </div>
        </>
      )}
      {tab === "Sources & notes" && (
        <>
          <h2>Sources</h2>
          <div className="source-grid">
            {r.sources
              .filter((s) => find(s.title))
              .map((s) => (
                <button
                  className="panel"
                  key={s.id}
                  onClick={() => read(s.id, s.current)}
                >
                  <span className="badge">{s.kind}</span>
                  <h3>{s.title}</h3>
                  <p className="muted truncate">{s.location}</p>
                  <span>
                    {s.revisions.length} preserved revision
                    {s.revisions.length === 1 ? "" : "s"}
                  </span>
                </button>
              ))}
          </div>
          <h2>Notes</h2>
          <div className="source-grid">
            {r.notes
              .filter((n) => find(n.title + " " + n.body))
              .map((n) => (
                <button className="panel" key={n.id} onClick={() => note(n)}>
                  <span className="badge">{n.authorship}</span>
                  <h3>{n.title}</h3>
                  <p>{n.excerpt?.slice(0, 160) || n.body.slice(0, 110)}</p>
                </button>
              ))}
          </div>
          {!r.sources.length && !r.notes.length && (
            <Empty title="Give this course a starting point">
              <button onClick={capture}>Capture a note or source</button>
            </Empty>
          )}
        </>
      )}
      {tab === "Practice & questions" && (
        <>
          <h2>Study sets</h2>
          <div className="source-grid">
            {r.sets
              .filter((s) => find(s.title))
              .map((s) => (
                <button className="panel" key={s.id} onClick={() => study(s)}>
                  <span className="badge">{s.cards.length} cards</span>
                  <h3>{s.title}</h3>
                  <p>{s.description}</p>
                </button>
              ))}
          </div>
          <h2>Question collections</h2>
          <div className="source-grid">
            {r.collections
              .filter((c) => find(c.title))
              .map((c) => (
                <button
                  className="panel"
                  key={c.id}
                  onClick={() => questions(c.id)}
                >
                  <h3>{c.title}</h3>
                  <span>{c.items.length} reviewed questions</span>
                </button>
              ))}
          </div>
          {!r.sets.length && !r.collections.length && (
            <p className="muted">
              Create a source-linked set or question collection from a course
              source to find it here.
            </p>
          )}
        </>
      )}
      {tab === "Lessons & artifacts" && (
        <>
          <div className="course-lessons">{children}</div>
          <h2>Saved artifacts</h2>
          <div className="source-grid">
            {r.artifacts.map((a) => (
              <button
                className="panel"
                key={a.id}
                onClick={() => artifact(a.id)}
              >
                <span className="badge">{a.status}</span>
                <h3>{a.title}</h3>
              </button>
            ))}
          </div>
          <div className="row between">
            <div>
              <h2>Interactive worked examples</h2>
              <p className="muted">
                An original mathematics example, separate from this course's
                assessed content.
              </p>
            </div>
            {!examples.length && (
              <button
                onClick={() => {
                  const n = newExample(course);
                  change({ ...w, notes: [...w.notes, n] });
                }}
              >
                Add secant example
              </button>
            )}
          </div>
          {examples.map((n) => (
            <InteractiveExample
              key={n.id}
              note={n}
              change={(next) =>
                change({
                  ...w,
                  notes: w.notes.map((x) => (x.id === next.id ? next : x)),
                })
              }
            />
          ))}
        </>
      )}
      {tab === "Websites" && (
        <>
          <h2>Course websites</h2>
          <p className="muted">
            Links open in your browser. Add a site with Quick capture, or keep
            Markdown links in the course description.
          </p>
          <div className="source-grid">
            {links
              .filter((l) => find(l.title + " " + l.url))
              .map((l) => (
                <a
                  className="panel course-site"
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  key={l.url}
                >
                  <h3>
                    {l.title}
                    <ArrowUpRight size={18} />
                  </h3>
                  <span className="muted truncate">
                    {new URL(l.url).hostname}
                  </span>
                </a>
              ))}
          </div>
          {!links.length && (
            <button onClick={capture}>Capture a course website</button>
          )}
          <button
            onClick={() => {
              setDescription(course.description);
              setEditing(!editing);
            }}
          >
            Edit course description & links
          </button>
          {editing && (
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                change({
                  ...w,
                  courses: w.courses.map((c) =>
                    c.id === course.id ? { ...c, description } : c,
                  ),
                });
                setEditing(false);
              }}
            >
              <label>
                Course description
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="[Canvas](https://your-school.instructure.com/)"
                />
              </label>
              <button className="primary">Save course description</button>
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
