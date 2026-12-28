// Open tabs. A tab is one thing you work in: a reading, a note, a board, a card set and its practice, a quiz, a guide
// or a course. Pages for finding things share one tab, so they never pile up. Today is always first and stays.
// Tabs belong to this device. They hold places, never work: closing one loses nothing.
import { validPosition, type Navigation } from "../course-workspace";
import type { Workspace } from "../model";

export interface Tab { key: string; at: Navigation; /** How far down it was read. */ y?: number; /** When it was last in front. */ used: number }
export interface Tabs { list: Tab[]; open: string }

export const TODAY = "today", BROWSE = "browse", MOST = 20;
const today = (): Tab => ({ key: TODAY, at: { page: "home" }, used: 0 });
export const noTabs = (): Tabs => ({ list: [today()], open: TODAY });

/** Two places in the same thing have the same key, so moving through a reading stays in its tab. */
export function tabKey(n: Navigation): string {
  if (n.page === "home") return TODAY;
  if (n.page === "board") return n.boardId ? "board:" + n.boardId : BROWSE;
  if (n.page === "file-study" || n.page === "reader") return n.page;
  if (n.quizRunId && ["quiz", "questions", "courses"].includes(n.page)) return "quiz:" + n.quizRunId;
  if (["set", "setup", "study", "editor"].includes(n.page)) return n.selected ? "set:" + n.selected : n.sessionId ? "session:" + n.sessionId : BROWSE;
  if (n.page === "sources") return n.studyFileId ? "file:" + n.studyFileId : n.sourceId ? "source:" + n.sourceId : n.noteId ? "note:" + n.noteId : BROWSE;
  if (n.page === "courses" && n.courseId) return "course:" + n.courseId;
  if (n.page === "guides" && n.guideId) return "guide:" + n.guideId;
  return BROWSE;
}

/** Asks for the thing itself rather than a spot in it, so an open tab should come back as it was left. */
export function asksForThing(n: Navigation): boolean {
  // A list is not a thing. It shares its tab with the other pages for finding things.
  if (tabKey(n) === BROWSE) return false;
  if (n.page === "set" || (n.page === "board" && n.boardId)) return true;
  if (n.page === "sources") return !!tabKey(n).match(/^(source|note|file):/) && !n.sourcePage && !n.sourceRevision && !n.assignmentId && !n.quizRunId && !n.studyFileRevisionId && !(n.sourceId && n.noteId);
  return n.page === "guides" && !n.guideBlock;
}

const same = (a: Navigation, b: Navigation) => JSON.stringify(Object.entries(a).filter(([, v]) => v !== undefined).sort()) === JSON.stringify(Object.entries(b).filter(([, v]) => v !== undefined).sort());

/**
 * The learner is now at `n`. Its tab comes to the front, or a new one opens beside the tab they came from.
 * `back` is set when that tab was already open somewhere else in the same thing and should be shown as it was left.
 */
export function arrive(t: Tabs, n: Navigation, now = Date.now()): { tabs: Tabs; back?: Tab } {
  const key = tabKey(n), old = t.list.find((x) => x.key === key);
  if (old && t.open === key) return { tabs: same(old.at, n) ? t : { ...t, list: t.list.map((x) => (x === old ? { ...x, at: n } : x)) } };
  if (old) {
    const back = asksForThing(n) && !same(old.at, n), at = back ? old.at : n, y = back || same(old.at, n) ? old.y : undefined, next = { key, at, used: now, ...(y ? { y } : {}) };
    return { tabs: { open: key, list: t.list.map((x) => (x === old ? next : x)) }, ...(back ? { back: next } : {}) };
  }
  const list = [...t.list];
  list.splice(list.findIndex((x) => x.key === t.open) + 1, 0, { key, at: n, used: now });
  while (list.length > MOST) list.splice(list.indexOf(list.filter((x) => x.key !== TODAY && x.key !== key).sort((a, b) => a.used - b.used)[0]), 1);
  return { tabs: { open: key, list } };
}

/** Closes a tab. `show` is the tab to bring to the front, when the closed one was there: the one used last. */
export function close(t: Tabs, key: string): { tabs: Tabs; show?: Tab } {
  if (key === TODAY || !t.list.some((x) => x.key === key)) return { tabs: t };
  const list = t.list.filter((x) => x.key !== key);
  if (t.open !== key) return { tabs: { ...t, list } };
  const show = [...list].sort((a, b) => b.used - a.used)[0];
  return { tabs: { list, open: show.key }, show };
}
/** Puts a tab at another place in the row. Today stays first. */
export function move(t: Tabs, key: string, to: number): Tabs {
  const from = t.list.findIndex((x) => x.key === key), at = Math.max(1, Math.min(to, t.list.length - 1));
  if (from < 1 || from === at) return t;
  const list = [...t.list];
  list.splice(at, 0, ...list.splice(from, 1));
  return { ...t, list };
}
export const scrolled = (t: Tabs, key: string, y: number): Tabs => (t.list.some((x) => x.key === key && (x.y ?? 0) !== y) ? { ...t, list: t.list.map((x) => (x.key === key ? { ...x, y } : x)) } : t);

/** Is what this place shows still there? A deleted set or a removed board has no tab. */
export function isLive(w: Workspace, n: Navigation): boolean {
  const has = (list: readonly { id: string }[] | undefined, id?: string) => !!id && !!list?.some((x) => x.id === id);
  if (n.page === "board") return !n.boardId || !!w.boards?.some((b) => b.id === n.boardId && !b.gone);
  if (n.quizRunId && tabKey(n).startsWith("quiz:")) return has(w.assessmentRuns, n.quizRunId);
  if (["set", "setup", "editor"].includes(n.page)) return has(w.sets, n.selected);
  if (n.page === "study") return has(w.sessions, n.sessionId);
  if (n.page === "sources") return n.studyFileId ? has(w.studyFiles, n.studyFileId) : n.sourceId ? has(w.sources, n.sourceId) : !n.noteId || has(w.notes, n.noteId);
  if (n.page === "courses") return !n.courseId || has(w.courses, n.courseId);
  if (n.page === "guides") return !n.guideId || has(w.guides, n.guideId);
  return true;
}
/** A set whose practice was cleared falls back to the set itself. The open tab is left to the page, which says what is missing. */
export function prune(w: Workspace, t: Tabs): Tabs {
  const list = t.list.flatMap((x) => {
    if (x.key === t.open || isLive(w, x.at)) return [x];
    const set: Navigation = { page: "set", selected: x.at.selected, courseId: x.at.courseId };
    return x.at.page === "study" && isLive(w, set) ? [{ ...x, at: set, y: undefined }] : [];
  });
  return list.length === t.list.length && list.every((x, i) => x === t.list[i]) ? t : { ...t, list };
}

const KEY = "lumen.tabs.v1";
export function readTabs(): Tabs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as Tabs | null;
    if (!raw || !Array.isArray(raw.list)) return noTabs();
    const seen = new Set([TODAY]), list = [today()];
    for (const x of raw.list) {
      if (!x || !validPosition(x.at)) continue;
      const key = tabKey(x.at);
      if (seen.has(key) || list.length >= MOST) continue;
      seen.add(key);
      list.push({ key, at: x.at, used: Number.isFinite(x.used) ? x.used : 0, ...(Number.isFinite(x.y) && x.y! > 0 ? { y: x.y } : {}) });
    }
    return { list, open: seen.has(raw.open) ? raw.open : TODAY };
  } catch { return noTabs(); }
}
export function writeTabs(t: Tabs) {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* Tabs are a convenience. The work is in the library. */ }
}
