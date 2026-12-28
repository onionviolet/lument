import { useState, type ReactNode } from "react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import type { Note, Workspace } from "./model";
import { assignmentKey, readingStart, type OpenSource } from "./reading-intake";
import { readPdfResume } from "./pdf-resume";
import { ReadingProgress } from "./ReadingProgress";
import { courseCode } from "./course-index";
import { classDayLabel, type TodayReading } from "./today";

// The list of what to do next, on Today and at the top of a course. Each row says why it is there; the first is the
// suggested start, and the whole row is the button.
export type NextRow =
  | { key: string; kind: "continue" | "review"; icon: LucideIcon; label: string; detail: string; run?: () => void; question?: boolean }
  | { key: string; kind: "read"; reading: TodayReading };
export const readingKey = (r: TodayReading) => r.course.id + assignmentKey(r.day, r.item);
const LIMIT = 5;
const go: ReactNode = <i className="today-go" aria-hidden><ArrowRight size={16} /></i>;

interface Reads {
  w: Workspace;
  enabled: boolean;
  read: OpenSource;
  openNote: (note: Note) => void;
  markRead: (courseId: string, assignmentId: string, done: boolean) => void;
  /** Inside a course its own name says nothing new. */
  inCourse?: boolean;
}

export function NextList({ rows, ...reads }: Reads & { rows: NextRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const { enabled } = reads, shown = expanded ? rows : rows.slice(0, LIMIT);
  return (
    <>
      <ol className="today-next-list" role="list">
        {shown.map((entry, i) => entry.kind === "read" ? <ReadingRow key={entry.key} reading={entry.reading} first={i === 0} {...reads} /> : (
          <li key={entry.key} aria-label={entry.question ? "Question review" : undefined}>
            <entry.icon size={16} aria-hidden />
            <div>
              <button className={i === 0 ? "primary" : "quiet"} disabled={!enabled || !entry.run} onClick={entry.run}
                aria-describedby={`next-${entry.key}`}>{entry.label}</button>
              <small id={`next-${entry.key}`}>{entry.detail}</small>
            </div>
            {i === 0 && go}
          </li>
        ))}
      </ol>
      {rows.length > LIMIT && (
        <button className="quiet small" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
          {expanded ? "Show fewer" : `Show ${rows.length - LIMIT} more`}
        </button>
      )}
    </>
  );
}

export function ReadingRow({ reading: r, first = false, w, enabled, read, openNote, markRead, inCourse }: Reads & { reading: TodayReading; first?: boolean }) {
  const { item, course, day } = r;
  const selection = { courseId: course.id, assignmentId: assignmentKey(day, item) };
  const source = item.kind === "source" ? w.sources.find((s) => s.id === item.target) : undefined;
  const note = item.kind === "note" ? w.notes.find((n) => n.id === item.target) : undefined;
  const revision = source?.revisions.find((rev) => rev.id === (item.revision ?? source.current));
  const pages = revision?.extraction?.pages?.length;
  const resume = source && revision && pages ? readPdfResume(course.id, source.id, revision.id, pages, selection.assignmentId) : undefined;
  const detail = [
    inCourse ? "" : courseCode(course),
    r.later ? "for " + classDayLabel(day.date) : r.overdue ? "from " + classDayLabel(day.date) : item.done ? "read" : "due today",
    item.scope,
    resume && !item.done ? "resume at p. " + resume.page : "",
  ].filter(Boolean).join(" · ");
  return (
    <li data-done={item.done || undefined} className="today-reading">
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
            Read {item.title} ↗
          </a>
        ) : (
          <button
            className={first ? "primary" : "quiet"}
            disabled={!enabled || (!revision && !note)}
            onClick={() => {
              if (source && revision) read(source.id, revision.id, resume?.page ?? readingStart(item, pages ?? 0), selection);
              if (note) openNote(note);
            }}
          >
            Read {item.title}
          </button>
        )}
        <small>{detail}</small>
        {source && !item.done && (
          <ReadingProgress scope={item.scope} pages={pages} resume={resume?.page} />
        )}
      </div>
      {first && go}
    </li>
  );
}
