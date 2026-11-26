import type { Workspace } from "./model";
import type { AssessmentRun, ChoiceItem } from "./assessment";
export const ANNOTATION_PAGE_SIZE = 20;
type Annotation = { kind: "Note" | "Highlight" | "Underline"; text: string };
export interface QuizAnnotationMatch { runId: string; title: string; submitted: number; itemId: string; question: number; prompt: string; annotations: Annotation[]; annotationCount: number }
// Invoked only by the expanded historical annotation finder. It reads learner
// annotations and frozen stems, never response keys, options or live questions.
export function findQuizAnnotations(w: Workspace, query = "", page = 0) {
  const search = query.trim().toLocaleLowerCase();
  type Candidate = { run: AssessmentRun; item: ChoiceItem; question: number; annotations: Annotation[] };
  const requestedPage = Number.isInteger(page) && page > 0 ? page : 0;
  const start = requestedPage * ANNOTATION_PAGE_SIZE;
  const selected: Candidate[] = [], tail: Candidate[] = [];
  let total = 0;
  const runs = (w.assessmentRuns || []).filter(run => Number.isFinite(run.submitted) && (run.mode === "practice" || run.mode === "test"))
    .sort((a, b) => b.submitted! - a.submitted!);
  for (const run of runs) {
    const annotated = new Map<string, Annotation[]>();
    const add = (id: string, kind: Annotation["kind"], text: string) => {
      if (!text.trim()) return;
      const entries = annotated.get(id) || [];
      entries.push({ kind, text }); annotated.set(id, entries);
    };
    for (const [id, text] of Object.entries(run.notes || {})) add(id, "Note", text);
    for (const [field, kind] of [["highlights", "Highlight"], ["underlines", "Underline"]] as const)
      for (const [id, quotes] of Object.entries(run[field] || {})) for (const quote of quotes) add(id, kind, quote);
    if (!annotated.size) continue;
    const candidates = new Map([...annotated].map(([id, entries]) => [id, entries.filter(entry => !search || entry.text.toLocaleLowerCase().includes(search))] as const).filter(([, entries]) => entries.length));
    if (!candidates.size) continue;
    run.items.forEach((item, index) => {
      const entries = candidates.get(item.id);
      if (!entries) return;
      const candidate = { run, item, question: index + 1, annotations: entries };
      if (total >= start && total < start + ANNOTATION_PAGE_SIZE) selected.push(candidate);
      tail.push(candidate);
      if (tail.length > ANNOTATION_PAGE_SIZE) tail.shift();
      total++;
    });
  }
  const lastPage = Math.max(0, Math.ceil(total / ANNOTATION_PAGE_SIZE) - 1);
  const currentPage = Math.min(requestedPage, lastPage);
  const first = currentPage * ANNOTATION_PAGE_SIZE;
  const candidates = requestedPage <= lastPage ? selected : tail.slice(-(total - first));
  const matches: QuizAnnotationMatch[] = candidates.map(({ run, item, question, annotations }) => ({
    runId: run.id, title: run.title, submitted: run.submitted!, itemId: item.id, question,
    prompt: item.prompt.slice(0, 180), annotations: annotations.slice(0, 3).map(entry => ({ ...entry, text: entry.text.slice(0, 240) })), annotationCount: annotations.length,
  }));
  return { total, first, matches };
}
