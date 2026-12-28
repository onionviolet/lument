import type { Mode, Page } from "./model";
import type { Navigation } from "./course-workspace";

// One table for every top-level page: its sidebar label, whether a course
// remembers it as that course's last position, and whether it stays reachable
// while a timed test is open.
export type Route = {
  label: string;
  nav?: boolean;
  courseScoped?: boolean;
  duringTest?: boolean;
  desktopOnly?: boolean;
};

export const routes: Record<Page, Route> = {
  home: { label: "Today", nav: true },
  "file-study": { label: "File study" },
  board: { label: "Boards", nav: true },
  decks: { label: "Grouped decks", nav: true },
  sets: { label: "Cards", nav: true },
  courses: { label: "Courses", nav: true, courseScoped: true },
  quiz: { label: "Questions", nav: true, courseScoped: true, duringTest: true },
  questions: { label: "Make questions", nav: true, courseScoped: true, duringTest: true },
  guides: { label: "Study guides", nav: true },
  sources: { label: "Sources & notes", nav: true, courseScoped: true },
  reader: { label: "Lesson reader", nav: true, desktopOnly: true },
  stats: { label: "Progress", nav: true },
  ai: { label: "Learning studio", nav: true, courseScoped: true },
  set: { label: "Study set", courseScoped: true },
  editor: { label: "Edit set", courseScoped: true },
  setup: { label: "Study setup", courseScoped: true },
  study: { label: "Study session", courseScoped: true },
  settings: { label: "Settings" },
  trash: { label: "Recently deleted" },
};

// The rail's verbs. Each one owns a group of existing pages; a hub with
// more than one page shows its pages as tabs, labelled with the page labels
// above. Practice has two doors, Cards and Questions (Grouped decks is a
// "Group by" view of Cards). Making questions and guides live in Library.
// Learning studio is reached from actions on material, not as a tab.
export type Verb = {
  id: "study" | "practice" | "library" | "progress";
  label: string;
  pages: Page[];
  tabs?: Page[];
};
export const verbs: Verb[] = [
  { id: "study", label: "Today", pages: ["home", "file-study"] },
  {
    id: "practice",
    label: "Practice",
    pages: ["sets", "quiz", "decks", "set", "editor", "setup", "study"],
    tabs: ["sets", "quiz"],
  },
  {
    id: "library",
    label: "Library",
    pages: ["sources", "reader", "questions", "guides", "ai"],
    tabs: ["sources", "reader", "questions", "guides"],
  },
  { id: "progress", label: "Progress", pages: ["stats"] },
];
export const verbOf = (p: Page) => verbs.find((v) => v.pages.includes(p));
// The hub tab that stands for a page: Grouped decks is a view of Cards.
export const hubTabOf = (p: Page): Page => (p === "decks" ? "sets" : p);

// Every page reachable from the sidebar: a verb, a hub tab or the course list.
export const navOrder: Page[] = [
  "home", "sets", "quiz", "decks", "sources", "reader", "questions", "guides", "ai", "stats", "courses",
];

export const isPage = (p: unknown): p is Page =>
  typeof p === "string" && Object.prototype.hasOwnProperty.call(routes, p);

// URL fragment form: #page=sources&course=c1&source=s1&rev=r2&p=4.
// A guide item: #page=courses&course=c1&guide=g1&block=q3 (or #page=guides&guide=g1&block=q3).
// Older single-key links (#course=, #source=, #note=, #set=, #capture) stay
// valid; parseHash reports them as legacy so the caller can open them through
// the same handlers notes and course links have always used.
const keys = {
  selected: "set",
  sourceId: "source",
  studyFileId: "file",
  studyFileRevisionId: "fileRevision",
  sourceRevision: "rev",
  sourcePage: "p",
  assignmentId: "assignment",
  courseId: "course",
  sessionId: "session",
  quizRunId: "run",
  quizItemId: "question",
  quizOrigin: "from",
  noteId: "note",
  mode: "mode",
  guideId: "guide",
  guideBlock: "block",
  boardId: "board",
} as const;

export function toHash(n: Navigation): string {
  const params = new URLSearchParams({ page: n.page });
  for (const [field, key] of Object.entries(keys) as [keyof typeof keys, string][]) {
    const value = n[field];
    if (value === undefined || value === "") continue;
    if (field === "mode" && !["setup", "study"].includes(n.page)) continue;
    if (field === "selected" && !["set", "editor", "setup", "study"].includes(n.page)) continue;
    if ((field === "quizRunId" || field === "quizItemId") && !(["quiz", "questions", "sources"].includes(n.page) || (n.page === "courses" && n.courseId))) continue;
    if (field === "quizOrigin" && (!n.quizRunId || !(n.page === "sources" || (n.page === "quiz" && n.quizOrigin === "stats")))) continue;
    if (field === "sessionId" && n.page !== "study") continue;
    if ((field === "sourceId" || field === "studyFileId" || field === "studyFileRevisionId" || field === "sourceRevision" || field === "sourcePage" || field === "assignmentId" || field === "noteId") && n.page !== "sources") continue;
    if ((field === "guideId" || field === "guideBlock") && !(n.page === "guides" || (n.page === "courses" && n.courseId))) continue;
    if (field === "guideBlock" && !n.guideId) continue;
    if (field === "boardId" && n.page !== "board") continue;
    params.set(key, String(value));
  }
  return "#" + params.toString();
}

export type ParsedHash =
  | { kind: "none" }
  | { kind: "legacy"; params: URLSearchParams }
  | { kind: "position"; position: Navigation };

export function parseHash(hash: string): ParsedHash {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return { kind: "none" };
  const params = new URLSearchParams(raw);
  // A board's address from before boards had tabs: #board&id=b1.
  if (params.has("board") && !params.has("page")) return { kind: "position", position: { page: "board", ...(params.get("id") ? { boardId: params.get("id")! } : {}) } };
  const page = params.get("page");
  if (!page) return { kind: "legacy", params };
  if (!isPage(page)) return { kind: "none" };
  const position: Navigation = { page };
  for (const [field, key] of Object.entries(keys) as [keyof typeof keys, string][]) {
    const value = params.get(key);
    if (value === null || value === "") continue;
    if (field === "sourcePage") {
      const n = Number(value);
      if (Number.isInteger(n) && n > 0) position.sourcePage = n;
    } else if (field === "quizOrigin") {
      if (value === "stats" && (page === "sources" || page === "quiz")) position.quizOrigin = value;
      else if (page === "sources" && (value === "courses" || value === "questions")) position.quizOrigin = value;
    } else if (field === "mode") position.mode = value as Mode;
    else position[field] = value;
  }
  return { kind: "position", position };
}

// A new history entry for a change of place; scrolling a PDF page or switching
// study mode only replaces the current entry.
export function isNewPlace(a: Navigation | undefined, b: Navigation): boolean {
  if (!a) return false;
  return (
    a.page !== b.page ||
    a.courseId !== b.courseId ||
    (a.selected || "") !== (b.selected || "") ||
    a.sourceId !== b.sourceId ||
    a.studyFileId !== b.studyFileId ||
    a.studyFileRevisionId !== b.studyFileRevisionId ||
    a.assignmentId !== b.assignmentId ||
    a.noteId !== b.noteId ||
    a.quizRunId !== b.quizRunId ||
    a.guideId !== b.guideId ||
    a.guideBlock !== b.guideBlock ||
    a.boardId !== b.boardId ||
    (a.sessionId || "") !== (b.sessionId || "")
  );
}
