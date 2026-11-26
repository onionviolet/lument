import type { Workspace } from "./model";
import { runnable, startRun, validateItem, type AssessmentRun, type ChoiceItem } from "./assessment";
import { keepCases, originsOf, place, type RunLine } from "./emt";
import { matchesQuizDiagnostic } from "./QuizDiagnostics";

// Membership comes from the visible historical selection, never from other
// questions sharing a tag. Only saved live versions can form the new run.
export function reviewPracticeItems(w: Workspace, run: AssessmentRun, lines: readonly RunLine[], scope = "all") {
  if (run.submitted === undefined) return [];
  const included = new Set(run.items.map((q) => q.id));
  const selected = new Set(lines.filter((line) => !line.pending && included.has(line.q.id)).map((line) => line.q.id));
  const sources = new Map(w.sources.map((source) => [source.id, source]));
  const current = new Map<string, ReturnType<typeof place>>();
  for (const collection of w.questionCollections || []) for (const q of collection.items) {
    if (!selected.has(q.id) || !runnable(q) || !matchesQuizDiagnostic(q, scope)) continue;
    const source = sources.get(q.source.id), revision = source?.revisions.find((r) => r.id === q.source.revision);
    if (!source || source.missing || !revision?.text.includes(q.source.excerpt) ||
        (q.source.page !== undefined && !revision.extraction?.pages?.some((page) => page.number === q.source.page && page.text.includes(q.source.excerpt)))) continue;
    try { validateItem(q); } catch { continue; }
    current.set(q.id, place(q, collection));
  }
  return keepCases(w, [...selected].flatMap((id) => current.has(id) ? [current.get(id)!] : []));
}

export function startReviewPractice(w: Workspace, run: AssessmentRun, lines: readonly RunLine[], scope = "all", time = Date.now()) {
  const placed = reviewPracticeItems(w, run, lines, scope);
  if (!placed.length) throw new Error("No current reviewed questions are available for these filters.");
  const items: ChoiceItem[] = placed.map((p) => p.q);
  return startRun(w, { id: run.collectionId, title: `${run.title} · Focused practice`, items, updated: time },
    "practice", items, 0, time, { origins: originsOf(placed) });
}
