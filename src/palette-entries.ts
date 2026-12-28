// Entries for the command palette (Cmd/Ctrl+K). Pure: the palette component
// only renders them and maps each kind and id to a navigation callback.
import type { Course, Page, Workspace } from "./model";
import { profileChoice } from "./exam-profile";
import { courseCode, courseIndex } from "./course-index";
import { courseResources } from "./course-workspace";

export const PALETTE_CAP = 40;

export type PaletteKind =
  | "Action"
  | "Course"
  | "Set"
  | "Source"
  | "Note"
  | "AI artifact"
  | "Question collection"
  | "Study guide"
  | "Exam profile"
  | "Board";

export type PaletteEntry = {
  kind: PaletteKind;
  /** Record id, or the action name for an Action. */
  id: string;
  label: string;
  /** Course code of the owning course, when the record has one. */
  course?: string;
};

export const PALETTE_ACTIONS = [
  { id: "capture", label: "Quick capture" },
  { id: "create-set", label: "Create set" },
  { id: "go:home", label: "Go to Today" },
  { id: "boards", label: "Go to Boards" },
  { id: "go:sets", label: "Go to Practice" },
  { id: "go:sources", label: "Go to Library" },
  { id: "go:stats", label: "Go to Progress" },
  { id: "go:guides", label: "Go to Study guides" },
  { id: "questions", label: "Question collections" },
  { id: "settings", label: "Settings & backup" },
] as const;

/** The page a "go:" action opens, using the page keys the sidebar uses. */
export const paletteActionPage = (id: string): Page | undefined =>
  id.startsWith("go:") ? (id.slice(3) as Page) : undefined;

// Who owns what, worked out once per workspace object so each keystroke in the
// palette reuses it.
const ownerCache = new WeakMap<Workspace, ReturnType<typeof computeOwners>>();
function computeOwners(w: Workspace) {
  const index = courseIndex(w);
  const ofNote = new Map<string, Course>(), ofArtifact = new Map<string, Course>();
  for (const course of index.courses) {
    const r = courseResources(w, course);
    r.notes.forEach((n) => ofNote.has(n.id) || ofNote.set(n.id, course));
    r.artifacts.forEach((a) => ofArtifact.has(a.id) || ofArtifact.set(a.id, course));
  }
  return { index, ofNote, ofArtifact };
}
function owners(w: Workspace) {
  let o = ownerCache.get(w);
  if (!o) ownerCache.set(w, (o = computeOwners(w)));
  return o;
}

// Actions first, then a title that starts with the query, then a title that
// contains it, then a kind-only match ("note" lists notes). Ties keep the
// workspace order. At most PALETTE_CAP entries.
export function paletteEntries(w: Workspace, query: string): PaletteEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  const { index, ofNote, ofArtifact } = owners(w);
  const code = (id?: string) => {
    const course = id ? w.courses.find((c) => c.id === id) : undefined;
    return course ? courseCode(course) : undefined;
  };
  const codeOf = (course?: { title: string }) => (course ? courseCode(course) : undefined);
  const sourceCourse = (id?: string) => (id ? codeOf(index.ofSource.get(id)) : undefined);
  const all: PaletteEntry[] = [
    ...PALETTE_ACTIONS.map((a) => ({ kind: "Action" as const, id: a.id, label: a.label })),
    ...w.courses.map((c) => ({ kind: "Course" as const, id: c.id, label: c.title })),
    ...w.sets
      .filter((s) => !s.archived)
      .map((s) => ({ kind: "Set" as const, id: s.id, label: s.title, course: codeOf(index.ofSet.get(s.id)) })),
    ...w.sources.map((s) => ({ kind: "Source" as const, id: s.id, label: s.title, course: sourceCourse(s.id) })),
    ...w.notes.map((n) => ({
      kind: "Note" as const,
      id: n.id,
      label: n.title,
      course: codeOf(ofNote.get(n.id)) ?? sourceCourse(n.sourceId),
    })),
    ...(w.artifacts || []).map((a) => ({
      kind: "AI artifact" as const,
      id: a.id,
      label: a.title,
      // The course page's own lookup first, then a course the artifact was accepted into.
      course: codeOf(ofArtifact.get(a.id)) ?? code(a.targetIds.find((t) => w.courses.some((c) => c.id === t))),
    })),
    ...(w.questionCollections || []).map((c) => ({
      kind: "Question collection" as const,
      id: c.id,
      label: c.title,
      course: codeOf(index.ofCollection.get(c.id)),
    })),
    ...(w.boards || []).filter((b) => !b.gone).map((b) => ({ kind: "Board" as const, id: b.id, label: b.title })),
    ...(w.guides || []).map((g) => ({ kind: "Study guide" as const, id: g.id, label: g.title, course: code(g.courseId) })),
    // The id is the choice Practice > Questions uses for the profile, so it opens there.
    ...(w.examProfiles || []).map((p) => ({ kind: "Exam profile" as const, id: profileChoice(p), label: p.title, course: code(p.courseId) })),
  ];
  const ranked: { e: PaletteEntry; tier: number; at: number }[] = [];
  all.forEach((e, at) => {
    const title = e.label.toLocaleLowerCase();
    const tier = title.startsWith(needle) ? 0 : title.includes(needle) ? 1 : e.kind.toLocaleLowerCase().includes(needle) ? 2 : -1;
    if (tier >= 0) ranked.push({ e, tier, at });
  });
  const group = (e: PaletteEntry) => (e.kind === "Action" ? 0 : 1);
  ranked.sort((a, b) => group(a.e) - group(b.e) || a.tier - b.tier || a.at - b.at);
  return ranked.slice(0, PALETTE_CAP).map((r) => r.e);
}
