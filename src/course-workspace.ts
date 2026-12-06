import { knownCourseTabs } from "./course-tabs";
import type { Course, Note, Workspace, Mode } from "./model";
import type { ChoiceItem } from "./assessment";
import { hasTag } from "./note-links";

import { courseLink } from "./course-reference";
import { readFolderNotices } from "./folder-notice";
export { courseLink } from "./course-reference";
import { readCourseGraph } from "./course-graph";

export const alphabeticalCourses = (courses: Course[]) =>
  [...courses].sort((a, b) => a.title.localeCompare(b.title));

export const belongsToCourse = (note: Note, course: Course) =>
  note.body.includes(`](#course=${encodeURIComponent(course.id)})`) ||
  (!!note.sourceId &&
    course.objectives.some((o) => o.sourceId === note.sourceId));

// Course membership lives in portable Markdown; source-derived membership remains intact.
export function linkNoteToCourse(note: Note, course: Course): Note {
  return belongsToCourse(note, course)
    ? note
    : { ...note, body: courseLink(course) + "\n\n" + note.body };
}

export function unlinkNoteFromCourse(note: Note, course: Course): Note {
  const target = `](#course=${encodeURIComponent(course.id)})`;
  return {
    ...note,
    body: note.body
      .replace(/\[Course: [^\]\n]*\]\(#course=[^\s)]*\)/g, (link) =>
        link.endsWith(target) ? "" : link,
      )
      .replace(/^\s*\n/, ""),
  };
}

