// Explicit filing of question collections into a course. Membership is still
// derived from sources and objectives; Course.questionCollectionIds only adds
// collections the learner filed by hand. Ids of deleted collections are
// ignored rather than rejected.
import type { Course, Workspace } from "./model";

export const hasFiledCollections = (w: Pick<Workspace, "courses">) =>
  w.courses.some((c) => c.questionCollectionIds?.length);

// Throws when an id repeats inside a course or a collection sits in two courses.
export function validateCollectionFilings(w: Pick<Workspace, "courses">) {
  const owner = new Map<string, string>();
  for (const c of w.courses) {
    const seen = new Set<string>();
    for (const id of c.questionCollectionIds ?? []) {
      if (seen.has(id)) throw new Error(`Course “${c.title}” files a collection twice.`);
      seen.add(id);
      const other = owner.get(id);
      if (other && other !== c.id) throw new Error("A collection can be filed in only one course.");
      owner.set(id, c.id);
    }
  }
}

function withIds(c: Course, ids: string[]): Course {
  const { questionCollectionIds: _drop, ...rest } = c;
  return ids.length ? { ...rest, questionCollectionIds: ids } : rest;
}

// Files collections into a course, moving them out of any other course they were filed in.
export function fileCollections(w: Workspace, collectionIds: string[], courseId: string): Workspace {
  const moving = new Set(collectionIds);
  if (!w.courses.some((c) => c.id === courseId)) return w;
  return {
    ...w,
    courses: w.courses.map((c) => {
      const kept = (c.questionCollectionIds ?? []).filter((id) => !moving.has(id));
      return c.id === courseId ? withIds(c, [...kept, ...moving].filter((id, i, a) => a.indexOf(id) === i)) : kept.length === (c.questionCollectionIds ?? []).length ? c : withIds(c, kept);
    }),
  };
}

// Clears only the explicit link; derived membership stays.
export function unfileCollection(w: Workspace, collectionId: string): Workspace {
  return {
    ...w,
    courses: w.courses.map((c) =>
      c.questionCollectionIds?.includes(collectionId)
        ? withIds(c, c.questionCollectionIds.filter((id) => id !== collectionId))
        : c),
  };
}

export type FilingSnapshot = { courseId: string; ids: string[] | undefined }[];
export const filingSnapshot = (w: Workspace): FilingSnapshot =>
  w.courses.filter((c) => c.questionCollectionIds !== undefined).map((c) => ({ courseId: c.id, ids: c.questionCollectionIds }));

// Puts every course's explicit list back to what the snapshot recorded.
export function restoreFilings(w: Workspace, snapshot: FilingSnapshot): Workspace {
  const before = new Map(snapshot.map((s) => [s.courseId, s.ids]));
  return {
    ...w,
    courses: w.courses.map((c) => {
      const ids = before.get(c.id);
      if (JSON.stringify(ids) === JSON.stringify(c.questionCollectionIds)) return c;
      const { questionCollectionIds: _drop, ...rest } = c;
      return ids === undefined ? rest : { ...rest, questionCollectionIds: ids };
    }),
  };
}

// Suggest a course when the group label and the course title or code contain one another.
export function suggestCourse(label: string, courses: Course[]): Course | undefined {
  const l = label.trim().toLocaleLowerCase();
  if (!l || l === "other") return undefined;
  return courses.find((c) => {
    const t = c.title.toLocaleLowerCase();
    return t.includes(l) || l.includes(t);
  });
}
