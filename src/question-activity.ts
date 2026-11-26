import type { Workspace } from "./model";
import { rubricPending, type AssessmentRun, type ChoiceAttempt } from "./assessment";
import { MARKED } from "./formats";

export type QuestionActivityPeriod = 7 | 30 | "all";
export const RECENT_QUESTION_RUNS = 20;
export interface QuestionRunActivity {
  id: string;
  title: string;
  mode: AssessmentRun["mode"];
  started: number;
  submitted?: number;
  time: number;
  scored: number;
  correct: number;
  distinctQuestions: number;
  pendingRubric: number;
  assisted: number;
  unknownIndependence: number;
  inProgress: boolean;
}
export interface ActivityInterval {
  start: number;
  end: number;
  scored: number;
  correct: number;
}
export interface QuestionActivity {
  period: QuestionActivityPeriod;
  start: number | null;
  end: number;
  scored: number;
  correct: number;
  distinctQuestions: number;
  sessions: number;
  pendingRubric: number;
  assisted: number;
  unknownIndependence: number;
  recentRuns: QuestionRunActivity[];
  intervals: ActivityInterval[];
}

// Calendar days use this device's timezone, including short/long DST days.
export function questionActivityBounds(period: QuestionActivityPeriod, now = Date.now()) {
  if (period !== 7 && period !== 30 && period !== "all") throw new Error("Choose 7 days, 30 days or all time.");
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) throw new Error("Activity needs a valid current date.");
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  const start = new Date(end);
  if (period !== "all") start.setDate(start.getDate() - period);
  return { start: period === "all" ? null : start.getTime(), end: end.getTime() };
}

// Count checked learning events, not abilities. Run snapshots retain retired or
// deleted questions. Never inspect or report an unfinished test's responses.
export function questionActivity(w: Workspace, period: QuestionActivityPeriod = 7, now = Date.now()): QuestionActivity {
  const bounds = questionActivityBounds(period, now);
  const intervals: ActivityInterval[] = [];
  if (bounds.start !== null) {
    const cursor = new Date(bounds.start);
    const days = period === 30 ? 5 : 1;
    while (cursor.getTime() < bounds.end) {
      const start = cursor.getTime();
      cursor.setDate(cursor.getDate() + days);
      intervals.push({ start, end: cursor.getTime(), scored: 0, correct: 0 });
    }
  }
  const inWindow = (time: number) => Number.isFinite(time) && (bounds.start === null || time >= bounds.start) && time < bounds.end;
  type Entry = { run: AssessmentRun; ids: Set<string>; items: Map<string, AssessmentRun["items"][number]>; settled: Set<string>; questions: Set<string>; row: QuestionRunActivity; included: boolean };
  const runs = new Map<string, Entry>();
  for (const run of w.assessmentRuns || []) {
    if (!Number.isFinite(run.started) || (run.mode !== "practice" && run.mode !== "test") ||
        (run.submitted !== undefined && !Number.isFinite(run.submitted)) || (run.mode === "test" && run.submitted === undefined)) continue;
    const included = run.submitted !== undefined && inWindow(run.submitted);
    runs.set(run.id, { run, ids: new Set(run.attemptIds), items: new Map(run.items.map((q) => [q.id, q])), settled: new Set(), questions: new Set(), included,
      row: { id: run.id, title: run.title, mode: run.mode, started: run.started, ...(run.submitted !== undefined ? { submitted: run.submitted } : {}),
        time: included ? run.submitted! : -Infinity, scored: 0, correct: 0, distinctQuestions: 0, pendingRubric: 0, assisted: 0, unknownIndependence: 0, inProgress: run.submitted === undefined } });
  }
  const counted = new Set<string>();
  const questions = new Set<string>();
  for (const attempt of w.questionAttempts || []) {
    const entry = runs.get(attempt.runId);
    if (!entry || !attempt.id || counted.has(attempt.id) || !entry.ids.has(attempt.id) || attempt.collectionId !== entry.run.collectionId || !Array.isArray(attempt.response) || !attempt.response.every((text) => typeof text === "string") ||
        !Number.isFinite(attempt.time) || attempt.time < entry.run.started || typeof attempt.correct !== "boolean" ||
        !["none", "assisted", "revealed", "unknown"].includes(attempt.assistance)) continue;
    const item = entry.items.get(attempt.snapshot?.id);
    if (!item || !settledAttempt(item, attempt) || (entry.run.mode === "test" && (attempt.time < entry.run.submitted! || entry.settled.has(item.id)))) continue;
    counted.add(attempt.id);
    entry.settled.add(item.id);
    if (!inWindow(attempt.time)) continue;
    entry.included = true;
    entry.row.time = Math.max(entry.row.time, attempt.time);
    const interval = intervals.find(bucket => attempt.time < bucket.end);
    if (interval) {
      interval.scored++;
      if (attempt.correct) interval.correct++;
    }
    entry.row.scored++;
    if (attempt.correct) entry.row.correct++;
    if (attempt.assistance === "assisted" || attempt.assistance === "revealed") entry.row.assisted++;
    if (attempt.assistance === "unknown") entry.row.unknownIndependence++;
    entry.questions.add(item.id);
    questions.add(item.id);
  }
  const recentRuns: QuestionRunActivity[] = [];
  let scored = 0, correct = 0, pendingRubric = 0, assisted = 0, unknownIndependence = 0, sessions = 0;
  for (const entry of runs.values()) {
    if (!entry.included) continue;
    const { row, run } = entry;
    row.distinctQuestions = entry.questions.size;
    for (const item of entry.items.values()) if (rubricPending(run, item, entry.settled.has(item.id))) row.pendingRubric++;
    scored += row.scored;
    correct += row.correct;
    pendingRubric += row.pendingRubric;
    assisted += row.assisted;
    unknownIndependence += row.unknownIndependence;
    sessions++;
    // Keep only a bounded recent list, so aggregate work stays linear in the
    // history size rather than sorting all past sessions on every render.
    const at = recentRuns.findIndex((other) => row.time > other.time || (row.time === other.time && row.id.localeCompare(other.id) < 0));
    if (at >= 0) recentRuns.splice(at, 0, row);
    else if (recentRuns.length < RECENT_QUESTION_RUNS) recentRuns.push(row);
    if (recentRuns.length > RECENT_QUESTION_RUNS) recentRuns.pop();
  }
  return { period, ...bounds, scored, correct, distinctQuestions: questions.size, sessions, pendingRubric, assisted, unknownIndependence, recentRuns, intervals };
}

function settledAttempt(item: AssessmentRun["items"][number], attempt: ChoiceAttempt) {
  // An explicit written response waits for the learner's rubric mark. An empty
  // submitted response is an ordinary scored miss, just as submitRun records it.
  return item.format !== "short-answer" || !attempt.response[0]?.trim() || attempt.response[1] === MARKED;
}
