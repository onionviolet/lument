import { assignmentKey, type OpenSource } from "./reading-intake";
import type { Course, Note, Session, Workspace } from "./model";
import { defaults } from "./model";
import { createSession } from "./engine";
import { readPdfResume } from "./pdf-resume";
import { ReadingProgress } from "./ReadingProgress";
import { classDayLabel, todayOf, type TodayReading } from "./today";

// The top of the home page: what is assigned and due today, across courses.
// The deck picker follows it on the same page.
export default function Today({
  w,
  change,
  start,
  read,
  openNote,
  openSchedule,
  add,
  manage,
}: {
  w: Workspace;
  change: (w: Workspace) => void;
  start: (s: Session) => void;
  read: OpenSource;
  openNote: (note: Note) => void;
  openSchedule: (course: Course) => void;
  add: () => void;
  manage: () => void;
}) {
  const now = new Date();
  const today = todayOf(w, now);
  function mark(r: TodayReading, done: boolean) {
    change({
      ...w,
      courses: w.courses.map((c) =>
        c.id !== r.course.id
          ? c
          : {
              ...c,
              readingSchedule: (c.readingSchedule ?? []).map((day) =>
                day.id !== r.day.id
                  ? day
                  : {
                      ...day,
                      items: day.items.map((item, at) =>
                        at === r.index ? { ...item, done } : item,
                      ),
                    },
              ),
            },
      ),
    });
  }
  function reading(r: TodayReading) {
    const { item, course, day } = r;
    const selection = { courseId: course.id, assignmentId: assignmentKey(day, item) };
    const source =
      item.kind === "source" ? w.sources.find((s) => s.id === item.target) : undefined;
    const note = item.kind === "note" ? w.notes.find((n) => n.id === item.target) : undefined;
    const revision = source?.revisions.find((rev) => rev.id === (item.revision ?? source.current));
    const pages = revision?.extraction
      ?.pages?.length;
    const resume =
      source && revision && pages ? readPdfResume(course.id, source.id, revision.id, pages, selection.assignmentId) : undefined;
    const detail = [
      course.title,
      r.overdue ? "from " + classDayLabel(r.day.date) : "",
      item.scope,
      resume && !item.done ? "resume at p. " + resume.page : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <li key={course.id + r.day.id + r.index} data-done={item.done || undefined}>
        <input
          type="checkbox"
          checked={!!item.done}
          aria-label={`Mark ${item.title} as read`}
          onChange={(e) => mark(r, e.target.checked)}
        />
        <div>
          {item.kind === "link" ? (
            <a href={item.target} target="_blank" rel="noreferrer">
              {item.title} ↗
            </a>
          ) : (
            <button
              className="quiet"
              disabled={!revision && !note}
              onClick={() => {
                if (source && revision) read(source.id, revision.id, resume?.page ?? item.page, selection);
                if (note) openNote(note);
              }}
            >
              {item.title}
            </button>
          )}
          <small>{detail}</small>
          {source && !item.done && (
            <ReadingProgress scope={item.scope} pages={pages} resume={resume?.page} />
          )}
        </div>
      </li>
    );
  }
  const scheduled = w.courses.some((c) => c.readingSchedule?.length);
  return (
    <div className="today">
      <div className="page-top row between wrap">
        <div>
          <span className="eyebrow">
            {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </span>
          <h1>Today</h1>
          <p className="today-headline">{today.headline}</p>
        </div>
        <div className="row wrap">
          <button onClick={add}>Add material</button>
          <button onClick={manage}>Manage questions & drafts</button>
        </div>
      </div>
      <div className="today-grid">
        {(scheduled || today.readings.length > 0) && (
        <section className="panel" aria-labelledby="today-readings">
          <h2 id="today-readings">Today's readings</h2>
          {today.readings.length ? (
            <ul className="today-readings">{today.readings.map(reading)}</ul>
          ) : (
            <p className="muted">
              {scheduled
                ? "No readings are assigned for today."
                : "Add class dates to a course's reading schedule and they show up here."}
            </p>
          )}
        </section>
        )}
        <section className="panel" aria-labelledby="today-due">
          <h2 id="today-due">Due to review</h2>
          <p className="today-count">
            <strong>{today.dueCount}</strong> {today.dueCount === 1 ? "card" : "cards"}
          </p>
          {today.due.length ? (
            <>
              <ul className="today-due">
                {today.due.slice(0, 4).map(({ set, count }) => (
                  <li key={set.id}>
                    <button
                      className="quiet"
                      onClick={() =>
                        start(
                          createSession(w, [set.id], "Learn", {
                            ...defaults,
                            filter: "due",
                            count: Math.min(count, 20),
                          }),
                        )
                      }
                    >
                      {set.title}
                    </button>
                    <span className="muted">{count}</span>
                  </li>
                ))}
              </ul>
              <button
                onClick={() =>
                  start(
                    createSession(w, today.due.map((d) => d.set.id), "Learn", {
                      ...defaults,
                      filter: "due",
                      count: Math.min(today.dueCount, 20),
                    }),
                  )
                }
              >
                Start mixed review
              </button>
            </>
          ) : (
            <p className="muted">
              {today.nextDue
                ? "Next review " + whenDue(today.nextDue, now) + "."
                : "Cards come back here after you study them, when their next review is due."}
            </p>
          )}
        </section>
        {today.upcoming.length > 0 && (
        <section className="panel" aria-labelledby="today-upcoming">
          <h2 id="today-upcoming">Coming up</h2>
          {today.upcoming.length ? (
            <ul className="today-upcoming">
              {today.upcoming.map(({ course, day }) => (
                <li key={course.id + day.id}>
                  <button className="quiet" onClick={() => openSchedule(course)}>
                    {classDayLabel(day.date)} · {course.title}
                  </button>
                  <small>
                    {day.topic || `${day.items.length} ${day.items.length === 1 ? "item" : "items"}`}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No later class days are scheduled.</p>
          )}
        </section>
        )}
      </div>
      {!scheduled && !today.readings.length && (
        <p className="muted small today-hint">
          Readings and class days appear here once a course has a reading schedule.
        </p>
      )}
    </div>
  );
}

// "later today at 4:05 PM", "tomorrow", "Tue, Nov 24".
function whenDue(due: number, now: Date) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const at = new Date(due);
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  if (days <= 0) return "later today at " + at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "tomorrow";
  return at.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
