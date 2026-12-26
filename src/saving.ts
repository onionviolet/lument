// The rules for joining a change with work saved since. They compare whole records: one set, one note, one
// setting. Nothing is ever merged inside a record. When both sides touched the same one, the change is refused.
import { RECORD_KEYS } from "./db";
import type { Workspace } from "./model";

type Values = Record<string, unknown>;
const GONE = Symbol("gone");
interface Change { list: string; key: string; before: unknown; after: unknown }

const plain = (x: unknown): x is Values => !!x && typeof x === "object" && !Array.isArray(x);
export const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]));
};

/** The records of one part of the library by name. Undefined when it has to count as a single thing, such as a list that repeats an ID. */
function parts(list: string, x: unknown): Map<string, unknown> | undefined {
  if (list === "preferences") return plain(x) ? new Map(Object.entries(x)) : undefined;
  const key = RECORD_KEYS.get(list);
  if (!key) return undefined;
  if (x === undefined) return new Map();
  if (!Array.isArray(x)) return undefined;
  const all = new Map(x.map((y) => [String(key(y)), y]));
  return all.size === x.length ? all : undefined;
}
const touchedLists = (a: Workspace, b: Workspace) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a as unknown as Values)[k] !== (b as unknown as Values)[k]);

function changes(from: Workspace, to: Workspace, whole: ReadonlySet<string>): Change[] {
  return touchedLists(from, to).flatMap((list) => {
    const f = (from as unknown as Values)[list], t = (to as unknown as Values)[list], a = parts(list, f), b = parts(list, t);
    if (!a || !b || whole.has(list)) return same(f, t) ? [] : [{ list, key: "", before: f, after: t }];
    const out: Change[] = [];
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const before = a.has(key) ? a.get(key) : GONE, after = b.has(key) ? b.get(key) : GONE;
      if (!same(before, after)) out.push({ list, key, before, after });
    }
    return out;
  });
}

// Puts each name missing from `order` after the neighbor it follows in `other`, or at the end.
function weave(order: string[], other: string[], atEnd: boolean): string[] {
  const known = new Set(order), extra = other.filter((k) => !known.has(k));
  if (atEnd || !extra.length) return [...order, ...extra];
  const after = new Map<string | undefined, string[]>();
  let anchor: string | undefined;
  for (const k of other) if (known.has(k)) anchor = k; else after.set(anchor, [...(after.get(anchor) ?? []), k]);
  return [...(after.get(undefined) ?? []), ...order.flatMap((k) => [k, ...(after.get(k) ?? [])])];
}
const reordered = (a: string[], b: string[]) => {
  const inA = new Set(a), inB = new Set(b), x = a.filter((k) => inB.has(k)), y = b.filter((k) => inA.has(k));
  return x.some((k, i) => k !== y[i]);
};

// Every ID a record or anything inside it carries.
function idsIn(x: unknown, into: Set<string>) {
  if (Array.isArray(x)) x.forEach((y) => idsIn(y, into));
  else if (plain(x)) { if (typeof x.id === "string" && x.id) into.add(x.id); Object.values(x).forEach((y) => idsIn(y, into)); }
  return into;
}
// Whole IDs only, wherever they stand: a field, a key or a link in a note.
const mentions = (text: string, id: string) => {
  for (let i = text.indexOf(id); i >= 0; i = text.indexOf(id, i + 1)) if (!/[\w-]/.test(text[i - 1] ?? "") && !/[\w-]/.test(text[i + id.length] ?? "")) return true;
  return false;
};
/** The first change in `later` that uses something `removing` takes away. An item that only moves, such as into Recently deleted, isn't taken away. */
function usesRemoved(removing: Change[], later: Change[]): Change | undefined {
  const had = new Set<string>(), kept = new Set<string>();
  for (const c of removing) { idsIn(c.before, had); idsIn(c.after, kept); }
  const gone = [...had].filter((id) => !kept.has(id));
  if (!gone.length) return undefined;
  return later.find((c) => { if (c.after === GONE) return false; const text = JSON.stringify(c.after) ?? ""; return gone.some((id) => mentions(text, id)); });
}

