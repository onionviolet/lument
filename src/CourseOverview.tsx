import { useMemo, type ReactNode } from "react";
import type { Course, Note, Workspace } from "./model";
import { courseResources, noteSummary } from "./course-workspace";
import { courseNext, type CourseActions } from "./course-next";
import { NextList } from "./NextList";
import { classDayLabel } from "./today";
import { useClock } from "./useCountdown";
import type { OpenSource } from "./reading-intake";

export interface CourseNextProps extends Omit<CourseActions, "openObjectives" | "addReading"> {
  enabled: boolean;
  markRead: (courseId: string, assignmentId: string, done: boolean) => void;
}

/** A course's first page: what to read or practice next, the next classes, then the newest notes. */
export function CourseOverview({ w, course, next, read, note, onTab, capture, addReading, more }: {
  w: Workspace;
  course: Course;
  next: CourseNextProps;
  read: OpenSource;
  note: (n: Note) => void;
  onTab: (tab: string) => void;
  capture: () => void;
  addReading: () => void;
  /** Ways in that only some courses have: a linked lesson folder, a study guide. */
  more?: ReactNode;
}) {
  const time = useClock(60_000);
  const { rows, waiting, upcoming } = courseNext(w, course, { ...next, addReading, openObjectives: () => onTab("More") }, time);
  const notes = useMemo(() => courseResources(w, course).notes.filter((n) => n.body.trim()).sort((a, b) => b.updated - a.updated).slice(0, 4), [w, course]);
  return (
    <div className="course-overview">
      <section className="today-next" aria-labelledby="course-next">
        <h2 id="course-next">{waiting ? "Next up" : "Start here"}</h2>
        <NextList rows={rows} w={w} enabled={next.enabled} read={read} openNote={note} markRead={next.markRead} inCourse />
        {more}
      </section>
      {upcoming.length > 0 && (
        <section aria-labelledby="course-coming">
          <h2 id="course-coming">Coming up</h2>
          <ul className="today-upcoming">
            {upcoming.slice(0, 4).map(({ day }) => (
              <li key={day.id}>
                <button className="quiet" onClick={() => onTab("Readings")}>{classDayLabel(day.date)}</button>
                <small>{day.topic || `${day.items.length} ${day.items.length === 1 ? "item" : "items"}`}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="course-notes">
        <header className="row between"><h2 id="course-notes">Recent notes</h2><button className="quiet small" onClick={capture}>Add a course note</button></header>
        {!notes.length && <p className="muted">No notes yet.</p>}
        <div className="source-grid">
          {notes.map((n) => (
            <button className="panel" key={n.id} onClick={() => { onTab("Readings"); note(n); }}>
              <h3>{n.title}</h3>
              <p>{noteSummary(n)}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
