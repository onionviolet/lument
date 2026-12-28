// A study board: readings, notes, questions, words, pictures and drafts laid out on one canvas.
// Every field of every card carries its own time stamp, so two devices can change the same board apart from each
// other and still end up with the same one. Nothing here knows about the screen.
import { isRef, isDataUrl } from "../media";
import { validateItem, type ChoiceItem } from "../assessment";

export const CARD_KINDS = ["reading", "note", "question", "word", "picture", "draft", "answer", "label", "sketch", "ink"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
/** Who wrote it. Anything but "you" came from an AI tool and says so for good. */
export type By = "you" | "claude" | "chatgpt" | "gemini";
export const AUTHORS: readonly By[] = ["you", "claude", "chatgpt", "gemini"];
/** What AI may do on this board. "feedback": hints and comments, never an answer or a rewrite. */
export type AIHelp = "off" | "feedback" | "full";

export interface Place { x: number; y: number; w: number; h: number }
/** Where a card came from: another card, and the exact words in it when there were any. */
export interface From { card: string; quote?: string; before?: string; after?: string }
export interface WordData { text: string; reading: string; meaning: string; sentence?: string }
export interface PictureWord { text: string; box: [number, number, number, number] }
export interface PictureData { src: string; width: number; height: number; alt: string; lines?: { text: string; marks: PictureWord[] }[] }
export interface QuestionData {
  item: ChoiceItem;
  /** What the learner answered before the key was checked. Counted only once the question is kept. */
  tried?: string[];
}
export interface DraftData { ask: string; limit?: number; unit?: "words" | "characters"; version: number }
export interface AskData { kind: string; words: string }
export const INK_COLORS = ["black", "red", "blue", "marker"] as const;
/** One stroke of the pen. Its card's `place` is where it lies on the card it was drawn on, which `from` names, with the words under it when there were any. */
export interface InkData {
  /** x and y in turns, from the stroke's own corner. */
  points: number[];
  color: (typeof INK_COLORS)[number];
  size: number;
  /** Where the words or the picture under it stood when it was drawn, and how tall the words or how wide the picture. The stroke moves and grows along with them. */
  at: [x: number, y: number, size: number];
}

/** The parts of a card that change and merge on their own. */
export interface CardFields {
  place: Place;
  title?: string;
  text?: string;
  from?: From[];
  by?: By;
  /** Set while an AI's card waits for the learner to keep it or throw it away. */
  proposed?: boolean;
  source?: { id: string; revision: string };
  question?: QuestionData;
  word?: WordData;
  picture?: PictureData;
  draft?: DraftData;
  ask?: AskData;
  ink?: InkData;
  gone?: boolean;
}
export type FieldName = keyof CardFields;
export const FIELD_NAMES: readonly FieldName[] = ["place", "title", "text", "from", "by", "proposed", "source", "question", "word", "picture", "draft", "ask", "ink", "gone"];
export interface Card extends CardFields { id: string; kind: CardKind; at: Record<string, string> }

export interface BoardFields { title: string; ai: AIHelp; gone?: boolean }
const BOARD_FIELDS = ["title", "ai", "gone"] as const;
export interface Board extends BoardFields { id: string; made: number; cards: Card[]; at: Record<string, string> }

// ---- Stamps ----
// Milliseconds, a counter and the device, written so that plain text order is time order. The counter keeps edits made
// in the same millisecond in order, and a stamp is never older than one already seen, whatever the clock says.
const STAMP = /^\d{13}-[0-9a-z]{4}-[0-9a-z]{4,16}$/;
let last = { ms: 0, n: 0 };
export function stamp(device: string, now = Date.now()): string {
  last = now > last.ms ? { ms: now, n: 0 } : { ms: last.ms, n: last.n + 1 };
  if (last.n > 0xfffff) last = { ms: last.ms + 1, n: 0 };
  return `${String(last.ms).padStart(13, "0")}-${last.n.toString(36).padStart(4, "0")}-${device}`;
}
/** Remembers the newest stamp in a board from elsewhere, so the next edit here counts as later. A clock set days ahead is not followed. */
export function noticeStamps(board: Board, now = Date.now()) {
  for (const at of [board.at, ...board.cards.map((c) => c.at)]) for (const s of Object.values(at)) {
    const ms = Number(s.slice(0, 13)), n = parseInt(s.slice(14, 18), 36);
    if (ms > now + 86_400_000) continue;
    if (ms > last.ms || (ms === last.ms && n > last.n)) last = { ms, n };
  }
}

// ---- Changing ----
export type CardChange = { id: string; kind?: CardKind; set: Partial<CardFields> };
const live = (value: unknown) => value !== undefined;
/** Writes the given fields and stamps them. A card that isn't there yet is added when its kind is given. */
export function changeCards(board: Board, changes: CardChange[], device: string): Board {
  let cards = board.cards, touched = false;
  for (const { id, kind, set } of changes) {
    const i = cards.findIndex((c) => c.id === id);
    if (i < 0) {
      if (!kind || !set.place) continue;
      const at: Record<string, string> = {}, s = stamp(device);
      for (const f of FIELD_NAMES) if (live(set[f])) at[f] = s;
      cards = [...cards, { ...set, place: set.place, id, kind, at }];
      touched = true;
      continue;
    }
    const card = cards[i], names = FIELD_NAMES.filter((f) => f in set && !same(card[f], set[f]));
    if (!names.length) continue;
    const s = stamp(device), next = { ...card, at: { ...card.at } } as Card & Record<string, unknown>;
    for (const f of names) {
      if (live(set[f])) next[f] = set[f] as never; else delete next[f];
      next.at[f] = s;
    }
    cards = cards.map((c, j) => (j === i ? next : c));
    touched = true;
  }
  return touched ? { ...board, cards } : board;
}
export function changeBoard(board: Board, set: Partial<BoardFields>, device: string): Board {
  const names = BOARD_FIELDS.filter((f) => f in set && board[f] !== set[f]);
  if (!names.length) return board;
  const s = stamp(device), next = { ...board, at: { ...board.at } } as Board & Record<string, unknown>;
  for (const f of names) { if (live(set[f])) next[f] = set[f] as never; else delete next[f]; next.at[f] = s; }
  return next;
}
export const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
export const cardsOf = (board: Board) => board.cards.filter((c) => !c.gone);
/** The cards to draw, and the strokes on each. A sketch is a card made of strokes alone, so one with none left isn't there. */
export function withInk(board: Board, before?: ReadonlyMap<string, Card[]>): { cards: Card[]; ink: Map<string, Card[]> } {
  const all = cardsOf(board), ink = new Map<string, Card[]>();
  for (const c of all) if (c.kind === "ink" && c.ink && c.from?.[0]) { const on = c.from[0].card, list = ink.get(on); if (list) list.push(c); else ink.set(on, [c]); }
  // The same strokes stay the same list, so a card whose ink didn't change isn't drawn again.
  if (before) for (const [id, list] of ink) { const was = before.get(id); if (was?.length === list.length && was.every((c, i) => c === list[i])) ink.set(id, was); }
  return { cards: all.filter((c) => c.kind !== "ink" && (c.kind !== "sketch" || ink.has(c.id))), ink };
}

// ---- Merging ----
// For each field the later stamp wins. Taking the same board twice, or two boards in either order, gives the same result.
const newer = (a: string | undefined, b: string | undefined) => (b ?? "") > (a ?? "");
function mergeFields<T extends { at: Record<string, string> }>(a: T, b: T, names: readonly string[]): T {
  const from = a as T & Record<string, unknown>, other = b as T & Record<string, unknown>;
  let next: (T & Record<string, unknown>) | undefined;
  for (const f of names) {
    if (!newer(a.at[f], b.at[f])) continue;
    next ??= { ...from, at: { ...a.at } };
    if (other[f] === undefined) delete (next as Record<string, unknown>)[f]; else (next as Record<string, unknown>)[f] = other[f];
    next.at[f] = b.at[f];
  }
  return next ?? a;
}
export function mergeBoards(a: Board, b: Board): Board {
  if (a.id !== b.id) throw new Error("These are two different boards.");
  const top = mergeFields(a, b, BOARD_FIELDS);
  const mine = new Map(a.cards.map((c) => [c.id, c])), theirs = new Map(b.cards.map((c) => [c.id, c]));
  let moved = top !== a;
  const cards = a.cards.map((c) => {
    const o = theirs.get(c.id);
    const next = o ? mergeFields(c, o, FIELD_NAMES) : c;
    if (next !== c) moved = true;
    return next;
  });
  for (const c of b.cards) if (!mine.has(c.id)) { cards.push(c); moved = true; }
  // Both devices list the cards the same way, whichever they saw first.
  return moved ? { ...top, cards: [...cards].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)) } : a;
}

