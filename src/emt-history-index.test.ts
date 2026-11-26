import { expect, it } from "vitest";
import { blank } from "./model";
import { demand, newItem, questionReview, type ChoiceAttempt } from "./assessment";
import { historyOf, keepCases, place } from "./emt";
import { indexedQuestionReview } from "./quiz-history";
const source = { id: "s", revision: "r1", title: "Synthetic", excerpt: "Synthetic" };
function fixture() {
  const items = Array.from({ length: 6 }, (_, i) => ({ ...newItem(source), id: `q${i}`, prompt: `Synthetic ${i}` }));
  let reads = 0;
  const questionAttempts: ChoiceAttempt[] = Array.from({ length: 120 }, (_, i) => {
    const q = items[i % items.length];
    const snapshot = i % 7 === 0 ? { ...q, prompt: q.prompt + " prior demand" } : q;
    return { id: `a${i}`, collectionId: "c", runId: `run${i}`, get snapshot() { reads++; return snapshot; },
      response: ["a"], correct: i % 3 !== 0, assistance: (["none", "assisted", "revealed", "unknown"] as const)[Math.floor(i / 6) % 4],
      time: (Math.floor(i / 6) % 5) * 1000, eventIds: [] };
  });
  return { w: { ...blank(), questionAttempts }, items, reads: () => reads };
}
function reference(w: ReturnType<typeof fixture>["w"], q: ReturnType<typeof fixture>["items"][number], now: number) {
  const same = w.questionAttempts.filter(a => a.snapshot.id === q.id && demand(a.snapshot) === demand(q));
  const last = same.reduce<ChoiceAttempt | undefined>((m, a) => !m || a.time >= m.time ? a : m, undefined);
  return { attempts: same.length, independentCorrect: same.filter(a => a.correct && a.assistance === "none").length,
    lastCorrect: last?.correct, lastTime: last?.time ?? 0, due: !!same.length && questionReview(w, q, now).isDue, misses: same.filter(a => !a.correct).length };
}
it("matches scan history and full scheduling across ties, reordered attempts, old demands, assistance and moving clocks", () => {
  const { w, items } = fixture();
  for (const q of [...items, { ...items[1], revision: 2 }, { ...items[1], source: { ...source, revision: "r2" } }, { ...items[0], prompt: "New demand", revision: 2 }, { ...items[0], id: "unseen" }]) {
    const review = questionReview(w, q, 0);
    for (const now of [-1, 0, review.due - 1, review.due, review.due + 1, 1e12]) {
      expect(indexedQuestionReview(w, q, now)).toEqual(questionReview(w, q, now));
      expect(historyOf(w, q, now)).toEqual(reference(w, q, now));
    }
  }
});
it("reuses replay across shared-array workspaces but refreshes replaced and append-in-place histories", () => {
  const { w, items, reads } = fixture();
  items.forEach(q => historyOf(w, q, 100));
  const count = reads();
  for (let i = 0; i < 30; i++) items.forEach(q => historyOf({ ...w }, q, i * 1000));
  expect(reads()).toBe(count);
  w.questionAttempts.push({ ...w.questionAttempts[0], id: "latest", snapshot: items[0], time: 1e9, correct: false, assistance: "none" });
  expect(historyOf(w, items[0], 1e9)).toEqual(reference(w, items[0], 1e9));
  const next = { ...w, questionAttempts: w.questionAttempts.slice(0, 3) };
  expect(historyOf(next, items[0], 100)).toEqual(reference(next, items[0], 100));
});
it("keeps no-case and empty arrays independent without reading the collection library", () => {
  const { w, items } = fixture();
  Object.defineProperty(w, "questionCollections", { get() { throw Error("No case needs no collection scan"); } });
  const input = items.map(q => place(q, { id: "c", title: "Synthetic" }));
  expect(keepCases(w, input)).toEqual(input);
  expect(keepCases(w, input)).not.toBe(input);
  const empty: typeof input = [];
  expect(keepCases(w, empty)).toEqual([]);
  expect(keepCases(w, empty)).not.toBe(empty);
});
