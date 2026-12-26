import type { Refusable } from "./useWorkspace";
import { saveNote } from "./library-actions";
import type { Act } from "./useWorkspace";
import { FolderNoticeRow } from "./FolderNoticeRow";
import type { OpenSource } from "./reading-intake";
import { useState, type ReactNode } from "react";
import { Pin, ArrowUpRight } from "lucide-react";
import type { Workspace, Course, Note, Session, SetData } from "./model";
import {
  courseResources,
  courseWebsites,
  courseTone,
  organizedNotes,
  noteSummary,
} from "./course-workspace";
import { objectiveReview } from "./engine";
import {
  exampleStep,
  newExample,
  InteractiveExample,
} from "./InteractiveExample";
import { Rich } from "./ui";
import { tagsOf } from "./note-links";
import { CourseGraphEditor } from "./CourseGraphEditor";
import { CoursePractice } from "./CoursePractice";
import { CourseIntake } from "./CourseIntake";
import { CourseReadingSchedule } from "./CourseReadingSchedule";
import { courseTab, courseTabsFor } from "./course-tabs";
import { StudyFileList } from "./StudyFiles";
import type { SavedStudyFile } from "./study-files";
import { agentCheckedCount } from "./agent-checked";

export function CourseHome({
  w,
  course,
  tab,
  onTab,
  pinned,
  onPin,
  read,
  readCitation,
  practiceRoute,
  note,
  study,
  openSet,
  resume,
  questions,
  artifact,
  studyFile,
  capture,
  addReading,
  lessonFolder,
  folderNotice,
  setStudySetLink,
  onDelete,
  act,
  change,
  recordPractice,
  generatePractice,
  generateIntake,
  children,
  guide,
}: {
  w: Workspace;
  course: Course;
  tab: string;
  onTab: (t: string) => void;
  pinned: boolean;
  onPin: () => void;
  read: OpenSource;
  readCitation?: import("react").ComponentProps<typeof CoursePractice>["readCitation"];
  practiceRoute?: Pick<import("react").ComponentProps<typeof CoursePractice>, "runId" | "reviewItemId" | "onRunChange">;
  note: (n: Note) => void;
  study: (s: SetData) => void;
  // Opens the set's own page, inside this course.
  openSet?: (s: SetData) => void;
  resume: (s: Session) => void;
  questions: (id: string) => void;
  artifact: (id: string) => void;
  studyFile?: (file: SavedStudyFile) => void;
  capture: () => void;
  addReading?: () => void;
  setStudySetLink?: (id: string, linked: boolean) => void;
  lessonFolder?: {
    linked: string;
    folders: string[];
    link: (folder: string) => void;
    open: (folder: string) => void;
    browse: () => void;
  };
  // New files in the linked folder (detected by name and time only).
  folderNotice?: {
    folder: string;
    files: import("./folder-notice").FolderEntry[];
    importFile: (name: string) => void;
    dismiss: (name: string) => void;
  };
  onDelete?: (course: Course) => void;
  /** For notes: hands over one action. */
  act: Act;
  change: (w: Workspace) => Refusable;
  recordPractice: (w: Workspace) => Refusable;
  generatePractice: (source: import("./model").ContextItem, objective: string) => void;
  generateIntake: (sources: import("./model").ContextItem[], request: string, format: string, target: "course" | "nremt-emt") => void;
  children: ReactNode;
  // The course's study guide view. When present it is the course's home tab.
  guide?: ReactNode;
}) {
  const hasGuide = !!guide;
  const tabs = courseTabsFor(hasGuide);
  const current = courseTab(tab, hasGuide);
  const r = courseResources(w, course),
    links = courseWebsites(w, course);
  const [filter, setFilter] = useState("");
  const [topic, setTopic] = useState("");
  const [setToLink, setSetToLink] = useState("");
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
  const courseNotes = organizedNotes(w, {
    courseId: course.id,
    query: filter,
    tag: topic,
  });
  const topics = [...new Set(r.notes.flatMap((n) => tagsOf(n.body)))].sort();
  const examples = r.notes.filter((n) => exampleStep(n.body) !== null);
  return (
    <div className="course-home" data-tone={courseTone(course.id)}>
      <div className="course-hero">
        <div>
          <h1 className="workspace-title">{course.title}</h1>
          {course.subject && <p className="workspace-detail">{course.subject}</p>}
          <Rich text={course.description} />
        </div>
        <details className="course-actions">
          <summary>Course options</summary>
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
          {onDelete && <button className="danger" onClick={() => onDelete(course)}>Delete course</button>}
          {copied && <span className="small" role="status">{copied}</span>}
          </div>
        </details>
      </div>
      <div className="course-tabs workspace-tabs" role="group" aria-label="Course sections">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={current === t}
            className={current === t ? "active" : ""}
            onClick={() => onTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {folderNotice && (
        <FolderNoticeRow folder={folderNotice.folder} files={folderNotice.files}
          importFile={folderNotice.importFile} dismiss={folderNotice.dismiss} />
      )}
      {current === "Guide" && <>
        <div className="course-study-links row wrap">
          {lessonFolder?.linked && <button onClick={() => lessonFolder.open(lessonFolder.linked)}>Open course lessons</button>}
          <button onClick={() => onTab("Cards")}>Browse study sets</button>
          <button onClick={() => onTab("Quizzes")}>Explore question types</button>
          {hasGuide && <button onClick={() => {
            // The desk is its own root, so it needs a real load. Unsaved edits still prompt.
            location.hash = "desk&" + new URLSearchParams({ course: course.id });
            location.reload();
          }}>Open course desk</button>}
        </div>
        {guide}
      </>}
      {(current === "Readings" || current === "Cards" || current === "Quizzes") && (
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
      {(current === "Overview" || (hasGuide && current === "More")) && (
        <>
          <div className="study-entry-grid">
            <section className="panel study-entry" aria-labelledby="course-study">
              <h2 id="course-study">Study material</h2>
              <div className="study-entry-actions">
                {lessonFolder?.linked && <button className="primary" onClick={() => lessonFolder.open(lessonFolder.linked)}>Open course lessons</button>}
                {hasGuide && <button onClick={() => onTab("Guide")}>Open study guide</button>}
                <button onClick={() => onTab("Readings")}>Browse course readings</button>
              </div>
            </section>
            <section className="panel study-entry" aria-labelledby="course-practice">
              <h2 id="course-practice">{r.sessions.length ? "Continue practice" : "Start practice"}</h2>
              <div className="study-entry-actions">
                {r.sessions[0] ? (
                  <button className="primary" onClick={() => resume(r.sessions[0])}>Resume {r.sessions[0].title}</button>
                ) : firstSet && <button className="primary" onClick={() => study(firstSet)}>Study {firstSet.title}</button>}
                <button onClick={() => onTab("Cards")}>Browse study sets</button>
                <button onClick={() => onTab("Quizzes")}>Explore question types</button>
                {due.length > 0 && <button className="quiet" onClick={() => onTab("More")}>Open due objectives ({due.length})</button>}
              </div>
            </section>
          </div>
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
          <h2>Recent notes</h2>
          {!r.notes.length && <p>No notes yet. <button onClick={capture}>Add a course note</button></p>}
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
                    onTab("Readings");
                    note(n);
                  }}
                >
                  <span className="eyebrow">Note</span>
                  <h3>{n.title}</h3>
                  <p>{noteSummary(n)}</p>
                </button>
              ))}
          </div>
        </>
      )}
      {current === "Readings" && (
        <>
          <div className="row between wrap">
            <h2>Sources</h2>
            <button className="primary" onClick={addReading ?? capture}>Add reading</button>
          </div>
          {!r.sources.length && (
            <p className="muted">Attach a PDF, Markdown file or other document to keep it with this course.</p>
          )}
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
          <div className="row between wrap">
            <h2>
              Notes{" "}
              <span className="muted small">
                {courseNotes.length} · recently edited first
              </span>
            </h2>
            <button onClick={capture}>New course note</button>
          </div>
          {topics.length > 0 && (
            <label>
              Filter notes by topic
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="">All topics</option>
                {topics.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="source-grid">
            {courseNotes.map((n) => (
              <button className="panel" key={n.id} onClick={() => note(n)}>
                <span className="badge">{n.authorship}</span>
                <h3>{n.title}</h3>
                <p>{noteSummary(n)}</p>
              </button>
            ))}
          </div>
          {r.notes.length > 0 && !courseNotes.length && (
            <p className="muted" role="status">
              No notes match this phrase or topic.
            </p>
          )}
        </>
      )}
      {current === "Readings" && (
        <CourseReadingSchedule
          days={course.readingSchedule ?? []}
          courseId={course.id}
          sources={w.sources}
          notes={w.notes}
          read={read}
          openNote={note}
          save={(readingSchedule) => change({
            ...w,
            courses: w.courses.map((entry) => entry.id === course.id ? { ...entry, readingSchedule } : entry),
          })}
        />
      )}
      {current === "Quizzes" && (
        <CoursePractice key={course.id} w={w} course={course} change={recordPractice} read={read} readCitation={readCitation} generate={generatePractice} {...practiceRoute} />
      )}
      {current === "Cards" && (
        <>
          <h2>Study sets</h2>
          {setStudySetLink && (
            <details className="panel">
              <summary>Link existing study sets</summary>
              <div className="row wrap">
                <label>
                  Study set to link
                  <select value={setToLink} onChange={(e) => setSetToLink(e.target.value)}>
                    <option value="">Choose a study set</option>
                    {w.sets.filter((set) => !set.archived && !r.sets.includes(set))
                      .sort((a, b) => a.title.localeCompare(b.title))
                      .map((set) => <option key={set.id} value={set.id}>{set.title}</option>)}
                  </select>
                </label>
                <button disabled={!setToLink} onClick={() => {
                  setStudySetLink(setToLink, true);
                  setSetToLink("");
                }}>Link study set</button>
              </div>
              {!!course.studySetIds?.length && (
                <ul>
                  {course.studySetIds.map((id) => {
                    const set = w.sets.find((entry) => entry.id === id);
                    const title = set?.title ?? "Unavailable set";
                    return (
                      <li key={id}>
                        <span>{title}</span>{" "}
                        <button onClick={() => setStudySetLink(id, false)} aria-label={`Unlink ${title}`}>Unlink</button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </details>
          )}
          <div className="source-grid">
            {r.sets
              .filter((s) => find(s.title))
              .map((s) => (
                <button className="panel" key={s.id} onClick={() => (openSet ?? study)(s)}>
                  <span className="badge">{s.cards.length} cards</span>
                  <h3>{s.title}</h3>
                  <p>{s.description}</p>
                </button>
              ))}
          </div>
          {!r.sets.length && (
            <p className="muted">
              No study sets in this course yet. Link an existing set above, or
              make cards from a course source.
            </p>
          )}
          {!r.sets.length && !filter && (
            <button onClick={() => onTab("Readings")}>
              Open course sources
            </button>
          )}
        </>
      )}
      {current === "Quizzes" && (
        <>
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
                  <span>{c.items.length} reviewed questions{agentCheckedCount(c.items) > 0 && ` · ${agentCheckedCount(c.items)} AI-checked`}</span>
                </button>
              ))}
          </div>
          {!r.collections.length && (
            <p className="muted">
              Create a source-linked question collection from a course source
              to find it here.
            </p>
          )}
        </>
      )}
      {current === "Quizzes" && <details className="panel">
        <summary>Add practice from course materials</summary>
        <p>Save your syllabus or reading under Readings, then select it here.</p>
        <button onClick={capture}>Add course material</button>
        <CourseIntake key={course.id + ":intake"} w={w} course={course} change={change} generate={generateIntake} />
      </details>}
      {current === "More" && lessonFolder && (
        <section className="panel" aria-labelledby="course-lesson-folder">
          <h2 id="course-lesson-folder">Lesson folder</h2>
          <div className="row wrap">
            <label>
              Linked folder on this device
              <select value={lessonFolder.linked} onChange={(e) => lessonFolder.link(e.target.value)}>
                <option value="">No lesson folder linked</option>
                {[...new Set([...lessonFolder.folders, lessonFolder.linked])].filter(Boolean)
                  .map((folder) => <option key={folder} value={folder}>{folder.split(/[\\/]/).filter(Boolean).slice(-2).join(" / ")}</option>)}
              </select>
            </label>
            {lessonFolder.linked && (
              <button className="primary" onClick={() => lessonFolder.open(lessonFolder.linked)}>Open course lessons</button>
            )}
            {!lessonFolder.folders.length && <button onClick={lessonFolder.browse}>Open Lesson reader to add a folder</button>}
          </div>
        </section>
      )}
      {current === "More" && (
        <>
          <div className="course-lessons">{children}</div>
          <details className="panel">
            <summary>Edit course structure</summary>
            <CourseGraphEditor key={course.id} w={w} course={course} change={change} artifact={artifact} read={read} note={note} />
          </details>
          <h2>Saved artifacts</h2>
          {studyFile && <StudyFileList files={(w.studyFiles || []).filter((file) => file.courseId === course.id)} open={studyFile} />}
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
                  act(saveNote(n, undefined), { undo: "separate" });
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
                act(saveNote(next, n))
              }
            />
          ))}
        </>
      )}
      {current === "More" && (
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