// Cards and questions carry IDs that must stay unique across the whole library, not only inside their own set or collection.
function inside(list: string, x: unknown): string[] {
  const of = (all: unknown, kind: string) => (Array.isArray(all) ? all.flatMap((y) => (plain(y) && typeof y.id === "string" ? [kind + y.id] : [])) : []);
  if (!plain(x)) return [];
  if (list === "sets") return of(x.cards, "card/");
  if (list === "trash") return plain(x.item) ? of(x.item.cards, "card/") : [];
  if (list === "questionCollections") return of(x.items, "question/");
  if (list !== "questionDrafts") return [];
  try { return of(JSON.parse(String(x.body)).items, "question/"); } catch { return []; }
}
const newInside = (all: Change[]) => {
  const had = new Set(all.flatMap((c) => inside(c.list, c.before)));
  return all.flatMap((c) => inside(c.list, c.after).filter((id) => !had.has(id)).map((id) => ({ id, c })));
};
/** The change in `theirs` that brought in a card or question which `mine` brings in too. */
function broughtTwice(mine: Change[], theirs: Change[]): Change | undefined {
  const added = newInside(mine);
  if (!added.length) return undefined;
  const ids = new Set(added.map((x) => x.id));
  return newInside(theirs).find((x) => ids.has(x.id))?.c;
}

/** Puts the change from -> to onto `now`. Gives back the first thing both sides touched instead, when there is one. */
function apply(from: Workspace, to: Workspace, now: Workspace, addedLast: boolean): { value: Workspace } | { clash: Change } {
  // A list that repeats an ID in any of the three counts as one thing in all of them.
  const whole = new Set(touchedLists(from, to).filter((l) => [from, to, now].some((w) => !parts(l, (w as unknown as Values)[l]))));
  const mine = changes(from, to, whole), out: Values = { ...now }, lists = new Map<string, Map<string, unknown>>();
  for (const c of mine) {
    const current = whole.has(c.list) ? undefined : lists.get(c.list) ?? parts(c.list, out[c.list])!;
    if (current) lists.set(c.list, current);
    const there = current ? (current.has(c.key) ? current.get(c.key) : GONE) : (now as unknown as Values)[c.list];
    if (same(there, c.after)) continue;
    if (!same(there, c.before)) return { clash: { ...c, after: there } };
    if (!current) { if (c.after === undefined) delete out[c.list]; else out[c.list] = c.after; }
    else if (c.after === GONE) current.delete(c.key);
    else current.set(c.key, c.after);
  }
  for (const list of touchedLists(from, to)) {
    if (whole.has(list)) continue;
    const records = lists.get(list) ?? parts(list, out[list])!;
    if (list === "preferences") { out[list] = Object.fromEntries(records); continue; }
    const [f, t, o] = [from, to, now].map((w) => [...parts(list, (w as unknown as Values)[list])!.keys()]);
    const moved = reordered(f, t);
    if (moved && reordered(f, o) && reordered(t, o)) return { clash: { list, key: "", before: undefined, after: undefined } };
    const order = (moved ? weave(t, o, true) : weave(o, t, addedLast)).filter((k) => records.has(k));
    if (!order.length && (to as unknown as Values)[list] === undefined) delete out[list];
    else out[list] = order.map((k) => records.get(k));
  }
  return { value: out as unknown as Workspace };
}

// An ID that appears twice can't say which item is meant.
const counted = new WeakMap<unknown[], ReadonlyMap<string, number>>(), none: ReadonlyMap<string, number> = new Map();
/** How often each repeated name occurs in a list. Kept per list, because lists aren't changed in place. */
function repeats(all: unknown[], key: (x: any) => unknown): ReadonlyMap<string, number> {
  const known = counted.get(all);
  if (known) return known;
  const seen = new Set<string>(), twice = new Map<string, number>();
  for (const x of all) { const k = String(key(x)); if (seen.has(k)) twice.set(k, (twice.get(k) ?? 1) + 1); else seen.add(k); }
  const out = twice.size ? twice : none;
  counted.set(all, out);
  return out;
}
/** Whether more than one of the items that share an ID would change or go. */
function takesTwo(before: unknown[], after: unknown[], key: (x: any) => unknown): boolean {
  for (const k of repeats(before, key).keys()) {
    const mine = (x: unknown) => String(key(x)) === k, there = after.filter(mine);
    if (before.filter(mine).filter((x) => !there.some((y) => same(x, y))).length > 1) return true;
  }
  return false;
}
const INSIDE: Record<string, (x: any) => unknown> = { sets: (x) => x.cards, sources: (x) => x.revisions, questionCollections: (x) => x.items, questionDrafts: (x) => { try { return JSON.parse(x.body).items; } catch { return undefined; } } };
/** Whether a change can't tell items that share an ID apart, or would add one to the library. Clearing everything is fine. */
export function mixesTwins(from: Workspace, to: Workspace): boolean {
  const lists = touchedLists(from, to).filter((l) => RECORD_KEYS.has(l)), of = (w: Workspace, l: string) => { const x = (w as unknown as Values)[l]; return Array.isArray(x) ? x : []; };
  // Clearing also starts with fresh settings, which emptying a list doesn't.
  if (from.preferences !== to.preferences && [...RECORD_KEYS.keys()].every((l) => !of(to, l).length)) return false;
  return lists.some((list) => {
    const a = of(from, list), b = of(to, list), key = RECORD_KEYS.get(list)!, inner = INSIDE[list], had = repeats(a, key);
    if ([...repeats(b, key)].some(([k, n]) => n > (had.get(k) ?? 1)) || takesTwo(a, b, key)) return true;
    if (!inner) return false;
    const now = new Map(b.map((x) => [key(x), x])), old = new Set(a);
    return a.some((x) => { const y = now.get(key(x)); if (!y || y === x || old.has(y)) return false; const p = inner(x), q = inner(y); return Array.isArray(p) && Array.isArray(q) && takesTwo(p, q, (z) => z?.id); });
  });
}

