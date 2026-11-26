import { expect, it } from "vitest";
import { blank } from "./model";
import { newItem, type AssessmentRun } from "./assessment";
import { findQuizAnnotations } from "./quiz-annotation-search";
function run(id = "run", submitted: number | undefined = 2): AssessmentRun {
  return { id, title: "Frozen quiz", collectionId: "removed-collection", mode: "test", started: 1, submitted, events: [], attemptIds: [], responses: {},
    items: Array.from({ length: 45 }, (_, index) => ({ ...newItem({ id: "s", revision: "r", title: "Source", excerpt: "Synthetic" }), id: `q${index}`, prompt: `Frozen question ${index + 1}` })),
    notes: { q23: "My unique note", orphan: "Not a question" }, highlights: { q23: ["Repeated pulse"], q2: ["Another quote"] }, underlines: { q23: ["Repeated pulse"], q44: ["Last marked passage"] } };
}
it("finds only learner annotations and exact frozen question identities without touching answer keys or live collections", () => {
  const saved = run();
  for (const item of saved.items) {
    Object.defineProperty(item, "key", { get() { throw Error("Search must not inspect keys"); } });
    Object.defineProperty(item, "options", { get() { throw Error("Search must not inspect options"); } });
  }
  const w = { ...blank(), assessmentRuns: [saved] };
  Object.defineProperty(w, "questionCollections", { get() { throw Error("Frozen annotation search needs no live collection"); } });
  const found = findQuizAnnotations(w, "UNIQUE NOTE");
  expect(found.total).toBe(1);
  expect(found.matches[0]).toMatchObject({ runId: "run", itemId: "q23", question: 24, prompt: "Frozen question 24", annotations: [{ kind: "Note", text: "My unique note" }] });
  expect(findQuizAnnotations(w, "pulse").matches[0].annotations.map(entry => entry.kind)).toEqual(["Highlight", "Underline"]);
  expect(findQuizAnnotations(w, "Frozen question").total).toBe(0);
  expect(findQuizAnnotations(w, "Frozen quiz").total).toBe(0);
  expect(findQuizAnnotations(w).total).toBe(3);
});
it("never reads active tests/practice or unannotated completed item arrays", () => {
  const active = { ...run("active"), submitted: undefined }, practice = { ...run("practice"), submitted: undefined, mode: "practice" as const }, untouched = { ...run("plain"), notes: {}, highlights: {}, underlines: {} };
  for (const item of [active, practice, untouched]) Object.defineProperty(item, "items", { get() { throw Error("Not an annotation-bearing completed record"); } });
  expect(findQuizAnnotations({ ...blank(), assessmentRuns: [active, practice, untouched] }).matches).toEqual([]);
});
it("pages every matching saved question in bounded groups and clips rendered excerpts without writing history", () => {
  const saved = run(); saved.notes = Object.fromEntries(saved.items.map(item => [item.id, "needle " + "x".repeat(500)]));
  const w = { ...blank(), assessmentRuns: [saved] }, before = JSON.stringify(w);
  const ids = [0, 1, 2].flatMap(page => {
    const result = findQuizAnnotations(w, "needle", page);
    expect(result.total).toBe(45); expect(result.matches.length).toBeLessThanOrEqual(20);
    expect(result.matches.every(match => match.annotations[0].text.length <= 240)).toBe(true);
    return result.matches.map(match => match.itemId);
  });
  expect(new Set(ids).size).toBe(45);
  expect(findQuizAnnotations(w, "needle", 999).first).toBe(40);
  expect(findQuizAnnotations(w, "no match", 2)).toMatchObject({ total: 0, first: 0, matches: [] });
  expect(JSON.stringify(w)).toBe(before);
});
