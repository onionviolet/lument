// Where a place sits: its name, what it is, the course it belongs to, and the way back up to Today.
import type { Course, Page, Workspace } from "../model";
import type { Navigation } from "../course-workspace";
import type { CourseIndex } from "../course-index";
import type { CourseTab } from "../course-tabs";
import { hubTabOf, routes, verbOf } from "../routes";
import { tabKey, TODAY } from "./tabs";

export type Kind = "today" | "reading" | "note" | "file" | "board" | "cards" | "quiz" | "guide" | "course" | "lesson" | "page";
/** What a step opens: a page, one of a course's sections, or a set. */
export type Goal = { page: Page; courseId?: string; section?: CourseTab; selected?: string };
export interface Step { label: string; go?: Goal }

const kinds: Record<string, Kind> = { today: "today", source: "reading", note: "note", file: "file", board: "board", set: "cards", session: "cards", quiz: "quiz", guide: "guide", course: "course", "file-study": "lesson", reader: "lesson" };
export const kindOf = (n: Navigation): Kind => kinds[tabKey(n).split(":")[0]] ?? "page";

/** The course a place belongs to, also when it was opened from outside the course. A board belongs to the course of what is read on it. */
export function courseOf(w: Workspace, index: CourseIndex, n: Navigation): Course | undefined {
  if (n.page === "board") {
    for (const c of w.boards?.find((b) => b.id === n.boardId)?.cards ?? []) { const course = !c.gone && c.source && index.ofSource.get(c.source.id); if (course) return course; }
    return undefined;
  }
  if (["home", "stats", "settings", "trash", "file-study"].includes(n.page) || tabKey(n) === "browse" && !n.courseId) return undefined;
  const named = w.courses.find((c) => c.id === n.courseId);
  if (named) return named;
  if (n.selected && tabKey(n).startsWith("set:")) return index.ofSet.get(n.selected);
  if (n.page === "sources" && n.sourceId) return index.ofSource.get(n.sourceId);
  if (n.quizRunId) { const run = w.assessmentRuns?.find((r) => r.id === n.quizRunId); return run && index.ofCollection.get(run.collectionId); }
  if (n.guideId) return w.courses.find((c) => c.id === w.guides?.find((g) => g.id === n.guideId)?.courseId);
  return undefined;
}

/** The name on the tab. */
export function nameOf(w: Workspace, n: Navigation): string {
  const by = <T extends { id: string; title: string }>(list: readonly T[] | undefined, id?: string) => list?.find((x) => x.id === id)?.title.trim();
  if (n.page === "board") return n.boardId ? by(w.boards, n.boardId) || "Board" : "Boards";
  if (n.quizRunId && tabKey(n).startsWith("quiz:")) return by(w.assessmentRuns, n.quizRunId) || "Questions";
  if (n.page === "study") return by(w.sessions, n.sessionId) || by(w.sets, n.selected) || "Practice";
  if (["set", "setup", "editor"].includes(n.page)) return by(w.sets, n.selected) || "Card set";
  if (n.page === "sources") return n.studyFileId ? w.studyFiles?.find((f) => f.id === n.studyFileId)?.name || "Study file" : by(w.sources, n.sourceId) || by(w.notes, n.noteId) || routes.sources.label;
  if (n.page === "courses" && n.courseId) return by(w.courses, n.courseId) || "Course";
  if (n.page === "guides" && n.guideId) return by(w.guides, n.guideId) || "Study guide";
  return routes[n.page as Page]?.label ?? "Lumen";
}

const sectionOf: Partial<Record<Kind, CourseTab>> = { reading: "Readings", note: "Readings", file: "Readings", cards: "Cards", quiz: "Quizzes", guide: "Guide", lesson: "More" };
/** Every step from the top down to here. Each one but the last can be opened. */
export function pathTo(w: Workspace, course: Course | undefined, n: Navigation, section?: CourseTab): Step[] {
  const page = n.page as Page, kind = kindOf(n);
  if (kind === "today") return [{ label: routes.home.label }];
  const item = nameOf(w, n), doing = page === "setup" ? "Choose how" : page === "study" ? w.sessions.find((s) => s.id === n.sessionId)?.mode ?? "Practice" : page === "editor" ? "Edit" : undefined;
  const steps: Step[] = [];
  if (kind === "board") steps.push({ label: "Boards", go: { page: "board" } });
  else if (course) {
    steps.push({ label: routes.courses.label, go: { page: "courses" } }, { label: course.title, go: { page: "courses", courseId: course.id, section: "Overview" } });
    const at = kind === "course" ? section : sectionOf[kind];
    // A course opens on its guide or overview, so neither is a step of its own.
    if (at && (kind !== "course" || !["Guide", "Overview"].includes(at))) steps.push({ label: at, go: { page: "courses", courseId: course.id, section: at } });
    if (kind === "page" && page !== "courses") steps.push({ label: routes[page].label });
  } else {
    const verb = verbOf(page), hub: Page | undefined = kind === "cards" ? "sets" : kind === "quiz" ? "quiz" : kind === "guide" ? "guides" : ["reading", "note", "file"].includes(kind) ? "sources" : undefined;
    if (verb?.tabs) steps.push({ label: verb.label });
    if (hub) steps.push({ label: routes[hub].label, go: { page: hub } });
    else if (kind === "page") steps.push({ label: page === "board" ? "Boards" : routes[hubTabOf(page)].label });
  }
  if (!["page", "course"].includes(kind)) steps.push({ label: item, ...(doing ? { go: { page: "set", selected: n.selected } as Goal } : {}) });
  if (doing) steps.push({ label: doing });
  // A course that was just deleted is still open for a moment.
  if (!steps.length) steps.push({ label: item });
  delete steps[steps.length - 1].go;
  return steps;
}
/** One level up from here. Everything ends at Today. */
export function up(steps: Step[], n: Navigation): Step | undefined {
  if (tabKey(n) === TODAY) return undefined;
  return [...steps].reverse().find((s) => s.go) ?? { label: routes.home.label, go: { page: "home" } };
}
