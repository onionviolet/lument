// Joins a board to the parts of Lumen that already grade answers, keep attempts and decide when a question returns.
// The kept questions on a board are an ordinary question collection, so they also show up in Lumen's own practice.
import { answerRun, blankFor, checkPractice, newItem, questionReview, recordSourceReview, startRun, saveCollection, type ChoiceItem, type QuestionSource } from "../assessment";
import type { Source, SourceRevision, Workspace } from "../model";
import { findLoosely, sentenceAt } from "./anchor";
import { cardsOf, same, type Board, type Card } from "./model";

export const collectionOf = (boardId: string) => "board:" + boardId;

/** A short name for a text. The same words give the same name on every device. */
export function nameOf(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const plain = (text: string) => text.replace(/\{\{([^{}|\n]+)\|[^{}|\n]*\|[^{}|\n]*\}\}/g, "$1");
/** The exact piece of a card's text that holds the quoted words. When the words are broken up by signs, the whole paragraph. */
export function rawExcerpt(raw: string, quote: string): string | undefined {
  const at = findLoosely(raw, quote);
  if (at) return raw.slice(at.start, at.end);
  return raw.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && findLoosely(plain(p), quote));
}

export interface Hideable { sentence: string; excerpt: string; at: { start: number; end: number } }
/** The sentence around some words, when those words can be hidden in it: inside one sentence, and not most of it. */
export function hideable(text: string, at: { start: number; end: number }, saved: string): Hideable | undefined {
  const s = sentenceAt(text, at.start), sentence = text.slice(s.start, s.end), excerpt = rawExcerpt(saved, sentence);
  if (!excerpt || at.end > s.end || (at.end - at.start) / (s.end - s.start) > 0.6) return undefined;
  return { sentence, excerpt, at: { start: at.start - s.start, end: at.end - s.start } };
}

const titleOf = (board: Board, card: Card) => card.title || `${card.kind === "note" ? "Note" : "Text"} on ${board.title}`;
/** What a question made from this card points back to: the library source it was opened from, or the card itself. */
export function sourceFor(w: Workspace, board: Board, card: Card, excerpt: string): QuestionSource {
  const text = card.text ?? "";
  const kept = card.source && w.sources.find((s) => s.id === card.source!.id)?.revisions.find((r) => r.id === card.source!.revision);
  if (kept?.text.includes(excerpt)) return { id: card.source!.id, revision: card.source!.revision, title: titleOf(board, card), excerpt };
  return { id: `board:${board.id}:${card.id}`, revision: nameOf(text), title: titleOf(board, card), excerpt };
}
/** Makes sure every passage a kept question points to is in the library, also on a device that only got the board. */
function withSources(w: Workspace, board: Board, items: ChoiceItem[]): Workspace {
  let sources = w.sources;
  for (const { source: q } of items) {
    const old = sources.find((s) => s.id === q.id);
    if (old?.revisions.some((r) => r.id === q.revision && r.text.includes(q.excerpt))) continue;
    if (old?.revisions.some((r) => r.id === q.revision)) throw new Error("The passage behind this question reads differently here.");
    const card = board.cards.find((c) => (c.source?.id ?? `board:${board.id}:${c.id}`) === q.id || `board:${board.id}:${c.id}` === q.id);
    const same = card?.text !== undefined && (nameOf(card.text) === q.revision || card.source?.revision === q.revision) && card.text.includes(q.excerpt);
    const now = Date.now();
    const revision: SourceRevision = { id: q.revision, text: same ? card!.text! : q.excerpt, original: same ? card!.text! : q.excerpt, name: q.title, modified: now, created: now };
    const next: Source = old
      ? { ...old, revisions: [...old.revisions, revision], current: old.id.startsWith("board:") ? revision.id : old.current }
      : { id: q.id, title: q.title, location: "Study board: " + board.title, author: "", kind: "text", revisions: [revision], current: revision.id, missing: false };
    sources = old ? sources.map((s) => (s === old ? next : s)) : [...sources, next];
  }
  return sources === w.sources ? w : { ...w, sources };
}
export const keptQuestions = (board: Board) => cardsOf(board).filter((c) => c.kind === "question" && c.question && !c.proposed);
/** The board's kept questions, written to its question collection. Run after every change, so undo and other devices' edits follow. */
export function withQuestions(w: Workspace, board: Board): Workspace {
  const items = board.gone ? [] : keptQuestions(board).map((c) => c.question!.item), id = collectionOf(board.id);
  const old = w.questionCollections?.find((c) => c.id === id);
  const bare = (q: ChoiceItem) => ({ ...q, revision: 0, meta: undefined });
  if (!items.length) return old ? { ...w, questionCollections: w.questionCollections!.filter((c) => c !== old) } : w;
  if (old && old.title === board.title && same(old.items.map(bare), items.map(bare))) return w;
  return saveCollection(withSources(w, board, items), { id, title: board.title, items, updated: Date.now() });
}

