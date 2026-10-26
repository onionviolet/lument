import type { Course, Note, Workspace, Mode } from "./model";

export const courseLink = (course: Course) =>
  `[Course: ${course.title.replace(/[\[\]\n]/g, " ")}](#course=${encodeURIComponent(course.id)})`;
export const belongsToCourse = (note: Note, course: Course) =>
  note.body.includes(`](#course=${encodeURIComponent(course.id)})`) ||
  (!!note.sourceId &&
    course.objectives.some((o) => o.sourceId === note.sourceId));

// Relationships are derived from existing records. No second content store.
export function courseResources(w: Workspace, course: Course) {
  const notes = w.notes.filter((n) => belongsToCourse(n, course));
  const sourceIds = new Set([
    ...course.objectives.map((o) => o.sourceId),
    ...notes.map((n) => n.sourceId).filter((s): s is string => !!s),
  ]);
  const sources = w.sources.filter((s) => sourceIds.has(s.id));
  const sets = w.sets.filter(
    (s) =>
      !s.archived &&
      (course.objectives.some((o) => o.setId === s.id) ||
        s.cards.some((c) => !!c.sourceId && sourceIds.has(c.sourceId))),
  );
  const collections = (w.questionCollections || []).filter((c) =>
    c.items.some(
      (q) =>
        sourceIds.has(q.source.id) ||
        course.objectives.some((o) => o.id === q.objectiveId),
    ),
  );
  const artifacts = (w.artifacts || []).filter((a) =>
    a.context.some(
      (c) =>
        sourceIds.has(c.sourceId || c.id) ||
        course.objectives.some((o) => o.id === c.id),
    ),
  );
  const sessions = w.sessions.filter(
    (s) => !s.done && s.setIds.some((id) => sets.some((set) => set.id === id)),
  );
  return { notes, sources, sets, collections, artifacts, sessions };
}

export function safeWebsite(value: string) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function courseWebsites(w: Workspace, course: Course) {
  const { notes, sources } = courseResources(w, course);
  const links = [
    ...sources.map((s) => ({ title: s.title, url: safeWebsite(s.location) })),
    ...[course.description, ...notes.map((n) => n.body)].flatMap((text) =>
      [...text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)].map((m) => ({
        title: m[1],
        url: safeWebsite(m[2]),
      })),
    ),
  ];
  return links.filter(
    (x, i) => x.url && links.findIndex((l) => l.url === x.url) === i,
  ) as { title: string; url: string }[];
}

export type Navigation = {
  page: string;
  mode?: Mode;
  selected?: string;
  sourceId?: string;
  sourceRevision?: string;
  sourcePage?: number;
  courseId?: string;
  sessionId?: string;
  noteId?: string;
};
export type NavigationPreferences = {
  pins: string[];
  recent: string[];
  current?: Navigation;
  tabs: Record<string, string>;
  positions: Record<string, Navigation>;
};
const emptyNavigation = (): NavigationPreferences => ({
  pins: [],
  recent: [],
  tabs: {},
  positions: {},
});
const pages = new Set([
  "home",
  "sets",
  "set",
  "editor",
  "setup",
  "study",
  "sources",
  "courses",
  "settings",
  "stats",
  "ai",
  "questions",
  "quiz",
]);
function validPosition(x: unknown): x is Navigation {
  if (!x || typeof x !== "object") return false;
  const n = x as Navigation;
  return (
    pages.has(n.page) &&
    (n.mode === undefined ||
      ["Flashcards", "Learn", "Test", "Write", "Spell", "Match"].includes(
        n.mode,
      )) &&
    [
      n.selected,
      n.sourceId,
      n.sourceRevision,
      n.courseId,
      n.sessionId,
      n.noteId,
    ].every((v) => v === undefined || typeof v === "string") &&
    (n.sourcePage === undefined ||
      (Number.isInteger(n.sourcePage) && n.sourcePage > 0))
  );
}
export function readNavigation(): NavigationPreferences {
  try {
    const x = JSON.parse(localStorage.getItem("lumen.navigation.v1") || "null");
    if (!x || typeof x !== "object") return emptyNavigation();
    return {
      pins: Array.isArray(x.pins)
        ? x.pins.filter((v: unknown) => typeof v === "string").slice(0, 100)
        : [],
      recent: Array.isArray(x.recent)
        ? x.recent.filter((v: unknown) => typeof v === "string").slice(0, 12)
        : [],
      current: validPosition(x.current) ? x.current : undefined,
      tabs:
        x.tabs && typeof x.tabs === "object"
          ? Object.fromEntries(
              Object.entries(x.tabs).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === "string" &&
                  [
                    "Overview",
                    "Sources & notes",
                    "Lessons & artifacts",
                    "Practice & questions",
                    "Websites",
                  ].includes(entry[1]),
              ),
            )
          : {},
      positions:
        x.positions && typeof x.positions === "object"
          ? Object.fromEntries(
              Object.entries(x.positions).filter(
                (entry): entry is [string, Navigation] =>
                  validPosition(entry[1]),
              ),
            )
          : {},
    };
  } catch {
    return emptyNavigation();
  }
}
export function writeNavigation(n: NavigationPreferences) {
  try {
    localStorage.setItem("lumen.navigation.v1", JSON.stringify(n));
  } catch {
    /* Navigation is optional; learner data still uses IndexedDB. */
  }
}

export const courseTone = (id: string) =>
  [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
