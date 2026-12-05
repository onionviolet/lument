import { courseResources } from "./course-workspace";
import type { ContextItem, Course, Workspace } from "./model";

/**
 * Course AI policy gate.
 *
 * Scoping rule: membership comes from the canonical `courseResources` (notes filed in the
 * course, schedule, objectives and course-graph material, with their sources, sets and
 * artifacts). A context item belongs to a course when
 *  - it is that course (kind "course"), one of its objectives, or an attempt whose evidence names it;
 *  - it is a note, source or set in `courseResources`, or carries a sourceId in `courseResources`.
 * An item can belong to several courses. A request is blocked when any selected item belongs
 * to a course whose saved policy (coursePolicies, id = course id) says "not-allowed".
 * Items in no course, and courses with no policy or "unset"/"allowed", are never blocked.
 * Guide policies with no course (`guide:<id>`) are not course scoped and are ignored here.
 * Resources are only computed for courses that forbid AI, and cached per workspace object.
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
  }
  return hit;
}
function inCourse(w: Workspace, c: Course, item: ContextItem): boolean {
  if (item.kind === "course") return c.id === item.id;
  if (item.kind === "attempt" && w.evidence.some((e) => e.id === item.id && e.courseId === c.id)) return true;
  const s = scopeOf(w, c);
  if (item.kind === "objective" && s.objectives.has(item.id)) return true;
  if (item.kind === "note" && s.notes.has(item.id)) return true;
  if (item.kind === "card" && s.sets.has(item.id)) return true;
  const sourceId = item.kind === "source" ? item.id : item.sourceId;
  return !!sourceId && s.sources.has(sourceId);
}
export function courseIdsOf(w: Workspace, item: ContextItem): string[] {
  return w.courses.filter((c) => inCourse(w, c, item)).map((c) => c.id);
}

/** Courses (id and title) among the selected items whose policy forbids AI help. */
export function aiBlockedCourses(w: Workspace, items: ContextItem[]): { id: string; title: string }[] {
  const blocked = new Map<string, string>();
  for (const c of w.courses) {
    if (w.coursePolicies?.find((p) => p.id === c.id)?.aiHelp !== "not-allowed") continue;
    if (items.some((item) => inCourse(w, c, item))) blocked.set(c.id, c.title);
  }
  return [...blocked].map(([id, title]) => ({ id, title }));
}

/** Short reason for a blocked request, or "" when AI help may run. */
export function aiPolicyReason(w: Workspace, items: ContextItem[]): string {
  const b = aiBlockedCourses(w, items);
  if (!b.length) return "";
  const names = b.map((c) => c.title).join(", ");
  return `AI help is turned off by the course policy for ${names}. Remove that course's material from the selection, or change "AI help for this course" under Course policy in Study guides.`;
}
