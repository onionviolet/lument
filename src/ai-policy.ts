import { courseResources, readNavigation } from "./course-workspace";
import { readCourseGraph } from "./course-graph";
import type { ContextItem, Course, Workspace } from "./model";

/**
 * Course AI policy gate.
 *
 * Scoping rule: membership comes from the canonical `courseResources` (notes filed in the
 * course, schedule, objectives and course-graph material, with their sources, sets and
 * artifacts). A context item belongs to a course when
 *  - it is that course (kind "course"), one of its objectives, or an attempt whose evidence names it;
 *  - it is a course resource, an attached guide review, a saved study file source,
 *    or material derived from one of those sources.
 * An item can belong to several courses. A request is blocked when any selected item belongs
 * to a course whose saved policy (coursePolicies, id = course id) says "not-allowed".
 * A course without a policy, or with "unset"/"allowed", does not restrict a request.
 * A standalone guide policy applies to its attached review source.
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
    if (session?.setIds.some((id) => inCourse(w, c, aiContextRef("card", id)))) return true;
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

/** Courses (id and title) among the selected items whose policy forbids AI help. */
export function aiBlockedCourses(w: Workspace, items: readonly ContextItem[]): { id: string; title: string }[] {
  const blocked = new Map<string, string>();
  for (const policy of w.coursePolicies ?? []) {
    if (policy.aiHelp !== "not-allowed") continue;
    const c = w.courses.find(course => course.id === policy.id);
    if (!c) {
      if (items.some(item => item.kind === "course" && item.id === policy.id))
        blocked.set(policy.id, "unavailable course");
      continue;
    }
    if (items.some((item) => inCourse(w, c, item))) blocked.set(c.id, c.title);
  }
  for (const guide of w.guides ?? []) {
    if (guide.courseId || !guide.sourceId ||
        !w.coursePolicies?.some((p) => p.id === "guide:" + guide.id && p.aiHelp === "not-allowed")) continue;
    if (items.some((item) => (item.kind === "source" ? item.id : item.sourceId) === guide.sourceId))
      blocked.set("guide:" + guide.id, guide.title);
  }
  return [...blocked].map(([id, title]) => ({ id, title }));
}

/** Short reason for a blocked request, or "" when AI help may run. */
export function aiPolicyReason(w: Workspace, items: readonly ContextItem[]): string {
  const b = aiBlockedCourses(w, items);
  if (!b.length) return "";
  const names = b.map((c) => c.title).join(", ");
  return `AI help is turned off by the course policy for ${names}. Remove that course's material from the selection, or change "AI help for this course" under Course policy in Study guides.`;
}

export const aiContextRef = (kind: ContextItem["kind"], id: string): ContextItem =>
  ({ kind, id, title: "", text: "" });

export function requireAIContext(w: Workspace, items: readonly ContextItem[]) {
  const reason = aiPolicyReason(w, items);
  if (reason) throw new Error(reason);
}

// Folder links are device preferences, so a restore may have policies but no links.
// Refuse ambiguous reads until the learner links the folders on this device.
export function checkAgentRequestPolicy(w: Workspace, request: Record<string, unknown>,
  folders = readNavigation().lessonFolders ?? {}) {
  const { courseId, setId, lessonPath } = request;
  const context: ContextItem[] = [];
  if (courseId !== undefined) {
    if (typeof courseId !== "string" || !w.courses.some(course => course.id === courseId))
      throw new Error("The configured course is unavailable.");
    context.push(aiContextRef("course", courseId));
  }
  if (typeof setId === "string") context.push(aiContextRef("card", setId));
  requireAIContext(w, context);
  if (lessonPath === undefined) return;
  const normalize = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "").normalize("NFC").toLowerCase();
  const path = typeof lessonPath === "string" ? normalize(lessonPath) : "";
  const absolute = (name: string) => /^(?:[a-z]:)?\//.test(name) && !/(^|\/)\.{1,2}(\/|$)/.test(name);
  if (!absolute(path)) throw new Error("The desktop could not confirm the lesson path.");
  let matches = false;
  const restricted = (w.coursePolicies ?? []).filter(p => p.aiHelp === "not-allowed");
  for (const [id, folder] of Object.entries(folders)) {
    const root = normalize(folder);
    if (!absolute(root)) continue;
    const inside = path === root || path.startsWith(root + "/");
    if (inside || root.startsWith(path + "/")) {
      requireAIContext(w, [aiContextRef("course", id)]);
      if (inside && (!courseId || courseId === id) && w.courses.some(c => c.id === id)) matches = true;
    }
  }
  if (restricted.length && !matches)
    throw new Error("Cannot confirm the course policy for this path. Link its course folder in Lumen first.");
}
