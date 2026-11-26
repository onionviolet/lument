import type { Workspace } from "./model";
import { demand, type AssessmentRun } from "./assessment";
import { quizRunLookup } from "./emt";
import { savedQuizObjectives } from "./QuizDiagnostics";

export function practiceNext(w: Workspace, run: AssessmentRun, position: number) {
  if (run.mode !== "practice" || run.submitted !== undefined || run.nav === "forward") return;
  const current = run.items[position];
  if (!current || current.case) return;
  const attempts = quizRunLookup(w, run.id).attempts;
  const attempt = attempts?.get(current.id);
  if (!attempt || (attempt.correct && attempt.assistance !== "none")) return;
  const objectives = savedQuizObjectives(current).filter(group => group.id.startsWith("objective:"));
  if (!objectives.length) return;
  const currentIds = new Set(objectives.map(group => group.id));
  const started = new Set(run.events.map(event => event.itemId));
  for (const item of run.items) {
    if (attempts?.has(item.id) || run.responses[item.id]?.some(text => text.trim())) started.add(item.id);
  }
  const used = new Set(run.items.filter(item => started.has(item.id)).map(demand));
  for (let index = position + 1; index < run.items.length; index++) {
    const item = run.items[index];
    // Keep case blocks in the ordinary sequence, including intervening cases.
    if (item.case) return;
    if (started.has(item.id) || used.has(demand(item))) continue;
    const nextObjectives = savedQuizObjectives(item).filter(group => group.id.startsWith("objective:"));
    const objective = attempt.correct
      ? !nextObjectives.some(group => currentIds.has(group.id)) && nextObjectives[0]
      : nextObjectives.find(group => currentIds.has(group.id));
    if (!objective) continue;
    // Normal Next already reaches this question. Keep one navigation action.
    if (index === position + 1) return;
    return { position: index, objective: objective.label, reason: attempt.correct
      ? "After an independent correct answer, try a different objective."
      : "After this miss, try the same reviewed objective again." };
  }
}

export default function PracticeNext({ w, run, position, go }: {
  w: Workspace; run: AssessmentRun; position: number; go: (position: number) => void;
}) {
  const next = practiceNext(w, run, position);
  if (!next) return null;
  return <section className="practice-next" aria-label="Optional practice next step">
    <h4>{next.objective}</h4>
    <p>{next.reason}</p>
    <button type="button" onClick={() => go(next.position)}>Try question {next.position + 1} on this objective</button>
    <p className="muted small">Skipped questions stay in Questions in this run.</p>
  </section>;
}
