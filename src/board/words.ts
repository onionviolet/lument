// Finds the Chinese word at a place in a text, with its reading in that sentence.
import { pinyin } from "pinyin-pro";
import { chineseSense, rankSenses, type ChineseDictionary } from "../chinese-dictionary";
import { newCard, newSet, type SetData, type Workspace } from "../model";
import { sentenceAt } from "./anchor";
import { cardsOf, type Board, type WordData } from "./model";

export interface FoundWord { text: string; start: number; end: number; reading: string; senses: { text: string; reading: string }[]; parts: { text: string; reading: string; meaning: string }[]; sentence: string; from: "lesson" | "dictionary" | "none" }
export type Notes = ReadonlyMap<string, { reading: string; meaning: string }>;
const han = /\p{Script=Han}/u;
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });

/** The {{word|reading|meaning}} notes a lesson brings with it. */
export function notesIn(text: string): Notes {
  const notes = new Map<string, { reading: string; meaning: string }>();
  for (const m of text.matchAll(/\{\{([^{}|\n]+)\|([^{}|\n]+)\|([^{}|\n]+)\}\}/g)) notes.set(m[1].trim(), { reading: m[2].trim(), meaning: m[3].trim() });
  return notes;
}
/** The reading of a stretch of text, taken from the whole run of characters around it, so 长 in 长大 is not read as in 很长. */
function readingOf(sentence: string, start: number, end: number): string {
  let a = start, b = end;
  while (a > 0 && han.test(sentence[a - 1])) a--;
  while (b < sentence.length && han.test(sentence[b])) b++;
  const all = pinyin(sentence.slice(a, b), { type: "array", toneType: "symbol" });
  return all.length === b - a ? all.slice(start - a, end - a).join(" ") : pinyin(sentence.slice(start, end), { toneType: "symbol" });
}
const senses = (dictionary: ChineseDictionary | undefined, word: string, reading: string) =>
  rankSenses(dictionary?.get(word) ?? [], reading).map((line) => chineseSense(line, reading));

export function wordAt(text: string, index: number, dictionary?: ChineseDictionary, notes?: Notes): FoundWord | undefined {
  if (!han.test(text[index] ?? "")) return undefined;
  const s = sentenceAt(text, index), sentence = text.slice(s.start, s.end), at = index - s.start;
  const cuts = Array.from(segmenter.segment(sentence), (x) => ({ start: x.index, end: x.index + x.segment.length }));
  const own = cuts.find((c) => at >= c.start && at < c.end) ?? { start: at, end: at + 1 };
  let { start, end } = own;
  const known = (a: number, b: number) => { const word = sentence.slice(a, b); return !!notes?.has(word) || !!dictionary?.has(word); };
  // The longest entry made of whole words wins: 火车站 before 火车. Without any entry, the longest known piece around the pointer.
  const longer = cuts.filter((c) => c.start <= own.start).flatMap((a) => cuts.filter((c) => c.end >= own.end && c.end - a.start <= 8).map((b) => ({ start: a.start, end: b.end })))
    .filter((x) => x.end - x.start > own.end - own.start && known(x.start, x.end)).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  if (longer) ({ start, end } = longer);
  else if (dictionary && !known(start, end)) {
    let best = { start: at, end: at + 1 };
    for (let a = start; a <= at; a++) for (let b = at + 1; b <= end; b++) if (b - a > best.end - best.start && known(a, b)) best = { start: a, end: b };
    ({ start, end } = best);
  }
  const word = sentence.slice(start, end), note = notes?.get(word), guess = note?.reading ?? readingOf(sentence, start, end);
  const listed = note ? [] : senses(dictionary, word, guess);
  // The automatic reading gives way when the dictionary lists the word only with others, as with 还给 (huán gěi).
  const reading = listed.length && !listed.some((s) => s.fit > 0) ? listed[0].reading : guess;
  const found = note ? [{ text: note.meaning, reading: note.reading }] : listed.map(({ text, reading: r }) => ({ text, reading: r }));
  const parts = [...word].length < 2 || !dictionary ? [] : [...word].map((c, i) => {
    const r = readingOf(sentence, start + i, start + i + 1), first = senses(dictionary, c, r)[0];
    return { text: c, reading: r, meaning: first ? first.text.split("; ")[0] : "" };
  });
  return { text: word, start: s.start + start, end: s.start + end, reading, senses: found, parts, sentence, from: note ? "lesson" : found.length ? "dictionary" : "none" };
}
export const asWord = (f: FoundWord): WordData => ({ text: f.text, reading: f.reading, meaning: f.senses.filter((s) => compact(s.reading) === compact(f.reading)).concat(f.senses).slice(0, 1).map((s) => shortMeaning(s.text)).join(""), sentence: f.sentence.slice(0, 300) });
const compact = (r: string) => r.replace(/\s+/g, "").toLowerCase();
export const shortMeaning = (text: string, count = 3) => text.split("; ").filter((x) => !/^CL:/.test(x)).slice(0, count).join("; ");

export const wordSetOf = (boardId: string) => `board:${boardId}:words`;
/** The board's word cards as an ordinary Lumen set, so its flashcards, due dates and Anki export work on them. */
export function withWords(w: Workspace, board: Board): Workspace {
  const id = wordSetOf(board.id), old = w.sets.find((s) => s.id === id);
  const words = board.gone ? [] : cardsOf(board).filter((c) => c.kind === "word" && c.word && !c.proposed);
  if (!words.length) return old && !old.archived ? { ...w, sets: w.sets.map((s) => (s === old ? { ...s, archived: true, updated: Date.now() } : s)) } : w;
  const cards = words.map((c) => {
    const { text, reading, meaning, sentence = "" } = c.word!, prior = old?.cards.find((x) => x.id === c.id), definition = [reading, meaning].filter(Boolean).join("\n");
    if (prior && prior.term === text && prior.definition === definition && prior.notes === sentence) return prior;
    return { ...(prior ?? newCard()), id: c.id, term: text, definition, notes: sentence, revision: prior ? prior.revision + (prior.term !== text || prior.definition !== definition ? 1 : 0) : 1 };
  });
  const title = "Words from " + board.title;
  if (old && !old.archived && old.title === title && old.cards.length === cards.length && old.cards.every((c, i) => c === cards[i])) return w;
  const set: SetData = { ...(old ?? newSet()), id, title, cards, archived: false, updated: Date.now() };
  return { ...w, sets: old ? w.sets.map((s) => (s === old ? set : s)) : [...w.sets, set] };
}
