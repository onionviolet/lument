import { z } from "zod";

export const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export const label = z.string().trim().min(1).max(160);
export const sentence = z.string().trim().min(1).max(500);
export const vocabItemSchema = z.object({
  id, hanzi: label, pinyin: label, meaning: label,
  example: sentence, exampleMeaning: sentence,
  accepted: z.array(label).max(16),
  source: z.string().max(255),
});
export type Item = z.infer<typeof vocabItemSchema>;

const normalizeMeaning = (value: string) => value.normalize("NFKC").toLowerCase()
  .replaceAll("’", "'").replace(/\s+/g, " ").trim();
const acceptedMeanings = (item: Item) => [...new Set([item.meaning, ...item.accepted].map(normalizeMeaning))].sort();
// Ending punctuation is typing habit, not meaning. Stripped only when grading: meaningKey keys
// stored results and must not move.
const unpunctuated = (value: string) => value.replace(/[\s.。!！?？,，;；]+$/u, "");
export const matchesMeaning = (item: Item, answer: string) =>
  acceptedMeanings(item).map(unpunctuated).includes(unpunctuated(normalizeMeaning(answer)));
// Example copy can be revised without changing what a meaning prompt measures.
export const meaningKey = (item: Item) => JSON.stringify([item.hanzi, item.pinyin, acceptedMeanings(item)]);

const attempt = z.enum(["match", "miss", "assisted"]);
export const savedState = z.object({
  current: id,
  order: z.array(id),
  again: z.array(id),
  repeat: z.array(id).nullable(),
  mode: z.enum(["skim", "recall"]),
  result: attempt.nullable(),
  evidence: z.array(z.object({ id, key: z.string(), seen: z.number().int().nonnegative(),
    matched: z.number().int().nonnegative(), missed: z.number().int().nonnegative(),
    assisted: z.number().int().nonnegative() })),
});
export type Progress = z.infer<typeof savedState>;
export type Result = z.infer<typeof attempt>;

export function reopen(lesson: { items: Item[] }, previous?: Progress, previousLesson = lesson): Progress {
  const ids = lesson.items.map(item => item.id);
  const retain = (list: string[] = []) => [...new Set(list.filter(value => ids.includes(value)))];
  const order = retain([...(previous?.order ?? []), ...ids]);
  const subset = retain(previous?.repeat ?? []);
  const repeat = subset.length ? subset : null;
  const active = repeat ?? order;
  const oldOrder = previous?.order ?? ids;
  const start = previous ? oldOrder.indexOf(previous.current) : -1;
  const neighbors = [...oldOrder.slice(start + 1), ...oldOrder.slice(0, Math.max(0, start)).reverse()];
  const current = previous && active.includes(previous.current)
    ? previous.current : neighbors.find(id => active.includes(id)) ?? active[0];
  const currentItem = lesson.items.find(item => item.id === current)!;
  const evidence = previous?.evidence ?? [];
  const result = previous?.current === current && previousLesson.items.some(item =>
    item.id === current && meaningKey(item) === meaningKey(currentItem)) ? previous.result : null;
  return {
    current, order, again: retain(previous?.again), repeat, result,
    mode: previous?.mode ?? "skim", evidence,
  };
}

export function observe(progress: Progress, item: Item, result: Result | "seen", key = meaningKey(item)): Progress {
  const past = progress.evidence.find(entry => entry.id === item.id && entry.key === key);
  const next = past ? { ...past } : { id: item.id, key, seen: 0, matched: 0, missed: 0, assisted: 0 };
  if (result === "match") next.matched++;
  if (result === "miss") next.missed++;
  if (result === "assisted") next.assisted++;
  next.seen++;
  return {
    ...progress,
    // A recall miss joins the repeat queue; the learner can still unmark it.
    again: result === "miss" && !progress.again.includes(item.id) ? [...progress.again, item.id] : progress.again,
    result: result === "seen" ? progress.result : result,
    evidence: [...progress.evidence.filter(entry => entry !== past), next],
  };
}

export function tally(lesson: { items: Item[] }, progress: Progress, key = meaningKey) {
  const active = new Map(lesson.items.map(item => [item.id, key(item)]));
  const current = progress.evidence.filter(entry => active.get(entry.id) === entry.key);
  return {
    seen: new Set(progress.evidence.filter(entry => active.has(entry.id) && entry.seen).map(entry => entry.id)),
    matched: current.reduce((sum, entry) => sum + entry.matched, 0),
    attempted: current.reduce((sum, entry) => sum + entry.matched + entry.missed, 0),
    assisted: current.reduce((sum, entry) => sum + entry.assisted, 0),
  };
}
