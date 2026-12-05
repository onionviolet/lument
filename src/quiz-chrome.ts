import type { Page, Workspace } from "./model";

// A quiz that is being taken (not setup, not results) owns the whole page, so
// the Practice tabs are hidden until the learner leaves or submits.
export function quizInProgress(w: Workspace, page: Page, runId: string | undefined): boolean {
  if (page !== "quiz" || !runId) return false;
  const run = w.assessmentRuns?.find((r) => r.id === runId);
  return !!run && run.submitted === undefined;
}
