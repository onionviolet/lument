import type { Navigation } from "../course-workspace";
import type { Workspace } from "../model";

// Trial layout: one shelf of material beside the open page, setup and admin
// behind a single Workshop menu. Off by default; `?shell=study` or the
// Settings switch turns it on, `?shell=classic` turns it off.
const flagKey = "lumen.shell.v1";
const placesKey = "lumen.shell.places.v1";

export type Shell = "classic" | "study";

export function readShell(search = location.search): Shell {
  try {
    const asked = new URLSearchParams(search).get("shell");
    if (asked === "study" || asked === "classic") localStorage.setItem(flagKey, asked);
    return localStorage.getItem(flagKey) === "study" ? "study" : "classic";
  } catch {
    return "classic";
  }
}

export function writeShell(shell: Shell) {
  try {
    localStorage.setItem(flagKey, shell);
  } catch {
    /* The layout choice is a convenience. */
  }
}

// Pages that set things up or look after the workspace. Opening one never
// replaces the study place the shelf offers to return to.
export const workshopPages = new Set(["settings", "trash", "stats", "questions", "ai", "guides", "home", "sets", "decks"]);

export const isStudyPlace = (n: Navigation | undefined): n is Navigation =>
  !!n && !workshopPages.has(n.page) && (n.page !== "sources" || !!n.sourceId) && (n.page !== "quiz" || !!n.quizRunId) &&
  (n.page !== "courses" || !!n.courseId);

// A short identity for a place: two positions in the same material count as
// one entry, so moving through a lesson updates its entry instead of adding more.
export function placeKey(n: Navigation): string {
  if (n.page === "file-study") return "file-study";
  if (n.page === "reader") return "reader";
  if (n.page === "quiz") return "quiz:" + n.quizRunId;
  if (n.page === "sources") return "source:" + n.sourceId;
  if (["set", "setup", "study", "editor"].includes(n.page)) return "set:" + n.selected;
  if (n.courseId) return "course:" + n.courseId;
  return n.page;
}

export function rememberPlace(places: Navigation[], n: Navigation, limit = 5): Navigation[] {
  if (!isStudyPlace(n)) return places;
  const key = placeKey(n);
  return [n, ...places.filter(p => placeKey(p) !== key)].slice(0, limit);
}

export function readPlaces(): Navigation[] {
  try {
    const raw = JSON.parse(localStorage.getItem(placesKey) || "[]");
    return Array.isArray(raw) ? raw.filter((p): p is Navigation => !!p && typeof p === "object" && typeof p.page === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function writePlaces(places: Navigation[]) {
  try {
    localStorage.setItem(placesKey, JSON.stringify(places));
  } catch {
    /* Recent places are a convenience; the hash still carries the position. */
  }
}

// Drop places whose material is gone (deleted set, removed course).
export function livePlaces(w: Workspace, places: Navigation[]): Navigation[] {
  return places.filter(p => {
    if (p.courseId && !w.courses.some(c => c.id === p.courseId)) return false;
    if (["set", "setup", "editor"].includes(p.page)) return w.sets.some(s => s.id === p.selected);
    if (p.page === "study") return w.sessions.some(s => s.id === p.sessionId && !s.done);
    if (p.page === "sources") return w.sources.some(s => s.id === p.sourceId);
    if (p.page === "quiz") return !!w.assessmentRuns?.some(r => r.id === p.quizRunId);
    if (p.page === "courses") return !!p.courseId;
    return true;
  });
}

export function placeLabel(w: Workspace, n: Navigation): { title: string; where: string } {
  const set = w.sets.find(s => s.id === n.selected);
  const course = w.courses.find(c => c.id === n.courseId);
  switch (n.page) {
    case "file-study": return { title: "Study lab lessons", where: "File lessons" };
    case "reader": return { title: "Lesson reader", where: "Desktop lessons" };
    case "study": return { title: set?.title ?? "Study session", where: (n.mode ?? "Study") + " in progress" };
    case "setup": return { title: set?.title ?? "Study set", where: "Choosing how to study" };
    case "editor": return { title: set?.title ?? "Study set", where: "Editing cards" };
    case "set": return { title: set?.title ?? "Study set", where: "Quick set" };
    case "sources": return { title: w.sources.find(s => s.id === n.sourceId)?.title ?? "Reading", where: n.sourcePage ? "Page " + n.sourcePage : "Reading" };
    case "quiz": {
      const run = w.assessmentRuns?.find(r => r.id === n.quizRunId);
      return { title: run?.title ?? "Question practice", where: run?.submitted === undefined ? "Practice in progress" : "Reviewed" };
    }
    default: return { title: course?.title ?? "Course", where: n.guideBlock ? "Guide item " + n.guideBlock : "Course" };
  }
}

// The guide item last open in each course's embedded Desk. Kept out of the URL
// so scrolling through a guide does not add a history entry per item.
const deskKey = "lumen.shell.desk.v1";
export function readDeskSpot(courseId: string, guideId: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(deskKey) || "{}")[courseId];
    return saved && saved.guide === guideId && typeof saved.spot === "string" ? saved.spot : null;
  } catch {
    return null;
  }
}
export function writeDeskSpot(courseId: string, guideId: string, spot: string) {
  try {
    const all = JSON.parse(localStorage.getItem(deskKey) || "{}");
    if (all[courseId]?.guide === guideId && all[courseId]?.spot === spot) return;
    localStorage.setItem(deskKey, JSON.stringify({ ...all, [courseId]: { guide: guideId, spot } }));
  } catch {
    /* The spot is a convenience; the guide still opens at its first item. */
  }
}