// ---- Undo ----
export interface Step { board: string; before: Board; after: Board; says: string }
/** Puts back what a step changed, field by field. Anything that reads differently now than the step left it stays. */
export function takeBackStep(now: Board, step: Step, device: string): Board {
  const was = new Map(step.before.cards.map((c) => [c.id, c])), is = new Map(now.cards.map((c) => [c.id, c]));
  const changes: CardChange[] = [];
  for (const after of step.after.cards) {
    const before = was.get(after.id), current = is.get(after.id);
    if (before === after || !current) continue;
    if (!before) { if (!current.gone) changes.push({ id: after.id, set: { gone: true } }); continue; }
    const set: Partial<CardFields> = {};
    for (const f of FIELD_NAMES)
      if (before.at[f] !== after.at[f] && same(current[f], after[f])) (set as Record<string, unknown>)[f] = before[f];
    if (Object.keys(set).length) changes.push({ id: after.id, set });
  }
  let next = changeCards(now, changes, device);
  const top: Partial<BoardFields> = {};
  for (const f of BOARD_FIELDS) if (step.before.at[f] !== step.after.at[f] && now[f] === step.after[f]) (top as Record<string, unknown>)[f] = step.before[f];
  if (Object.keys(top).length) next = changeBoard(next, top, device);
  return next;
}

