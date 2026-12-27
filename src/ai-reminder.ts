import { courseResources, readNavigation } from "./course-workspace";
import { readCourseGraph } from "./course-graph";
import { policyId } from "./guide";
import type { ContextItem, Course, Workspace } from "./model";

/**
 * Which courses the learner marked "AI help: Not allowed", for the reminder in Learning studio.
 * It is a note to the learner. It stops nothing, here or in connected assistants.
 *
 * Scoping rule: membership comes from the canonical `courseResources` (notes filed in the
 * course, schedule, objectives and course-graph material, with their sources, sets and
 * artifacts). A context item belongs to a course when
 *  - it is that course (kind "course"), one of its objectives, or an attempt whose evidence names it;
 *  - it is a course resource, an attached guide review, a saved study file source,
 *    or material derived from one of those sources.
 * An item can belong to several courses. The reminder shows when any selected item belongs
 * to a course whose saved policy (coursePolicies, id = course id) says "not-allowed".
 * A guide with no course keeps its own setting (`guide:<id>`), which covers its attached review.
 * Course resources are cached per workspace object.
 */
type Scope = { notes: Set<string>; sources: Set<string>; sets: Set<string>; objectives: Set<string> };
const scopes = new WeakMap<Workspace, Map<string, Scope>>();
function scopeOf(w: Workspace, course: Course): Scope {
  let byCourse = scopes.get(w);
  if (!byCourse) scopes.set(w, (byCourse = new Map()));
  let hit = byCourse.get(course.id);
  if (!hit) {
    const r = courseResources(w, course);
    byCourse.set(
      course.id,
      (hit = {
        notes: new Set(r.notes.map((n) => n.id)),
        sources: new Set(r.sources.map((x) => x.id)),
        sets: new Set(r.sets.map((x) => x.id)),
        objectives: new Set(course.objectives.map((o) => o.id)),
      }),
    );
    for (const guide of w.guides ?? [])
      if (guide.courseId === course.id && guide.sourceId) hit.sources.add(guide.sourceId);
    for (const file of w.studyFiles ?? []) {
      if (file.courseId !== course.id) continue;
      hit.sources.add("study-file-source:" + file.id);
      for (const revision of file.revisions)
        if (revision.citation) hit.sources.add(revision.citation.sourceId);
    }
    try {
      for (const objective of readCourseGraph(w, course, true).graph.objectives ?? [])
        hit.objectives.add(objective.id);
    } catch {
      // Legacy course links still apply when the graph needs repair.
    }
  }
  return hit;
}
function inCourse(w: Workspace, c: Course, item: ContextItem): boolean {
  if (item.kind === "course") return c.id === item.id;
  if (item.kind === "attempt") {
    if (w.evidence.some((e) => e.id === item.id && e.courseId === c.id)) return true;
    const session = w.sessions.find((s) => s.attempts.some((a) => a.id === item.id));
    if (session?.setIds.some((id) => inCourse(w, c, { kind: "card", id, title: "", text: "" }))) return true;
  }
  const s = scopeOf(w, c);
  if (item.kind === "objective" && s.objectives.has(item.id)) return true;
  if (item.kind === "note" && s.notes.has(item.id)) return true;
  if (item.kind === "card" && (s.sets.has(item.id) || c.studySetIds?.includes(item.id) ||
      c.objectives.some((o) => o.setId === item.id) ||
      w.sets.find((set) => set.id === item.id)?.cards.some((card) => card.sourceId && s.sources.has(card.sourceId)))) return true;
  const sourceId = item.kind === "source" ? item.id : item.sourceId;
  return !!sourceId && s.sources.has(sourceId);
}
export function courseIdsOf(w: Workspace, item: ContextItem): string[] {
  return w.courses.filter((c) => inCourse(w, c, item)).map((c) => c.id);
}

/** Courses, and guides with no course, behind the selected items that the learner marked as not allowing AI help. */
export function coursesNotedNoAI(w: Workspace, items: readonly ContextItem[]): { id: string; title: string }[] {
  const noted = new Map<string, string>();
  const marked = (id: string) => w.coursePolicies?.some((p) => p.id === id && p.aiHelp === "not-allowed");
  for (const c of w.courses)
    if (marked(c.id) && items.some((item) => inCourse(w, c, item))) noted.set(c.id, c.title);
  for (const g of w.guides ?? []) {
    if (g.courseId || !g.sourceId || !marked(policyId(g))) continue;
    if (items.some((item) => (item.kind === "source" ? item.id : item.sourceId) === g.sourceId)) noted.set(policyId(g), g.title);
  }
  return [...noted].map(([id, title]) => ({ id, title }));
}

/** The learner's own note, read back to them. It never stops a request. */
export function noAIReminder(courses: { title: string }[]): string {
  if (!courses.length) return "";
  const names = courses.map((c) => c.title);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `You noted that ${list} ${names.length === 1 ? "doesn't" : "don't"} allow AI help.`;
}
