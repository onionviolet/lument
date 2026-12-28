import { BookOpenText, Layers, ListChecks, NotebookText, Plus, Target } from "lucide-react";
import type { Course, Session, Workspace } from "./model";
import type { StudyGuide } from "./guide";
import type { NextRow } from "./NextList";
import { readingKey } from "./NextList";
import { courseResources } from "./course-workspace";
import { objectiveReview } from "./engine";
import { guideReturns } from "./guide-progress";
import { todayOf } from "./today";
import { isStudyAid } from "./reading-schedule";

export interface CourseActions {
  resumeStudy: (s: Session) => void;
  resumeQuiz: (runId: string) => void;
  read: (sourceId: string) => void;
  practice: (setId: string) => void;
  review: (setId: string) => void;
  openGuide: (guide: StudyGuide, block?: string) => void;
  openObjectives: () => void;
  addReading: () => void;
}
const many = (n: number, one: string) => `${n} ${n === 1 ? one : one + "s"}`;

/** What to read or practice next in one course: what you left open, what is due, then the next class. With none of
 *  those, a reading and a set you haven't touched yet. `waiting` counts the rows that are there for a reason of their own. */
export function courseNext(w: Workspace, course: Course, act: CourseActions, time = Date.now()) {
  const r = courseResources(w, course), now = new Date(time), today = todayOf({ ...w, courses: [course], sets: r.sets }, now);
  const collections = new Set(r.collections.map((c) => c.id)), rows: NextRow[] = [];
  const open = [
    ...r.sessions.filter((s) => s.questions.length).map((s) => ({ key: s.id, icon: Layers, label: `Continue ${s.title}`,
      detail: `${s.mode} · card ${Math.min(s.index + 1, s.questions.length)} of ${s.questions.length}`, started: s.started, run: () => act.resumeStudy(s) })),
    ...(w.assessmentRuns ?? []).filter((run) => run.submitted === undefined && run.mode === "practice" &&
      (run.collectionId === `course-practice:${course.id}` || collections.has(run.collectionId))).map((run) => ({ key: run.id, icon: ListChecks, label: `Resume ${run.title}`,
      detail: `Quiz · question ${(run.position ?? 0) + 1} of ${run.items.length}`, started: run.started, run: () => act.resumeQuiz(run.id) })),
  ].sort((a, b) => b.started - a.started);
  for (const { started: _, ...row } of open) rows.push({ kind: "continue", ...row });
  for (const x of today.readings) if (!x.item.done) rows.push({ key: "read:" + readingKey(x), kind: "read", reading: x });
  for (const { set, count } of today.due) rows.push({ key: "due:" + set.id, kind: "review", icon: Layers, label: `Review ${set.title}`, detail: `${many(count, "card")} due`, run: () => act.review(set.id) });
  for (const g of guideReturns(w, time)) if (g.guide.courseId === course.id) rows.push({ key: "guide:" + g.guide.id, kind: "review", icon: NotebookText,
    label: `Retry ${many(g.missed, "missed item")} in ${g.title}`, detail: "Study guide · last missed " + new Date(g.last).toLocaleDateString(), run: () => act.openGuide(g.guide, g.firstMissed) });
  // An objective nobody has practiced isn't due. The Structure page still lists every one.
  const objectives = course.objectives.filter((o) => (objectiveReview(w.evidence, o.id)?.reviewDue || Infinity) <= time);
  if (objectives.length) rows.push({ key: "objectives", kind: "review", icon: Target, label: `Go over ${many(objectives.length, "due objective")}`, detail: objectives.slice(0, 3).map((o) => o.title).join(", "), run: act.openObjectives });
  const next = today.upcoming[0]?.day;
  for (const item of next?.items ?? []) if (!item.done && !isStudyAid(item)) {
    const reading = { course, day: next!, item, overdue: false, later: true };
    rows.push({ key: "read:" + readingKey(reading), kind: "read", reading });
  }
  const waiting = rows.length;
  if (!waiting) {
    const noted = new Set(w.notes.map((n) => n.sourceId)), done = new Set(w.sessions.flatMap((s) => s.setIds));
    const source = r.sources.find((s) => !noted.has(s.id)) ?? r.sources[0], sets = r.sets.filter((s) => s.cards.length), set = sets.find((s) => !done.has(s.id)) ?? sets[0];
    if (source) rows.push({ key: "start-reading", kind: "continue", icon: BookOpenText, label: `Read ${source.title}`, detail: noted.has(source.id) ? "You have notes on this one" : "No notes on it yet", run: () => act.read(source.id) });
    if (set) rows.push({ key: "start-set", kind: "continue", icon: Layers, label: `Practice ${set.title}`, detail: many(set.cards.length, "card"), run: () => act.practice(set.id) });
    if (!source) rows.push({ key: "start-add", kind: "continue", icon: Plus, label: "Add a reading", detail: "A PDF, a page or pasted text", run: act.addReading });
  }
  return { rows, waiting, upcoming: today.upcoming };
}