const NAMES: Record<string, string> = {
  preferences: "a setting", ai: "the AI settings", sets: "a set", folders: "a folder", sources: "a source", notes: "a note", courses: "a course",
  questionCollections: "a question collection", questionDrafts: "a question draft", artifacts: "an AI draft", guides: "a study guide", guideProgress: "your place in a study guide",
  sessions: "a study session", assessmentRuns: "a practice run", reviews: "an answer", questionAttempts: "an answer", guideAttempts: "an answer", questionMarks: "a marked question", trash: "Recently deleted",
};
function nameOf(c: Change) {
  const x = [c.after, c.before].find(plain), title = [x?.title, plain(x?.item) ? x.item.title : undefined].find((t) => typeof t === "string" && t.trim());
  return title ? `“${title}”` : NAMES[c.list] ?? "something";
}

/** The things two libraries differ in, such as “Cells”, “Week 3 notes” and 2 more. */
export function whatChanged(from: Workspace, to: Workspace): string {
  const names = [...new Set(changes(from, to, new Set()).map(nameOf))], shown = names.slice(0, 3), more = names.length - shown.length;
  const all = more ? [...shown, `${more} more`] : shown;
  return all.length < 2 ? all.join() : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/**
 * A screen that isn't converted yet hands over a whole library, made from the one it was drawn with. Only the
 * records it changed go in, and only if nobody has touched them since. Otherwise nothing goes in, and `refused`
 * names what was in the way.
 */
export function fence(seen: Workspace, next: Workspace, now: Workspace): { value: Workspace } | { refused: string } {
  if (now === seen || next === seen) return { value: next === seen ? now : next };
  const joined = apply(seen, next, now, true);
  if ("clash" in joined) return { refused: nameOf(joined.clash) };
  const none = new Set<string>(), mine = changes(seen, next, none), theirs = changes(seen, now, none);
  const use = usesRemoved(mine, theirs) ?? usesRemoved(theirs, mine) ?? broughtTwice(mine, theirs);
  return use ? { refused: nameOf(use) } : joined;
}

/**
 * Takes back the change before -> after and keeps everything saved since. Undefined, and nothing changes, when
 * later work touched the same records or uses something this would remove.
 */
export function takeBack(before: Workspace, after: Workspace, now: Workspace): Workspace | undefined {
  if (now === after) return before;
  const back = apply(after, before, now, false);
  if ("clash" in back) return undefined;
  const none = new Set<string>(), mine = changes(after, before, none), later = changes(after, now, none);
  return usesRemoved(mine, later) || broughtTwice(mine, later) ? undefined : back.value;
}

/** What a change touched, down to one card, question or answer. Quick edits share one Undo only while this stays the same. */
export function places(from: Workspace, to: Workspace): string {
  return changes(from, to, new Set()).map(({ list, key, before, after }) => {
    if (!plain(before) || !plain(after)) return `${list}/${key}`;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== "updated" && !same(before[k], after[k])).flatMap((k) => {
      const a = before[k], b = after[k];
      // Such as the answers of one guide, each under its own name.
      if (plain(a) && plain(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => !same(a[n], b[n])).map((n) => `${list}/${key}/${k}/${n}`);
      if (!Array.isArray(a) || !Array.isArray(b) || ![...a, ...b].every((x) => plain(x) && typeof x.id === "string")) return `${list}/${key}/${k}`;
      const old = new Map((a as { id: string }[]).map((x) => [x.id, x])), now = new Set((b as { id: string }[]).map((x) => x.id));
      return [...(b as { id: string }[]).filter((x) => !same(old.get(x.id), x)), ...(a as { id: string }[]).filter((x) => !now.has(x.id))].map((x) => `${list}/${key}/${k}/${x.id}`);
    }).join();
  }).join();
}
