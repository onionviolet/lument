import type { Course, Workspace } from "./model";
import { readCourseGraph } from "./course-graph";
import { courseResources } from "./course-workspace";
import { objectiveCandidates, objectiveLinkState, type ChapterObjective } from "./emt-objectives";
import { pool } from "./emt";

// Project existing structure and assessment records; this never writes, derives
// mastery, or treats a shared source/word match as a reviewed association.
export function coursePractice(w: Workspace, course: Course) {
  const { graph } = readCourseGraph(w, course, true);
  const resources = courseResources(w, course);
  const sourceIds = new Set(resources.sources.map((s) => s.id));
  const objectiveIds = new Set([...course.objectives.map((o) => o.id), ...(graph.objectives || []).map((o) => o.id)]);
  const items = pool(w).filter((p) => sourceIds.has(p.q.source.id) || (!!p.q.objectiveId && objectiveIds.has(p.q.objectiveId)) || (p.q.meta?.objectiveLinks || []).some((l) => objectiveIds.has(l.objectiveId) && sourceIds.has(l.sourceId)));
  const all = [
    ...course.objectives.map((o) => ({ id: o.id, title: o.title, sourceId: o.sourceId, sourceRevision: undefined as string | undefined })),
    ...(graph.objectives || []).map((o) => {
      const note = w.notes.find((n) => n.id === o.noteId);
      return { id: o.id, title: o.title, sourceId: o.sourceId || note?.sourceId, sourceRevision: o.sourceRevision || note?.sourceRevision };
    }),
  ];
  return graph.units.map((unit) => ({ ...unit, objectives: unit.objectiveIds.flatMap((id) => {
    const o = all.find((x) => x.id === id); if (!o) return [];
    const source = w.sources.find((s) => s.id === o.sourceId);
    const revision = source?.revisions.find((r) => r.id === (o.sourceRevision || source.current));
    const current = !!source && !!revision && source.current === revision.id;
    const objective: ChapterObjective = { id: o.id, kind: "knowledge", text: o.title };
    const linked = source && revision ? items.filter((p) => objectiveLinkState(p, objective, source.id, revision.id) !== "none") : [];
    const confirmed = current && source && revision ? linked.filter((p) => objectiveLinkState(p, objective, source.id, revision.id) === "current") : [];
    const direct = items.filter((p) => p.q.objectiveId === o.id);
    const suggested = [...direct, ...objectiveCandidates(objective, items)].filter((p, i, a) => a.findIndex((x) => x.q.id === p.q.id) === i && !linked.some((x) => x.q.id === p.q.id));
    return [{ ...o, objective, source, revision, current, linked, confirmed, suggested, available: items }];
  }) }));
}

// A course glossary is opt-in: concise learner-authored cards tagged glossary,
// bound to the current revision of a source belonging to this course.
export function courseGlossary(w: Workspace, course: Course) {
  const { sources, sets } = courseResources(w, course);
  const entries = sets.flatMap((set) => set.cards.flatMap((card) => {
    const source = sources.find((s) => s.id === card.sourceId);
    if (card.authorship !== "learner" || !/(?:^|[\s,])glossary(?:$|[\s,])/i.test(card.tags) ||
      !source || !card.sourceRevision || card.sourceRevision !== source.current ||
      !card.term.trim() || card.term.length > 60 || !card.definition.trim() || card.definition.length > 300 || /[\r\n]/.test(card.term)) return [];
    return [{ term: card.term.trim(), definition: card.definition.trim(), sourceId: source.id,
      sourceTitle: source.title, revision: card.sourceRevision, page: card.sourcePage }];
  }));
  // Conflicting course-specific meanings are not resolved by arbitrary set order.
  return entries.filter((entry, i, all) => {
    const same = all.filter((x) => x.term.toLowerCase() === entry.term.toLowerCase());
    return same.every((x) => x.definition === entry.definition) && all.findIndex((x) => x.term.toLowerCase() === entry.term.toLowerCase()) === i;
  });
}

// A course run can resume from the global quiz hub. Keep its own glossary,
// and never fall back to medical terms if the originating course was removed.
export function practiceRunGlossary(w: Workspace, collectionId: string) {
  const prefix = "course-practice:";
  if (!collectionId.startsWith(prefix)) return undefined;
  const course = w.courses.find((c) => c.id === collectionId.slice(prefix.length));
  return course ? courseGlossary(w, course) : [];
}
