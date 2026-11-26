import type { Workspace } from "./model";
import type { AssessmentRun } from "./assessment";
import { runLines } from "./emt";
export function unmarkedQuizAnswers(w: Workspace, run: AssessmentRun) {
  if (run.mode !== "test" || run.submitted === undefined) return { count: 0, itemId: undefined };
  const pending = runLines(w, run).filter(line => line.pending);
  return { count: pending.length, itemId: pending[0]?.q.id };
}
// Called only from expanded saved history. Ordinary title search never grades
// every result; only the optional pending filter inspects submitted test rubrics.
export function completedQuizHistory(w: Workspace, query: string, awaitingMarkOnly = false) {
  const search = query.trim().toLocaleLowerCase();
  return (w.assessmentRuns || []).filter(run => run.submitted !== undefined && run.title.toLocaleLowerCase().includes(search) &&
    (!awaitingMarkOnly || unmarkedQuizAnswers(w, run).count > 0)).sort((a, b) => b.submitted! - a.submitted!);
}
