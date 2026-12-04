import { useMemo } from "react";
import type { Workspace } from "./model";
import type { Built } from "./emt";
import { buildDueQuestions, buildMissed, missedQuestions, scheduledQuestions } from "./weak-spots";
import { buildLearnerPractice, matchingPractice } from "./quiz-practice";

export const START_SIZE = 10;

export type QuizStart = {
  id: "missed" | "due" | "new" | "mixed";
  label: string;
  // What the start runs, in one line. Shown under the label.
  detail: string;
  // The button text names the action and how many questions it runs.
  action: string;
  count: number;
  // Why it cannot run yet, and what the learner can do instead.
  empty?: string;
  build?: () => Built;
  kind: string;
  title: string;
};

// Four ready-made practice runs over reviewed questions, so a learner can start
// without a form. Each count comes from the same rule the run uses, and the due
// count is the one Today shows (both read scheduledQuestions).
export function quizStarts(w: Workspace, now = Date.now()): QuizStart[] {
  const missed = missedQuestions(w, now).length;
  const schedule = scheduledQuestions(w);
  const due = schedule.filter((row) => row.due <= now).length;
  const fresh = matchingPractice(w, { history: "new" }).length;
  const total = matchingPractice(w, {}).length;
  const n = (k: number) => Math.min(START_SIZE, k);
  const plural = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;
  return [
    {
      id: "missed", label: "Missed last time", kind: "missed", title: "Missed questions",
      count: n(missed),
      detail: missed
        ? `${plural(missed, "question")} you missed last time, newest first. Chosen from your own attempts, not an ability estimate.`
        : "Questions you miss in a practice run or test will appear here.",
      action: `Practice missed questions (${n(missed)})`,
      empty: missed ? undefined : "Nothing missed yet.",
      build: missed ? () => buildMissed(w, n(missed), now) : undefined,
    },
    {
      id: "due", label: "Due today", kind: "due", title: "Due review",
      count: n(due),
      detail: due
        ? `${plural(due, "question")} due for review, oldest first.`
        : schedule.length
          ? `Next question review is due ${new Date(schedule[0].due).toLocaleString()}.`
          : "Questions you answer come back here when their review is due.",
      action: `Review due questions (${n(due)})`,
      empty: due ? undefined : "Nothing due now.",
      build: due ? () => buildDueQuestions(w, n(due), now) : undefined,
    },
    {
      id: "new", label: "Something new", kind: "learner", title: "New questions",
      count: n(fresh),
      detail: fresh
        ? `${plural(fresh, "reviewed question")} you have not tried yet, in random order.`
        : total ? "You have tried every reviewed question. Missed and due runs bring them back." : "No reviewed questions yet.",
      action: `Start new questions (${n(fresh)})`,
      empty: fresh ? undefined : "Nothing new to try.",
      build: fresh ? () => buildLearnerPractice(w, { history: "new" }, n(fresh)) : undefined,
    },
    {
      id: "mixed", label: `Mixed ${START_SIZE}`, kind: "learner", title: "Mixed practice",
      count: n(total),
      detail: total
        ? `${plural(n(total), "question")} drawn at random from all ${plural(total, "reviewed question")}.`
        : "No reviewed questions yet.",
      action: `Start mixed practice (${n(total)})`,
      empty: total ? undefined : "No reviewed questions yet.",
      build: total ? () => buildLearnerPractice(w, { history: "any" }, n(total)) : undefined,
    },
  ];
}

export default function QuizStarts({
  w, now, blocked, unfinishedDue, continueDue, launch, openQuestions, browseSets,
}: {
  w: Workspace;
  now: number;
  blocked: boolean;
  unfinishedDue?: string;
  continueDue: (id: string) => void;
  launch: (start: QuizStart) => void;
  openQuestions: () => void;
  browseSets: () => void;
}) {
  const starts = useMemo(() => quizStarts(w, now), [w, now]);
  const ready = starts.find((s) => s.id === "mixed")!.count > 0;
  if (!ready)
    return (
      <section className="panel" aria-label="Start practice">
        <h2>No reviewed questions yet</h2>
        <p>Quizzes run reviewed questions only. Practice a study set now, or create questions from a saved source and review their keys.</p>
        <div className="row wrap">
          <button className="primary" onClick={browseSets}>Practice study sets</button>
          <button onClick={openQuestions}>Create questions from material</button>
        </div>
      </section>
    );
  const first = starts.find((s) => s.build || (s.id === "due" && unfinishedDue));
  return (
    <section className="quiz-starts" aria-label="Start practice">
      <h2>Start practice</h2>
      <div className="quiz-start-grid">
        {starts.map((s) => {
          const resume = s.id === "due" && unfinishedDue;
          return (
            <section key={s.id} className="panel quiz-start" aria-label={s.id === "missed" ? "Missed questions" : s.label}>
              <h3>{s.label}</h3>
              <p className="muted">{resume ? "Your unfinished due review is saved." : s.detail}</p>
              {resume ? (
                <button className={first === s ? "primary" : ""} disabled={blocked} onClick={() => continueDue(unfinishedDue)}>Continue scheduled review</button>
              ) : s.build ? (
                <button className={first === s ? "primary" : ""} disabled={blocked} onClick={() => launch(s)}>{s.action}</button>
              ) : (
                <p className="small">{s.empty}</p>
              )}
            </section>
          );
        })}
      </div>
      {blocked && <p className="muted small">Submit the open test before starting another run.</p>}
    </section>
  );
}
