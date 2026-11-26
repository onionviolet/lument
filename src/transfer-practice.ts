import type { Workspace } from "./model";
import { demand, startRun, validateItem, type ChoiceItem } from "./assessment";
import { coursePractice } from "./course-practice";
import { objectiveLinkState, type ChapterObjective } from "./emt-objectives";
import { originsOf, type Placed } from "./emt";

export interface TransferPractice {
  courseId: string;
  courseTitle: string;
  objectiveId: string;
  objectiveTitle: string;
  items: Placed[];
}

interface IndexedObjective extends TransferPractice {
  objective: ChapterObjective;
  sourceId: string;
  revision: string;
}
const indexes = new WeakMap<Workspace, { seen: Set<string>; byItem: Map<string, IndexedObjective[]> }>();
// Workspace edits are immutable. Build course projections and history once for
// all missed cards in that snapshot, without retaining older workspaces.
function transferIndex(w: Workspace) {
  const existing = indexes.get(w);
  if (existing) return existing;
  const seen = new Set([
    ...(w.assessmentRuns || []).flatMap((run) => run.items.map(demand)),
    ...(w.questionAttempts || []).map((attempt) => demand(attempt.snapshot)),
  ]);
  const currentQuestion = (q: ChoiceItem) => {
    const source = w.sources.find((s) => s.id === q.source.id);
    const revision = source?.revisions.find((r) => r.id === q.source.revision);
    if (!source || source.missing || source.current !== q.source.revision ||
        !revision?.text.includes(q.source.excerpt)) return false;
    try { validateItem(q); return true; } catch { return false; }
  };
  const byItem = new Map<string, IndexedObjective[]>();
  for (const course of w.courses) {
    const included = new Set<string>();
    let units: ReturnType<typeof coursePractice>;
    try { units = coursePractice(w, course); }
    catch {
      // The course screen owns structure repair. Quiz history must still open.
      continue;
    }
    for (const unit of units) for (const objective of unit.objectives) {
      if (included.has(objective.id) ||
          !objective.current || !objective.source || objective.source.missing || !objective.revision ||
          !objective.confirmed.length) continue;
      included.add(objective.id);
      const items = objective.confirmed.filter((p) => currentQuestion(p.q));
      const group: IndexedObjective = { courseId: course.id, courseTitle: course.title,
        objectiveId: objective.id, objectiveTitle: objective.title, items,
        objective: objective.objective, sourceId: objective.source.id, revision: objective.revision.id };
      for (const item of items) byItem.set(item.q.id, [...(byItem.get(item.q.id) || []), group]);
    }
  }
  const index = { seen, byItem };
  indexes.set(w, index);
  return index;
}

// These are other questions with a learner-reviewed objective association, not
// evidence that the questions are equivalent or that transfer has been mastered.
export function transferPractice(w: Workspace, missed: ChoiceItem): TransferPractice[] {
  if (!missed.meta?.objectiveLinks?.length) return [];
  const index = transferIndex(w);
  const missedDemand = demand(missed);
  return (index.byItem.get(missed.id) || []).flatMap((group) => {
    const seed = group.items.find((p) => p.q.id === missed.id)!;
    if (demand(seed.q) !== missedDemand ||
        objectiveLinkState(seed, group.objective, group.sourceId, group.revision) !== "current" ||
        objectiveLinkState({ ...seed, q: missed }, group.objective, group.sourceId, group.revision) !== "current") return [];
    const unique = new Set<string>();
    const items = group.items.filter((p) => {
      const fingerprint = demand(p.q);
      if (p.q.id === missed.id || fingerprint === missedDemand || index.seen.has(fingerprint) || unique.has(fingerprint)) return false;
      unique.add(fingerprint);
      return true;
    });
    return items.length ? [{ courseId: group.courseId, courseTitle: group.courseTitle,
      objectiveId: group.objectiveId, objectiveTitle: group.objectiveTitle, items }] : [];
  });
}

// Recompute at activation so an older result cannot start stale or retired items.
export function startTransferPractice(w: Workspace, missed: ChoiceItem, courseId: string, objectiveId: string, time = Date.now()): Workspace {
  const group = transferPractice(w, missed).find((g) => g.courseId === courseId && g.objectiveId === objectiveId);
  if (!group) throw new Error("No unseen questions remain with this current reviewed objective link.");
  const [variant] = group.items;
  const items = [variant.q];
  return startRun(w, { id: `course-practice:${group.courseId}`, title: `${group.courseTitle} · Transfer practice · ${group.objectiveTitle}`, items, updated: time },
    "practice", items, 0, time, { origins: originsOf([variant]) });
}
