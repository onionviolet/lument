import { defaults, type Mode, type Session, type Workspace } from "./model";
import { createSession } from "./engine";
import { todayOf } from "./today";

const modeNames: Mode[] = ["Flashcards", "Learn", "Test", "Write", "Spell", "Match"];
const key = (setId: string) => "lumen.set-mode." + setId;

// The mode last used for a set. Learn when nothing is stored or storage fails.
export function readSetMode(setId: string): Mode {
  try {
    const v = localStorage.getItem(key(setId));
    if (v && (modeNames as string[]).includes(v)) return v as Mode;
  } catch { /* Optional preference. */ }
  return "Learn";
}
export function hasSetMode(setId: string): boolean {
  try { return localStorage.getItem(key(setId)) !== null; } catch { return false; }
}
export function writeSetMode(setId: string, mode: Mode) {
  try { localStorage.setItem(key(setId), mode); } catch { /* Optional preference. */ }
}

// A short session in the remembered mode (Today deck cards).
export function quickSession(w: Workspace, setId: string, count = 10): Session {
  const mode = readSetMode(setId);
  return createSession(w, [setId], mode, { ...defaults, count });
}

// Number of this workspace's cards in the given sets that are due now.
export function dueCountIn(w: Workspace, setIds: string[], now = new Date()): number {
  return todayOf(w, now).due.filter((d) => setIds.includes(d.set.id)).reduce((n, d) => n + d.count, 0);
}

// The same mixed due review Today starts, or null when nothing is due.
export function dueReviewSession(w: Workspace, setIds?: string[], now = new Date()): Session | null {
  const due = todayOf(w, now).due.filter((d) => !setIds || setIds.includes(d.set.id));
  const count = due.reduce((n, d) => n + d.count, 0);
  if (!count) return null;
  return createSession(w, due.map((d) => d.set.id), "Learn", { ...defaults, filter: "due", count: Math.min(count, 20) }, now.getTime());
}

export type NextAction =
  | { kind: "missed"; count: number }
  | { kind: "due"; count: number }
  | { kind: "today" };

// One suggestion for the end of a session: misses first, then due cards, then Today.
export function nextAction(missed: number, due: number): NextAction {
  if (missed > 0) return { kind: "missed", count: missed };
  if (due > 0) return { kind: "due", count: due };
  return { kind: "today" };
}