export function noteSummary(note: Note, length = 150) {
  return (
    note.excerpt ||
    note.body
      .replace(/\[Course: [^\]\n]*\]\(#course=[^\s)]*\)/g, "")
      .replace(/\{\{([^|{}]+)\|[^{}]*\}\}/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[#*`>]/g, "")
      .trim()
  ).slice(0, length);
}

export type NoteFilter = {
  courseId?: string;
  query?: string;
  tag?: string;
  sort?: "updated" | "title" | "created";
};
export function organizedNotes(w: Workspace, filter: NoteFilter = {}) {
  const query = (filter.query || "").trim().toLocaleLowerCase();
  const course = w.courses.find((c) => c.id === filter.courseId);
  const courseNoteIds = course
    ? new Set(courseResources(w, course).notes.map((n) => n.id))
    : undefined;
  const assignedNoteIds =
    filter.courseId === "inbox"
      ? new Set(
          w.courses.flatMap((c) =>
            courseResources(w, c).notes.map((n) => n.id),
          ),
        )
      : undefined;
  return w.notes
    .filter((n) => {
      if (filter.courseId === "inbox" && assignedNoteIds?.has(n.id))
        return false;
      if (course && !courseNoteIds?.has(n.id)) return false;
      if (filter.tag && !hasTag(n, filter.tag)) return false;
      const source = w.sources.find((s) => s.id === n.sourceId);
      return (
        !query ||
        [n.title, n.body, n.excerpt, source?.title]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(query)
      );
    })
    .sort((a, b) =>
      filter.sort === "title"
        ? a.title.localeCompare(b.title) || b.updated - a.updated
        : filter.sort === "created"
          ? b.created - a.created
          : b.updated - a.updated,
    );
}

// Relationships are derived from existing records. No second content store.
export function courseResources(w: Workspace, course: Course) {
  let graph: ReturnType<typeof readCourseGraph>["graph"] | undefined;
  try {
    graph = readCourseGraph(w, course, true).graph;
  } catch {
    /* Invalid structure stays visible in its editor; legacy resources remain usable. */
  }
  const graphNoteIds = new Set((graph?.objectives || []).map((o) => o.noteId));
  const graphArtifactIds = new Set(
    Object.values(graph?.artifacts || {}).flat(),
  );
  const graphObjectiveIds = new Set((graph?.objectives || []).map((o) => o.id));
  const objectiveIds = new Set([...graphObjectiveIds, ...course.objectives.map(o => o.id)]);
  const scheduled = (course.readingSchedule ?? []).flatMap((day) => day.items);
  const scheduledNotes = new Set(
    scheduled.filter((item) => item.kind === "note").map((item) => item.target),
  );
  const notes = w.notes.filter(
    (n) =>
      belongsToCourse(n, course) ||
      graphNoteIds.has(n.id) ||
      scheduledNotes.has(n.id),
  );
  const sourceIds = new Set([
    ...scheduled
      .filter((item) => item.kind === "source")
      .map((item) => item.target),
    ...course.objectives.map((o) => o.sourceId),
    ...(graph?.objectives || [])
      .map((o) => o.sourceId)
      .filter((id): id is string => !!id),
    ...notes.map((n) => n.sourceId).filter((s): s is string => !!s),
  ]);
  const sources = w.sources.filter((s) => sourceIds.has(s.id));
  const sets = w.sets.filter(
    (s) =>
      !s.archived &&
      (course.studySetIds?.includes(s.id) ||
        course.objectives.some((o) => o.setId === s.id) ||
        s.cards.some((c) => !!c.sourceId && sourceIds.has(c.sourceId))),
  );
  const filed = new Set(course.questionCollectionIds ?? []);
  const filedQuestions = new Set((w.questionCollections || []).filter(c => filed.has(c.id)).flatMap(c => c.items.map(q => q.id)));
  // A question drafted from one of this course's guides belongs to the course (XR4 seam).
  const guideIds = new Set((w.guides || []).filter(g => g.courseId === course.id).map(g => g.id));
  const includesQuestion = (q: ChoiceItem) => filedQuestions.has(q.id) || sourceIds.has(q.source.id) ||
    (!!q.meta?.guideRef && guideIds.has(q.meta.guideRef.guideId)) ||
    (!!q.objectiveId && objectiveIds.has(q.objectiveId)) ||
    !!q.meta?.objectiveLinks?.some(link => objectiveIds.has(link.objectiveId) && sourceIds.has(link.sourceId));
  const collections = (w.questionCollections || []).filter(c => filed.has(c.id) || c.items.some(includesQuestion));
  const artifacts = (w.artifacts || []).filter(
    (a) =>
      graphArtifactIds.has(a.id) ||
      a.context.some(
        (c) =>
          sourceIds.has(c.sourceId || c.id) ||
          course.objectives.some((o) => o.id === c.id),
      ),
  );
  const sessions = w.sessions.filter(
    (s) => !s.done && s.setIds.some((id) => sets.some((set) => set.id === id)),
  );
  return { notes, sources, sets, collections, artifacts, sessions, includesQuestion };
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
  studyFileId?: string;
  studyFileRevisionId?: string;
  sourceRevision?: string;
  sourcePage?: number;
  assignmentId?: string;
  courseId?: string;
  sessionId?: string;
  quizRunId?: string;
  quizItemId?: string;
  quizOrigin?: "courses" | "questions" | "stats";
  noteId?: string;
  // A study guide and one of its items (a question id in the guide's sheet).
  guideId?: string;
  guideBlock?: string;
};
export type NavigationPreferences = {
  pins: string[];
  current?: Navigation;
  tabs: Record<string, string>;
  positions: Record<string, Navigation>;
  // Courses whose sidebar row is expanded. Per device, like pins.
  expanded?: string[];
  lessonFolders?: Record<string, string>;
  // New-file notice per course: watch since this time, minus names the learner dismissed. Per device.
  folderNotice?: Record<string, import("./folder-notice").FolderNotice>;
  // The sidebar is collapsed to an icon rail on this device.
  collapsed?: boolean;
};
const emptyNavigation = (): NavigationPreferences => ({
  pins: [],
  tabs: {},
  positions: {},
});
const pages = new Set([
  "home",
  "decks",
  "sets",
  "set",
  "editor",
  "setup",
  "study",
  "sources",
  "reader",
  "courses",
  "settings",
  "stats",
  "ai",
  "questions",
  "quiz",
  "guides",
  "trash",
]);
function validPosition(x: unknown): x is Navigation {
  if (!x || typeof x !== "object") return false;
  const n = x as Navigation;
  return (
    pages.has(n.page) &&
    (n.quizOrigin === undefined || ["courses", "questions", "stats"].includes(n.quizOrigin)) &&
    (n.mode === undefined ||
      ["Flashcards", "Learn", "Test", "Write", "Spell", "Match"].includes(
        n.mode,
      )) &&
    [
      n.selected,
      n.sourceId,
      n.sourceRevision,
      n.assignmentId,
      n.courseId,
      n.sessionId,
      n.quizRunId,
      n.quizItemId,
      n.noteId,
      n.guideId,
      n.guideBlock,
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
      current: validPosition(x.current) ? x.current : undefined,
      ...(x.collapsed === true ? { collapsed: true } : {}),
      ...(Array.isArray(x.expanded)
        ? {
            expanded: x.expanded
              .filter((v: unknown) => typeof v === "string")
              .slice(0, 100),
          }
        : {}),
      ...(x.lessonFolders && typeof x.lessonFolders === "object" && !Array.isArray(x.lessonFolders)
        ? { lessonFolders: Object.fromEntries(Object.entries(x.lessonFolders)
            .filter((entry): entry is [string, string] => typeof entry[1] === "string" && !!entry[1])) }
        : {}),
      ...(Object.keys(readFolderNotices(x.folderNotice)).length ? { folderNotice: readFolderNotices(x.folderNotice) } : {}),
      tabs:
        x.tabs && typeof x.tabs === "object"
          ? Object.fromEntries(
              Object.entries(x.tabs).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === "string" && knownCourseTabs.has(entry[1]),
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
