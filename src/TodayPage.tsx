import { openReviews } from "./lesson-recall";
import { toHash } from "./routes";
import { fileStudyResume } from "./rehearsal/course-file";
import { assignmentKey, readingStart, type OpenSource } from "./reading-intake";
import type { Navigation } from "./course-workspace";
import type { Course, Note, Session, Workspace } from "./model";
import { readPdfResume } from "./pdf-resume";
import { ReadingProgress } from "./ReadingProgress";
import { classDayLabel, todayOf, type TodayReading } from "./today";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight, BookOpenText, Layers, ListChecks, NotebookText, Plus, type LucideIcon } from "lucide-react";
import { courseCode, courseIndex } from "./course-index";
import { scheduledQuestions } from "./weak-spots";
import { guideReturns } from "./guide-progress";
import { planSessions, skippedProfiles } from "./session-planner";
import type { StudyGuide } from "./guide";
import { BoardTiles } from "./board/Tiles";
import { HOME_MIXED_COUNT, HOME_MIXED_ID, matchingPractice } from "./quiz-practice";

export default function Today({
  w, now: time, enabled, read, openNote, openSchedule, markRead,
  resumeStudy, resumeQuiz, review, reviewQuestions, browse, add, openGuide, rehearse, editProfile, folderNotices, openFolderCourse,
  resumeLesson, openLibrary, openPracticeQuestions, startMixedQuestions, openFileStudy, openBoard, practice,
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
  resumeLesson?: { title: string; open: () => void };
  openLibrary: () => void;
  openPracticeQuestions: () => void;
  startMixedQuestions: () => void;
  browse: () => void;
  add: () => void;
  /** Opens a study guide at one item. */
  openGuide?: (guide: StudyGuide, block?: string) => void;
  /** Opens Practice › Questions with this exam profile chosen. */
  rehearse?: (profileId: string) => void;
  openFileStudy?: () => void;
  /** Opens a study board by id, the page that starts one, or the last one used. */
  openBoard?: (where?: string) => void;
  /** Opens Practice › Questions with this exam profile chosen and its editor open. */
  editProfile?: (profileId: string) => void;
  /** Starts on a set at once. */
  practice?: (setId: string) => void;
  /** Courses with new files in a linked folder. Shown as one count line. */
  folderNotices?: { course: Course; count: number }[];
  openFolderCourse?: (course: Course) => void;
}) {
  const fileResume = useMemo(() => fileStudyResume(w.fileCourses), [w.fileCourses]);
  const now = new Date(time);
  const today = todayOf(w, now);
  const schedule = useMemo(() => scheduledQuestions(w), [w]);
  const dueQuestions = schedule.filter((row) => row.due <= time);
  const unfinishedDue = w.assessmentRuns?.some((run) => run.submitted === undefined && run.mode === "practice" && run.collectionId === "quiz:due");
  const questionHeadline = `${dueQuestions.length} ${dueQuestions.length === 1 ? "question" : "questions"} to review today.`;
  const mixedRun = w.assessmentRuns?.find((run) =>
    run.collectionId === HOME_MIXED_ID && run.mode === "practice" && run.submitted === undefined);
  const mixedCount = useMemo(() => mixedRun?.items.length ?? Math.min(HOME_MIXED_COUNT, matchingPractice(w, {}).length), [w, mixedRun]);
  const resumable = [
    ...w.sessions.filter((s) => !s.done && s.questions.length).map((session) => ({
      id: session.id,
      title: session.options.filter === "due" && session.setIds.length > 1
        ? "Continue mixed review"
        : `Continue ${session.title}`,
      icon: Layers,
      detail: `${session.mode} · card ${Math.min(session.index + 1, session.questions.length)} of ${session.questions.length}`,
      started: session.started,
      open: () => resumeStudy(session),
    })),
    ...(w.assessmentRuns ?? []).filter((run) => run.submitted === undefined && run.mode === "practice" && run.id !== mixedRun?.id).map((run) => ({
      id: run.id,
      title: `Resume ${run.title}`,
      icon: ListChecks,
      detail: `Quiz · question ${(run.position ?? 0) + 1} of ${run.items.length}`,
      started: run.started,
      open: () => resumeQuiz(run.id),
    })),
  ].sort((a, b) => b.started - a.started);
  const hasDueCards = today.due.length > 0;
  const index = useMemo(() => hasDueCards ? courseIndex(w) : undefined, [hasDueCards, w.courses, w.sets, w.sources, w.notes]);
  const [expanded, setExpanded] = useState(false);
  // One ranked list: unfinished work first, then today's readings, then due
  // review. Each row says why it is here; the first is the suggested start.
  const rows: Row[] = [
    ...(resumeLesson ? [{ key: "lesson", kind: "continue" as const, icon: BookOpenText, label: "Resume lesson", detail: resumeLesson.title, run: resumeLesson.open }] : []),
    ...(fileResume && openFileStudy ? [{ key: "file", kind: "continue" as const, icon: BookOpenText, label: "Resume file study", detail: [fileResume.title, fileResume.place].filter(Boolean).join(" · "), run: openFileStudy }] : []),
    ...resumable.map((entry) => ({
      key: entry.id, kind: "continue" as const, icon: entry.icon, label: entry.title, detail: entry.detail, run: entry.open,
    })),
    ...today.readings.filter((r) => !r.item.done).map((r) => ({ key: "read:" + readingKey(r), kind: "read" as const, reading: r })),
  ];
  if (today.due.length) {
    const sets = today.due;
    const codes = [...new Set(sets.map(({ set }) => index?.ofSet.get(set.id)).filter(Boolean).map((c) => courseCode(c!)))];
    rows.push(sets.length > 1 ? {
      key: "due-cards", kind: "review" as const, icon: Layers, label: "Review across sets",
      detail: `${today.dueCount} due ${today.dueCount === 1 ? "card" : "cards"} in ${sets.length} sets${codes.length ? " · " + codes.join(", ") : ""}`,
      run: () => review(),
    } : {
      key: "due-cards", kind: "review" as const, icon: Layers, label: "Review due cards",
      detail: `${sets[0].count} due ${sets[0].count === 1 ? "card" : "cards"} · ${sets[0].set.title}${codes.length && !sets[0].set.title.startsWith(codes[0]) ? " · " + codes[0] : ""}`,
      run: () => review(sets[0].set.id),
    });
  }
  if (dueQuestions.length && !unfinishedDue) rows.push({
    key: "due-questions", kind: "review" as const, icon: ListChecks, label: `Review due questions (${Math.min(10, dueQuestions.length)})`,
    detail: "Oldest first",
    run: reviewQuestions, question: true,
  });
  const returns = useMemo(() => guideReturns(w, time), [w, time]);
  const plans = useMemo(() => planSessions(w, time).slice(0, 3), [w, time]);
  const skipped = useMemo(() => skippedProfiles(w, time), [w, time]);
  for (const g of returns) rows.push({
    key: "guide:" + g.guide.id, kind: "review" as const, icon: NotebookText,
    label: `Retry ${g.missed} missed ${g.missed === 1 ? "item" : "items"} in ${g.title}`,
    detail: `Study guide${g.courseTitle ? " · " + g.courseTitle : ""} · last missed ${new Date(g.last).toLocaleDateString()}`,
    run: openGuide && (() => openGuide(g.guide, g.firstMissed)),
  });
  const doneReadings = today.readings.filter((r) => r.item.done);
  // With nothing waiting, something from the library is still one press away.
  const queued = rows.length;
  if (!queued) {
    const place = (at: Navigation) => () => { location.hash = toHash(at); };
    const noted = new Set(w.notes.map((n) => n.sourceId)), done = new Set(w.sessions.flatMap((x) => x.setIds));
    const first = <T,>(list: T[], fresh: (x: T) => boolean) => list.find(fresh) ?? list[0];
    const source = first(w.sources, (x) => !noted.has(x.id)), set = first(w.sets.filter((x) => !x.archived && x.cards.length), (x) => !done.has(x.id));
    if (source) rows.push({ key: "start-reading", kind: "continue", icon: BookOpenText, label: `Read ${source.title}`, detail: "From your library", run: place({ page: "sources", sourceId: source.id }) });
    if (set) rows.push({ key: "start-set", kind: "continue", icon: Layers, label: `Practice ${set.title}`, detail: `${set.cards.length} ${set.cards.length === 1 ? "card" : "cards"}`, run: practice ? () => practice(set.id) : place({ page: "set", selected: set.id }) });
    rows.push({ key: "start-add", kind: "continue", icon: Plus, label: "Add something to study", detail: "Paste a reading, bring in a file or write cards", run: add });
  }
  const LIMIT = 5;
  const shown = expanded ? rows : rows.slice(0, LIMIT);
  function row(entry: Row, i: number) {
    if (entry.kind === "read") return reading(entry.reading, i === 0);
    return (
      <li key={entry.key} aria-label={entry.question ? "Question review" : undefined}>
        <entry.icon size={16} aria-hidden />
        <div>
          <button className={i === 0 ? "primary" : "quiet"} disabled={!enabled || !entry.run} onClick={entry.run}
            aria-describedby={`next-${entry.key}`}>{entry.label}</button>
          <small id={`next-${entry.key}`}>{entry.detail}</small>
        </div>
        {i === 0 && go}
      </li>
    );
  }
  function reading(r: TodayReading, first = false) {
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
      courseCode(course),
      r.overdue ? "from " + classDayLabel(r.day.date) : item.done ? "read" : "due today",
      item.scope,
      resume && !item.done ? "resume at p. " + resume.page : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <li key={course.id + selection.assignmentId} data-done={item.done || undefined} className="today-reading">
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
  const nextCard = today.nextDue ? "Next card review " + whenDue(today.nextDue, now) + "." : "";
  const nextQuestion = schedule.length && !dueQuestions.length ? "Next question review " + whenDue(schedule[0].due, now) + "." : "";
  return (
    <div className="today">
      <div className="page-top">
        <span className="eyebrow">
          {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        </span>
        <h1>Today</h1>
        {(today.dueCount > 0 || dueQuestions.length > 0 || today.readings.some((r) => !r.item.done)) && (
          <p className="today-headline">{dueQuestions.length && !today.dueCount && !today.readings.some((r) => !r.item.done)
            ? questionHeadline : today.headline + (dueQuestions.length ? " " + questionHeadline : "")}</p>
        )}
      </div>
      {openReviews(w, time).map(({ file, entry, revision }) => (
        <section className="panel" key={file.id + entry.id}>
          <h2>{entry.kind === "word" ? "Recall the missing word" : entry.due ? "Check yesterday's prediction" : "Finish your prediction"}</h2>
          <button disabled={!enabled} onClick={() => {
            location.hash = toHash({ page: "sources", courseId: file.courseId, studyFileId: file.id, studyFileRevisionId: revision.id });
          }}>Return to {revision.name}</button>
        </section>
      ))}
      <section className="today-next" aria-labelledby="today-next">
        <h2 id="today-next">{queued ? "Next up" : "Start here"}</h2>
        {!queued && <p className="muted">
          {["Nothing is due now.", nextCard, nextQuestion].filter(Boolean).join(" ")}
        </p>}
        <ol className="today-next-list" role="list">{shown.map(row)}</ol>
        {rows.length > LIMIT && (
          <button className="quiet small" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
            {expanded ? "Show fewer" : `Show ${rows.length - LIMIT} more`}
          </button>
        )}
        {doneReadings.length > 0 && (
          <details className="today-done">
            <summary>Read today ({doneReadings.length})</summary>
            <ul className="today-next-list" role="list">{doneReadings.map((r) => reading(r))}</ul>
          </details>
        )}
      </section>
      {openBoard && <BoardTiles w={w} enabled={enabled} open={openBoard} />}
      <section className="today-more" aria-labelledby="today-more">
        <h2 id="today-more">Pick for yourself</h2>
        <div className="row wrap">
          {mixedCount > 0 && <button disabled={!enabled} onClick={startMixedQuestions}>
            {mixedRun ? "Resume mixed practice" : `Start mixed practice (${mixedCount})`}
          </button>}
          <button disabled={!enabled} onClick={openLibrary}>Browse library</button>
          <button disabled={!enabled} onClick={browse}>Browse study sets</button>
          <button disabled={!enabled} onClick={openPracticeQuestions}>Browse question practice</button>
          {openFileStudy && !fileResume && <button disabled={!enabled} onClick={openFileStudy}>Start file study</button>}
          <button disabled={!enabled} onClick={add}>Quick capture</button>
        </div>
        {mixedCount === 0 && <p className="muted small">Add reviewed questions to start a mixed set.</p>}
      </section>
      {folderNotices && folderNotices.length > 0 && (
        <p className="today-folder muted small" role="status">
          {folderNotices.reduce((n, item) => n + item.count, 0)} new files in linked folders.{" "}
          {folderNotices.map(({ course, count }) => (
            <button key={course.id} className="quiet small" disabled={!enabled} onClick={() => openFolderCourse?.(course)}>
              Review {count} in {course.title}
            </button>
          ))}
        </p>
      )}
      {(plans.length > 0 || skipped.length > 0) && (
        <section className="today-plans" aria-labelledby="today-plans">
          <h2 id="today-plans">Before your exams</h2>
          {plans.length > 0 && <p className="muted small">Suggestions from your exam profiles, soonest exam first. Each says why it is here.</p>}
          {plans.length > 0 && <ul className="today-next-list" role="list">
            {plans.map((p) => {
              const guide = p.firstGuideMiss && w.guides?.find((g) => g.id === p.firstGuideMiss!.guideId);
              return (
                <li key={p.profile.id}>
                  <div>
                    <strong>{p.profile.title}{p.courseTitle ? ` · ${p.courseTitle}` : ""}</strong>
                    <small>{p.why}</small>
                  </div>
                  <div className="row wrap">
                    {rehearse && (p.missed > 0 || p.unseen > 0) && (
                      <button className="quiet small" disabled={!enabled} onClick={() => rehearse(p.profile.id)}>Rehearse {p.profile.title}</button>
                    )}
                    {openGuide && guide && (
                      <button className="quiet small" disabled={!enabled} onClick={() => openGuide(guide, p.firstGuideMiss!.block)}>Open guide misses</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>}
          {skipped.length > 0 && (
            <ul className="today-plans-skipped muted small" role="list" aria-label="Saved exams without a suggestion">
              {skipped.map((s) => (
                <li key={s.profile.id}>
                  <span>{s.reason}</span>
                  {s.canEdit && editProfile && (
                    <button className="quiet small" disabled={!enabled} onClick={() => editProfile(s.profile.id)}
                      aria-label={`Edit profile ${s.profile.title}`}>Edit profile</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {today.upcoming.length > 0 && (
        <section className="today-upcoming-panel" aria-labelledby="today-upcoming">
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
  );
}

/** Marks the row to start with. The whole row is the button. */
const go: ReactNode = <i className="today-go" aria-hidden><ArrowRight size={16} /></i>;
type Row =
  | { key: string; kind: "continue" | "review"; icon: LucideIcon; label: string; detail: string; run?: () => void; question?: boolean }
  | { key: string; kind: "read"; reading: TodayReading };
const readingKey = (r: TodayReading) => r.course.id + assignmentKey(r.day, r.item);

// "later today at 4:05 PM", "tomorrow", "Tue, Nov 24".
function whenDue(due: number, now: Date) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const at = new Date(due);
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  if (days <= 0) return "later today at " + at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "tomorrow";
  return at.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
