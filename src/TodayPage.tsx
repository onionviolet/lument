import { assignmentKey, type OpenSource } from "./reading-intake";
import type { Course, Note, Session, Workspace } from "./model";
import { readPdfResume } from "./pdf-resume";
import { ReadingProgress } from "./ReadingProgress";
import { classDayLabel, todayOf, type TodayReading } from "./today";
import { useMemo } from "react";
import { scheduledQuestions } from "./weak-spots";

export default function Today({
  w, now: time, enabled, read, openNote, openSchedule, markRead,
  resumeStudy, resumeQuiz, review, reviewQuestions, browse, add,
}: {
  w: Workspace;
  now: number;
  enabled: boolean;
  read: OpenSource;
  openNote: (note: Note) => void;
  openSchedule: (course: Course) => void;
  markRead: (courseId: string, assignmentId: string, done: boolean) => void;
  resumeStudy: (session: Session) => void;
  resumeQuiz: (id: string) => void;
  review: (setId?: string) => void;
  reviewQuestions?: () => void;
  browse: () => void;
  add: () => void;
}) {
  const now = new Date(time);
  const today = todayOf(w, now);
  const schedule = useMemo(() => scheduledQuestions(w), [w]);
  const dueQuestions = schedule.filter((row) => row.due <= time);
  const unfinishedDue = w.assessmentRuns?.some((run) => run.submitted === undefined && run.mode === "practice" && run.collectionId === "quiz:due");
  const questionHeadline = `${dueQuestions.length} ${dueQuestions.length === 1 ? "question" : "questions"} to review today.`;
  const resumable = [
    ...w.sessions.filter((s) => !s.done && s.questions.length).map((session) => ({
      id: session.id,
      title: session.options.filter === "due" && session.setIds.length > 1
        ? "Continue mixed review"
        : `Continue ${session.title}`,
      detail: `${session.mode} · card ${Math.min(session.index + 1, session.questions.length)} of ${session.questions.length}`,
      started: session.started,
      open: () => resumeStudy(session),
    })),
    ...(w.assessmentRuns ?? []).filter((run) => run.submitted === undefined && run.mode === "practice").map((run) => ({
      id: run.id,
      title: `Resume ${run.title}`,
      detail: `Quiz · question ${(run.position ?? 0) + 1} of ${run.items.length}`,
      started: run.started,
      open: () => resumeQuiz(run.id),
    })),
  ].sort((a, b) => b.started - a.started);
  const resumeButton = (entry: typeof resumable[number]) => (
    <li key={entry.id}>
      <button className="quiet" onClick={entry.open} aria-describedby={`resume-${entry.id}`}>{entry.title}</button>
      <small id={`resume-${entry.id}`}>{entry.detail}</small>
    </li>
  );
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
      <li key={course.id + selection.assignmentId} data-done={item.done || undefined}>
        <input
          type="checkbox"
          checked={!!item.done}
          aria-label={`Mark ${item.title} as read`}
          disabled={!enabled}
          onChange={(e) => markRead(course.id, selection.assignmentId, e.target.checked)}
        />
        <div>
          {item.kind === "link" ? (
            <a href={item.target} target="_blank" rel="noreferrer">
              {item.title} ↗
            </a>
          ) : (
            <button
              className="quiet"
              disabled={!enabled || (!revision && !note)}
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
          <p className="today-headline">{dueQuestions.length && !today.dueCount && !today.readings.some((r) => !r.item.done)
            ? questionHeadline : today.headline + (dueQuestions.length ? " " + questionHeadline : "")}</p>
        </div>
        <div className="row wrap">
          <button onClick={browse} disabled={!enabled}>Browse study sets</button>
          <button onClick={add} disabled={!enabled}>Quick capture</button>
        </div>
      </div>
      {enabled && resumable.length > 0 && (
        <section className="panel today-continue" aria-labelledby="today-continue">
          <h2 id="today-continue">Continue studying</h2>
          <ul role="list">{resumable.slice(0, 4).map(resumeButton)}</ul>
          {resumable.length > 4 && (
            <details>
              <summary>More unfinished sessions ({resumable.length - 4})</summary>
              <ul role="list">{resumable.slice(4).map(resumeButton)}</ul>
            </details>
          )}
        </section>
      )}
      <div className="today-grid">
        {scheduled && (
        <section className="panel" aria-labelledby="today-readings">
          <h2 id="today-readings">Today's readings</h2>
          {today.readings.length ? (
            <ul className="today-readings">{today.readings.map(reading)}</ul>
          ) : (
            <p className="muted">No readings are assigned for today.</p>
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
                      disabled={!enabled}
                      onClick={() => review(set.id)}
                    >
                      {set.title}
                    </button>
                    <span className="muted">{count}</span>
                  </li>
                ))}
              </ul>
              <button disabled={!enabled} onClick={() => review()}>
                {today.due.length > 1 ? "Review across sets" : "Review due cards"}
              </button>
            </>
          ) : (
            <p className="muted">
              {today.nextDue
                ? "Next review " + whenDue(today.nextDue, now) + "."
                : "Cards come back here after you study them, when their next review is due."}
            </p>
          )}
          {schedule.length > 0 && <section aria-label="Question review">
            <p className="today-count"><strong>{dueQuestions.length}</strong> {dueQuestions.length === 1 ? "question" : "questions"}</p>
            {unfinishedDue ? <p className="muted">{enabled ? "Continue your unfinished due review in Continue studying." : "Finish your open test before continuing question review."}</p>
              : dueQuestions.length ? <button disabled={!enabled || !reviewQuestions} onClick={reviewQuestions}>Review due questions ({Math.min(10, dueQuestions.length)})</button>
                : <p className="muted">Next question review {whenDue(schedule[0].due, now)}.</p>}
          </section>}
        </section>
        {today.upcoming.length > 0 && (
        <section className="panel" aria-labelledby="today-upcoming">
          <h2 id="today-upcoming">Coming up</h2>
            <ul className="today-upcoming">
              {today.upcoming.map(({ course, day }) => (
                <li key={course.id + day.id}>
                  <button className="quiet" disabled={!enabled} onClick={() => openSchedule(course)}>
                    {classDayLabel(day.date)} · {course.title}
                  </button>
                  <small>
                    {day.topic || `${day.items.length} ${day.items.length === 1 ? "item" : "items"}`}
                  </small>
                </li>
              ))}
            </ul>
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
