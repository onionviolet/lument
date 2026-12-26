import { asTyped, type ChoiceItem } from "./assessment";
import type { Workspace } from "./model";
import { answerLines } from "./SubmittedAnswer";
import { matchingQuestionAttempts } from "./quiz-history";

export interface LastMiss { time: number; lines: string[]; note?: { text: string; time: number } }

// What the learner answered the last time they missed this question, and the newest note they wrote on it before
// the answer on screen. Shown when this answer is a miss or the one just before it was; a question that stays right
// needs no reminder. Read from the saved runs: nothing is copied onto the question or into a new record.
// Equal times use stored order, as in earlierChoices.
export function lastMiss(w: Workspace, item: ChoiceItem, attemptId?: string): LastMiss | undefined {
  const history = matchingQuestionAttempts(w, item), at = history.findIndex((a) => a.id === attemptId);
  if (!attemptId || at < 0) return;
  const now = history[at];
  const before = history.map((a, i) => ({ a, i }))
    .filter(({ a, i }) => a.time < now.time || (a.time === now.time && i < at))
    .sort((x, y) => y.a.time - x.a.time || y.i - x.i).map(({ a }) => a);
  if (!before.length || (now.correct && before[0].correct)) return;
  const miss = before.find((a) => !a.correct);
  if (!miss) return;
  const runOf = (id: string) => id === now.runId ? undefined : w.assessmentRuns?.find((r) => r.id === id);
  let note: LastMiss["note"];
  for (const a of before) {
    const text = runOf(a.runId)?.notes?.[item.id];
    if (text?.trim()) { note = { text, time: a.time }; break; }
  }
  const lines = answerLines(miss.snapshot, asTyped(runOf(miss.runId), miss)).filter((line) => line.trim());
  return lines.length || note ? { time: miss.time, lines, ...(note ? { note } : {}) } : undefined;
}
