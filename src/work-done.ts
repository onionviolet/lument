import type { Workspace } from "./model";
import type { StudyGuide } from "./guide";
import { questionActivityBounds, questionActivity } from "./question-activity";

// What you did, day by day, for the top of Progress. Only things with your own answer or words in them count: a session
// opened and left alone, a guide only read and an AI draft are not work done. Read-only, nothing here is stored.
export type DoneTarget =
  | { kind: "cards"; sessionId: string }
  | { kind: "quiz"; runId: string }
  | { kind: "guide"; guide: StudyGuide }
  | { kind: "notes"; noteId: string }
  | { kind: "board"; boardId: string }
  | { kind: "course"; courseId: string };
export interface DoneItem { key: string; title: string; detail: string; time: number; at: DoneTarget }
export interface DoneDay { start: number; items: DoneItem[] }
export interface WorkDone { days: DoneDay[]; week: { cards: number; questions: number; notes: number; days: number } }

const many = (n: number, one: string) => `${n} ${n === 1 ? one : one + "s"}`;
export const DONE_DAYS = 30;

export function workDone(w: Workspace, now = Date.now()): WorkDone {
  const { start: from, end } = questionActivityBounds(DONE_DAYS, now), week = questionActivityBounds(7, now).start!;
  const dayOf = (time: number) => new Date(time).setHours(0, 0, 0, 0), inside = (time: number) => time >= from! && time < end;
  const items = new Map<string, DoneItem>(), totals = { cards: 0, questions: 0, notes: 0 }, active = new Set<number>();
  const add = (item: DoneItem) => { items.set(item.key, item); };
  const count = (kind: keyof typeof totals, time: number, n = 1) => { if (time >= week && time < end) { totals[kind] += n; if (n) active.add(dayOf(time)); } };

  // One row per session and day: a set picked up again the next morning is that morning's work too. A test left
  // unfinished keeps its answers to itself.
  for (const s of w.sessions) {
    const days = new Map<number, { n: number; right: number; time: number }>();
    for (const a of s.attempts) if (inside(a.time)) {
      const day = dayOf(a.time), x = days.get(day) ?? { n: 0, right: 0, time: 0 };
      x.n++; x.time = Math.max(x.time, a.time);
      if (a.correct || a.override || (a.correct === null && a.response === "known")) x.right++;
      days.set(day, x); count("cards", a.time);
    }
    for (const [day, x] of days) add({ key: `cards:${s.id}:${day}`, title: s.title, time: x.time, at: { kind: "cards", sessionId: s.id },
      detail: [s.mode, s.mode === "Test" && !s.done ? "in progress" : `${x.right} of ${many(x.n, "answer")} right`].join(" · ") });
  }
  const quizzes = questionActivity(w, DONE_DAYS, now);
  for (const run of quizzes.recentRuns) if (run.scored || run.pendingRubric) add({ key: "quiz:" + run.id, title: run.title, time: run.time, at: { kind: "quiz", runId: run.id },
    detail: ["Quiz", run.scored ? `${run.correct} of ${many(run.scored, "answer")} right` : "", run.pendingRubric ? `${many(run.pendingRubric, "answer")} to mark` : ""].filter(Boolean).join(" · ") });
  const recent = questionActivity(w, 7, now);
  totals.questions += recent.scored;
  for (const x of recent.intervals) if (x.scored) active.add(dayOf(x.start));

  const guides = new Map<string, { guide: StudyGuide; title: string; items: Set<string>; time: number }>();
  for (const a of w.guideAttempts ?? []) {
    const guide = w.guides?.find((g) => g.id === a.guideId);
    if (!guide || !inside(a.time)) continue;
    const key = `guide:${guide.id}:${dayOf(a.time)}`, x = guides.get(key) ?? { guide, title: guide.revisions.find((r) => r.id === guide.current)?.sheet.title ?? "Study guide", items: new Set<string>(), time: 0 };
    x.items.add(a.itemId); x.time = Math.max(x.time, a.time); guides.set(key, x); count("questions", a.time);
  }
  for (const [key, x] of guides) add({ key, title: x.title, time: x.time, at: { kind: "guide", guide: x.guide }, detail: `Study guide · ${many(x.items.size, "item")} answered` });

  // Answers to a course's own objectives.
  const objectives = new Map<string, { title: string; courseId: string; n: number; time: number }>();
  for (const e of w.evidence) {
    const course = inside(e.time) && w.courses.find((c) => c.id === e.courseId);
    if (!course) continue;
    const key = `course:${course.id}:${dayOf(e.time)}`, x = objectives.get(key) ?? { title: course.title, courseId: course.id, n: 0, time: 0 };
    x.n++; x.time = Math.max(x.time, e.time); objectives.set(key, x); count("questions", e.time);
  }
  for (const [key, x] of objectives) add({ key, title: x.title, time: x.time, at: { kind: "course", courseId: x.courseId }, detail: `Course objectives · ${many(x.n, "answer")}` });

  // Notes are gathered by the reading they came from, so marking up a chapter is one row and not twenty.
  const notes = new Map<string, { title: string; written: number; marked: number; time: number; noteId: string }>();
  for (const n of w.notes) {
    if (n.authorship !== "learner" || !inside(n.created)) continue;
    const source = n.sourceId ? w.sources.find((s) => s.id === n.sourceId) : undefined;
    const key = `notes:${source?.id ?? n.id}:${dayOf(n.created)}`, x = notes.get(key) ?? { title: source?.title ?? n.title, written: 0, marked: 0, time: 0, noteId: n.id };
    if (n.body.trim() || !n.excerpt) x.written++; else x.marked++;
    if (n.created >= x.time) { x.time = n.created; x.noteId = n.id; }
    notes.set(key, x); count("notes", n.created);
  }
  for (const [key, x] of notes) add({ key, title: x.title, time: x.time, at: { kind: "notes", noteId: x.noteId },
    detail: [x.written ? many(x.written, "note") + " written" : "", x.marked ? many(x.marked, "highlight") : ""].filter(Boolean).join(" · ") });

  for (const b of w.boards ?? []) if (!b.gone) {
    // The newest stamp on the board is the last change anyone made to it.
    const time = Math.max(b.made, ...[b.at, ...b.cards.map((c) => c.at)].flatMap((at) => Object.values(at).map((s) => Number(s.slice(0, 13)))).filter(Number.isFinite));
    if (b.cards.length && inside(time)) add({ key: "board:" + b.id, title: b.title || "Untitled board", time, at: { kind: "board", boardId: b.id }, detail: "Board · last changed" });
  }

  const days = new Map<number, DoneItem[]>();
  for (const item of [...items.values()].sort((a, b) => b.time - a.time)) { const day = dayOf(item.time); days.set(day, [...(days.get(day) ?? []), item]); }
  return { days: [...days].map(([start, list]) => ({ start, items: list })), week: { ...totals, days: active.size } };
}

/** "38 card answers, 12 quiz answers and 4 notes on 5 days in the last week.", or nothing for a quiet week. */
export function weekLine({ week }: WorkDone) {
  const parts = [week.cards && many(week.cards, "card answer"), week.questions && many(week.questions, "quiz answer"), week.notes && many(week.notes, "note")].filter(Boolean) as string[];
  if (!parts.length) return "";
  return `${parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0]} on ${many(week.days, "day")} in the last week.`;
}