// ---- Making questions ----
/** A question the learner makes by hiding words of a sentence. No AI: the answer is the hidden words. */
export function hideWords(source: QuestionSource, sentence: string, at: { start: number; end: number }): ChoiceItem {
  const answer = sentence.slice(at.start, at.end).trim();
  const lead = sentence.slice(at.start, at.end).length - sentence.slice(at.start, at.end).trimStart().length;
  const from = at.start + lead, item = blankFor("fill-blank", source);
  const key = crypto.randomUUID();
  return { ...item, prompt: (sentence.slice(0, from) + BLANK + sentence.slice(from + answer.length)).trim(), options: [{ id: key, text: answer, rationale: "" }], key: [key],
    explanation: sentence.trim(), meta: { status: "reviewed", keyOrigin: "learner" } };
}
export const BLANK = "____";

export interface AskedQuestion { quote: string; ask: string; options?: string[]; answer: string; why: string }
/** An AI's question, still a draft. The learner tries it, sees the key beside the sentence, and only then keeps it. */
export function askedItem(source: QuestionSource, q: AskedQuestion): ChoiceItem {
  const choice = !!q.options?.length, item = choice ? newItem(source) : blankFor("fill-blank", source);
  const texts = choice ? q.options! : [q.answer], options = texts.map((text) => ({ id: crypto.randomUUID(), text, rationale: "" }));
  return { ...item, prompt: q.ask, options, key: [options[texts.indexOf(q.answer)].id], explanation: q.why, meta: { status: "draft", keyOrigin: "agent" } };
}
/** The learner checked the key against the sentence. */
export const checkedByLearner = (item: ChoiceItem): ChoiceItem =>
  recordSourceReview(item, "learner", new Date().toISOString().slice(0, 10), "Tried on the board, then checked beside the quoted sentence");

/** Words hidden while reading in the library. They are an ordinary question collection, one for each reading. */
export const hiddenIn = (sourceId: string) => "reading:" + sourceId;
export function hideInReading(w: Workspace, source: Source, revision: string, { sentence, excerpt, at }: Hideable, page?: number): Workspace {
  const id = hiddenIn(source.id), old = w.questionCollections?.find((c) => c.id === id);
  const item = hideWords({ id: source.id, revision, title: source.title, excerpt, ...(page ? { page } : {}) }, sentence, at);
  if (old?.items.some((q) => q.prompt === item.prompt && q.source.excerpt === excerpt)) throw new Error("Those words are hidden already.");
  return saveCollection(w, { id, title: source.title, items: [...(old?.items ?? []), item], updated: Date.now() });
}

// ---- Answering ----
/** Records an answer the way every other question in Lumen is recorded. */
export function answer(w: Workspace, board: Board, item: ChoiceItem, response: string[], runId?: string): { w: Workspace; correct: boolean; runId: string } {
  const saved = w.questionCollections?.find((c) => c.id === collectionOf(board.id));
  const q = saved?.items.find((x) => x.id === item.id);
  if (!saved || !q) throw new Error("Keep this question first.");
  let next = w, run = runId && w.assessmentRuns?.some((r) => r.id === runId && r.items.some((x) => x.id === q.id)) ? runId : undefined;
  if (!run) { next = startRun(w, saved, "practice", [q]); run = next.assessmentRuns!.at(-1)!.id; }
  next = checkPractice(answerRun(next, run, q.id, response), run, q.id);
  return { w: next, correct: next.questionAttempts!.at(-1)!.correct, runId: run };
}
export type Standing = "new" | "missed" | "due" | "helped" | "right";
/** Where a question stands: never answered, missed last time, time to try again, right only with help, or right. */
export function standing(w: Workspace, item: ChoiceItem, now = Date.now()): Standing {
  const last = (w.questionAttempts ?? []).filter((a) => a.snapshot.id === item.id).at(-1);
  if (!last) return "new";
  if (!last.correct) return "missed";
  // Right just after seeing the answer proves little, so it comes back a day later.
  if (last.assistance !== "none") return now - last.time < 86_400_000 ? "helped" : "due";
  return questionReview(w, item, now).isDue ? "due" : "right";
}
/** What a round asks, missed ones first. */
export function round(w: Workspace, board: Board, now = Date.now()): Card[] {
  const order: Standing[] = ["missed", "due", "new"];
  return keptQuestions(board).map((c) => ({ c, s: order.indexOf(standing(w, c.question!.item, now)) })).filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.c.place.y - b.c.place.y || a.c.place.x - b.c.place.x).map((x) => x.c);
}
