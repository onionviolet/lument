import type { Course, Workspace } from "./model";
import { activeTest, demand, startRun, validateItem } from "./assessment";
import { indexedQuestionReview, practiceRecord } from "./quiz-history";
import { coursePractice } from "./course-practice";
import { keepCases, originsOf, type Placed } from "./emt";

export const OBJECTIVE_PRACTICE_BATCH = 3;
export interface ObjectivePracticePlan {
  items: Placed[];
  objectiveIds: string[];
  objectiveTitles: string[];
  reason: string;
  count: number;
  resumeRunId?: string;
}
type Candidate = { p: Placed; tier: number; due: number };

// Recommend a bounded sitting from explicit reviewed links. Correctness and the
// existing local schedule guide selection; no objective mastery is inferred.
export function objectivePracticePlan(w: Workspace, course: Course, now = Date.now(), units?: ReturnType<typeof coursePractice>): ObjectivePracticePlan {
  const empty = (reason: string): ObjectivePracticePlan => ({ items: [], objectiveIds: [], objectiveTitles: [], reason, count: 0 });
  const unfinished = (w.assessmentRuns || []).find((r) => r.collectionId === `course-practice:${course.id}` && r.mode === "practice" && r.submitted === undefined);
  if (unfinished) return { ...empty("Continue your unfinished course practice before starting another batch."), count: unfinished.items.length, resumeRunId: unfinished.id };
  const seenObjectives = new Set<string>();
  const groups: { id: string; title: string; candidates: Candidate[] }[] = [];
  const completed = new Set((w.assessmentRuns || []).filter((r) => r.submitted !== undefined).map((r) => r.id));
  for (const unit of units ?? coursePractice(w, course)) for (const objective of unit.objectives) {
    if (seenObjectives.has(objective.id)) continue;
    seenObjectives.add(objective.id);
    if (!objective.current || !objective.source || objective.source.missing || !objective.revision) continue;
    const candidates: Candidate[] = [];
    for (const p of objective.confirmed) {
      const source = w.sources.find((s) => s.id === p.q.source.id);
      const revision = source?.revisions.find((r) => r.id === p.q.source.revision);
      if (!source || source.missing || source.current !== p.q.source.revision || !revision?.text.includes(p.q.source.excerpt)) continue;
      try { validateItem(p.q); } catch { continue; }
      const record = practiceRecord(w, p.q);
      if (!record.attempts) { candidates.push({ p, tier: 1, due: 0 }); continue; }
      const review = indexedQuestionReview(w, p.q, now);
      if (review.isDue) candidates.push({ p, tier: 0, due: review.due });
      else if (record.lastCorrect === false && record.lastRunId && completed.has(record.lastRunId)) candidates.push({ p, tier: 2, due: review.due });
    }
    candidates.sort((a, b) => a.tier - b.tier || (a.tier === 0 ? a.due - b.due : 0));
    const seenQuestions = new Set<string>();
    const unique = candidates.filter(({ p }) => {
      const key = demand(p.q);
      if (seenQuestions.has(key)) return false;
      seenQuestions.add(key);
      return true;
    });
    if (unique.length) groups.push({ id: objective.id, title: objective.title, candidates: unique });
  }
  groups.sort((a, b) => a.candidates[0].tier - b.candidates[0].tier ||
    (a.candidates[0].tier === 0 ? a.candidates[0].due - b.candidates[0].due : 0));
  const selected = groups[0];
  if (!selected) return empty("No current reviewed questions need a new batch. Review links or choose an objective manually.");
  const batch = selected.candidates.slice(0, OBJECTIVE_PRACTICE_BATCH);
  const due = batch.filter((c) => c.tier === 0).length;
  const unseen = batch.filter((c) => c.tier === 1).length;
  const missed = batch.filter((c) => c.tier === 2).length;
  const reasons = [due ? `${due} scheduled review${due === 1 ? "" : "s"} due` : "", unseen ? `${unseen} current question${unseen === 1 ? "" : "s"} not tried yet` : "",
    missed ? `${missed} latest miss${missed === 1 ? "" : "es"} available for an optional retry before the next scheduled review` : ""].filter(Boolean);
  const items = keepCases(w, batch.map((c) => c.p));
  return { items, objectiveIds: [selected.id], objectiveTitles: [selected.title], reason: reasons.join("; ") + ".", count: items.length };
}

export function startObjectivePracticePlan(w: Workspace, course: Course, now = Date.now()): Workspace {
  if (activeTest(w)) throw new Error("Resume and submit the existing test first.");
  const plan = objectivePracticePlan(w, course, now);
  if (plan.resumeRunId) throw new Error("Resume your unfinished course practice first.");
  if (!plan.count) throw new Error(plan.reason);
  const items = plan.items.map((p) => p.q);
  return startRun(w, { id: `course-practice:${course.id}`, title: `${course.title} · ${plan.objectiveTitles.join(", ")}`, items, updated: now },
    "practice", items, 0, now, { origins: originsOf(plan.items) });
}