export function newBoard(title: string, device: string, ai: AIHelp = "full", id: string = crypto.randomUUID()): Board {
  const s = stamp(device);
  return { id, title, ai, made: Date.now(), cards: [], at: { title: s, ai: s } };
}

// ---- Checking a board from a backup or another device ----
const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 2_000_000) => typeof v === "string" && v.length <= max;
const opt = (v: unknown, ok: (v: any) => boolean) => v === undefined || ok(v);
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
const only = (v: Record<string, unknown>, names: readonly string[]) => Object.keys(v).every((k) => names.includes(k));
const stamps = (v: unknown, names: readonly string[]) => obj(v) && Object.entries(v).every(([k, s]) => names.includes(k) && typeof s === "string" && STAMP.test(s));
const validQuestion = (v: unknown) => {
  if (!obj(v) || !only(v, ["item", "tried"]) || !opt(v.tried, (t) => Array.isArray(t) && t.every((x) => text(x)))) return false;
  try { validateItem(v.item); return true; } catch { return false; }
};
export function validBoard(v: unknown, media: (ref: string) => boolean = (r) => isRef(r) || isDataUrl(r)): v is Board {
  if (!obj(v) || !only(v, ["id", "title", "ai", "gone", "made", "cards", "at"]) || !text(v.id, 100) || !v.id || !text(v.title, 500) ||
      !["off", "feedback", "full"].includes(v.ai) || !num(v.made / 1e6) || !opt(v.gone, (g) => typeof g === "boolean") || !stamps(v.at, BOARD_FIELDS) ||
      !Array.isArray(v.cards) || new Set(v.cards.map((c: any) => c?.id)).size !== v.cards.length) return false;
  return v.cards.every((c: any) => obj(c) && only(c, ["id", "kind", "at", ...FIELD_NAMES]) && text(c.id, 100) && !!c.id && CARD_KINDS.includes(c.kind) && stamps(c.at, FIELD_NAMES) &&
    obj(c.place) && only(c.place, ["x", "y", "w", "h"]) && num(c.place.x) && num(c.place.y) && num(c.place.w) && num(c.place.h) && c.place.w > 0 && c.place.h >= 0 &&
    opt(c.title, (t) => text(t, 1000)) && opt(c.text, (t) => text(t)) && opt(c.by, (b) => AUTHORS.includes(b)) &&
    opt(c.proposed, (p) => typeof p === "boolean") && opt(c.gone, (g) => typeof g === "boolean") &&
    opt(c.from, (f) => Array.isArray(f) && f.every((x) => obj(x) && only(x, ["card", "quote", "before", "after"]) && text(x.card, 100) && opt(x.quote, (q) => text(q, 20_000)) && opt(x.before, (q) => text(q, 200)) && opt(x.after, (q) => text(q, 200)))) &&
    opt(c.source, (s) => obj(s) && only(s, ["id", "revision"]) && text(s.id, 200) && text(s.revision, 200)) &&
    opt(c.question, validQuestion) &&
    opt(c.word, (w) => obj(w) && only(w, ["text", "reading", "meaning", "sentence"]) && text(w.text, 200) && text(w.reading, 500) && text(w.meaning, 5000) && opt(w.sentence, (s) => text(s, 2000))) &&
    opt(c.picture, (p) => obj(p) && only(p, ["src", "width", "height", "alt", "lines"]) && text(p.src, 60_000_000) && media(p.src) && num(p.width) && num(p.height) && text(p.alt, 2000) &&
      opt(p.lines, (l) => Array.isArray(l) && l.every((x) => obj(x) && text(x.text, 5000) && Array.isArray(x.marks) && x.marks.every((m: any) => obj(m) && text(m.text, 200) && Array.isArray(m.box) && m.box.length === 4 && m.box.every(num))))) &&
    opt(c.draft, (d) => obj(d) && only(d, ["ask", "limit", "unit", "version"]) && text(d.ask, 20_000) && opt(d.limit, (n) => num(n) && n > 0) && opt(d.unit, (u) => u === "words" || u === "characters") && num(d.version)) &&
    opt(c.ink, (i) => obj(i) && only(i, ["points", "color", "size", "at"]) && Array.isArray(i.points) && i.points.length >= 2 && i.points.length <= 40_000 && i.points.length % 2 === 0 && i.points.every(num) &&
      INK_COLORS.includes(i.color) && num(i.size) && i.size > 0 && Array.isArray(i.at) && i.at.length === 3 && i.at.every(num)) && (c.kind !== "ink" || c.from?.length === 1) &&
    opt(c.ask, (a) => obj(a) && only(a, ["kind", "words"]) && text(a.kind, 50) && text(a.words, 20_000)));
}
