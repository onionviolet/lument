import { defaults, type Mode, type Options, type Session, type Workspace } from "./model";
import { createSession, filtered, makeQuestion } from "./engine";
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

const optionsKey = (setId: string, mode: Mode) => `lumen.set-options.${setId}.${mode}`;
const usual = (mode: Mode): Options => ({ ...defaults, types: mode === "Learn" ? ["flash", "choice", "typed"] : defaults.types });
/** How this set was last practiced in this mode, on this device. The usual choices when nothing was changed. */
export function readSetOptions(setId: string, mode: Mode): Options {
  const base = usual(mode);
  try {
    const v = JSON.parse(localStorage.getItem(optionsKey(setId, mode)) ?? "null");
    if (!v || typeof v !== "object") return base;
    const next = Object.fromEntries(Object.entries(base).map(([k, was]) => [k, typeof v[k] === typeof was && Array.isArray(v[k]) === Array.isArray(was) ? v[k] : was])) as unknown as Options;
    return next.types.length ? next : base;
  } catch { return base; }
}
export function writeSetOptions(setId: string, mode: Mode, o: Options) {
  try {
    if (JSON.stringify({ ...usual(mode), ...o }) === JSON.stringify(usual(mode))) localStorage.removeItem(optionsKey(setId, mode));
    else localStorage.setItem(optionsKey(setId, mode), JSON.stringify(o));
  } catch { /* Optional preference. */ }
}
/** Learn asks each card in the ways that were picked, in turn. */
export function sessionWith(w: Workspace, setIds: string[], mode: Mode, o: Options): Session {
  const s = createSession(w, setIds, mode, o), cards = filtered(w, setIds, o);
  return mode === "Learn" ? { ...s, questions: s.questions.map((q, i) => makeQuestion(q.card, cards, o, o.types[i % o.types.length])) } : s;
}
/** One press: this set, this mode, the way it was done last time. Choices that leave no cards today, such as only missed ones, give way to all cards. */
export function startNow(w: Workspace, setId: string, mode: Mode): Session {
  const o = readSetOptions(setId, mode), s = sessionWith(w, [setId], mode, o);
  return s.questions.length ? s : sessionWith(w, [setId], mode, { ...o, filter: "all" });
}
/** Started and never answered or moved on in, so nothing is lost by starting anew. */
export const untouched = (s: Session) => !s.done && !s.index && !s.flipped && !s.attempts.length && !s.matched.length && !Object.keys(s.responses).length;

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
