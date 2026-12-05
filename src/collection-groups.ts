// Groups the Library question collections for display. Collections carry no
// folder or topic, so the group is derived: a course when the collection is
// linked to one, else the title prefix before " · ", else the source most of
// its questions cite, else "Other".
import type { Workspace } from "./model";
import type { QuestionCollection } from "./assessment";
import { courseIndex } from "./course-index";

export type CollectionGroup = {
  label: string;
  kind: "course" | "topic" | "other";
  courseId?: string;
  collections: QuestionCollection[];
};

const SEP = " · ";
const byTitle = (a: QuestionCollection, b: QuestionCollection) =>
  a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);

function topicOf(c: QuestionCollection): string {
  const at = c.title.indexOf(SEP);
  if (at > 0 && c.title.slice(0, at).trim()) return c.title.slice(0, at).trim();
  const counts = new Map<string, number>();
  for (const q of c.items) {
    const t = q.source?.title?.trim();
    if (t) counts.set(t, (counts.get(t) || 0) + 1);
  }
  let best = "", n = 0;
  // Ties go to the alphabetically first title so the result is stable.
  for (const [t, k] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) if (k > n) (best = t), (n = k);
  return best;
}

export function collectionGroups(w: Workspace): CollectionGroup[] {
  const owner = courseIndex(w).ofCollection;
  const courses = new Map<string, CollectionGroup>(), topics = new Map<string, CollectionGroup>();
  const other: QuestionCollection[] = [];
  for (const c of w.questionCollections || []) {
    const course = owner.get(c.id);
    if (course) {
      const g = courses.get(course.id) || { label: course.title, kind: "course" as const, courseId: course.id, collections: [] };
      g.collections.push(c);
      courses.set(course.id, g);
      continue;
    }
    const t = topicOf(c);
    if (!t) { other.push(c); continue; }
    const g = topics.get(t) || { label: t, kind: "topic" as const, collections: [] };
    g.collections.push(c);
    topics.set(t, g);
  }
  const groups = [...courses.values()].sort(byLabel).concat([...topics.values()].sort(byLabel));
  if (other.length) groups.push({ label: "Other", kind: "other", collections: other });
  groups.forEach((g) => g.collections.sort(byTitle));
  return groups;
}
