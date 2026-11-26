import { expect, it } from "vitest";
import { blank } from "./model";
import { answerRun, checkPractice, newItem, saveCollection, startRun, submitRun } from "./assessment";
import { runLines } from "./emt";
import { reviewPracticeItems, startReviewPractice } from "./quiz-review-practice";

function fixture() {
  let w = blank();
  const source = { id: "synthetic", revision: "r1", title: "Synthetic", excerpt: "Synthetic answer Alpha." };
  w.sources = [{ id: source.id, title: source.title, author: "fixture", location: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const items = Array.from({ length: 5 }, (_, i) => ({ ...newItem(source), id: `q${i}`, prompt: `Synthetic ${i}`,
    options: [{ id: "a", text: "Alpha", rationale: "Fixture" }, { id: "b", text: "Beta", rationale: "Fixture" }], key: ["a"], explanation: "Fixture.",
    meta: { status: "reviewed" as const, keyOrigin: "learner" as const, aaosChapter: i < 3 ? 1 : 2 } }));
  const collection = { id: "synthetic-collection", title: "Synthetic review", items, updated: 1 };
  w = saveCollection(w, collection);
  w = startRun(w, collection, "practice", items, 0, 1000);
  const id = w.assessmentRuns![0].id;
  for (const q of items) {
    w = answerRun(w, id, q.id, ["a"], 1100);
    w = checkPractice(w, id, q.id, 1200);
  }
  w = submitRun(w, id, 1300);
  return { w, run: w.assessmentRuns![0] };
}

it("uses exactly selected historical IDs and current eligible versions, preserving origins and original history", () => {
  const { w, run } = fixture();
  const lines = runLines(w, run).filter((line) => ["q1", "q3"].includes(line.q.id));
  w.questionCollections![0].items[1] = { ...w.questionCollections![0].items[1], revision: 2, prompt: "Synthetic current revision" };
  const before = structuredClone(w);
  const next = startReviewPractice(w, run, lines, "all", 1400);
  const practice = next.assessmentRuns!.at(-1)!;
  expect(practice.items.map((q) => q.id)).toEqual(["q1", "q3"]);
  expect(practice.items[0].prompt).toBe("Synthetic current revision");
  expect(practice.origins).toEqual({ q1: "synthetic-collection", q3: "synthetic-collection" });
  expect(practice.mode).toBe("practice");
  expect(next.assessmentRuns![0]).toEqual(before.assessmentRuns![0]);
  expect(next.questionAttempts).toEqual(before.questionAttempts);
  expect(w).toEqual(before);
  // Unchanged q3 retains earlier exposure; changed demand q1 does not inherit it.
  expect(practice.events.filter((event) => event.kind === "prior-exposure").map((event) => event.itemId)).toEqual(["q3"]);
});

it("skips pending, retired, missing and out-of-scope current items without adding siblings", () => {
  const { w, run } = fixture();
  const lines = runLines(w, run);
  lines[0].pending = true;
  w.questionCollections![0].items[1].meta!.status = "retired";
  w.questionCollections![0].items = w.questionCollections![0].items.filter((q) => q.id !== "q2");
  expect(reviewPracticeItems(w, run, lines, "chapter:1")).toEqual([]);
  expect(() => startReviewPractice(w, run, lines, "chapter:1")).toThrow(/No current reviewed/);
  expect(reviewPracticeItems(w, run, lines).map((p) => p.q.id)).toEqual(["q3", "q4"]);
});

it("groups only selected case questions in collection order and rejects active tests", () => {
  const { w, run } = fixture();
  for (const q of w.questionCollections![0].items.slice(0, 3)) q.case = { id: "synthetic-case", text: "Synthetic shared case." };
  const lines = runLines(w, run);
  expect(reviewPracticeItems(w, run, [lines[2], lines[3], lines[0]]).map((p) => p.q.id)).toEqual(["q0", "q2", "q3"]);
  expect(reviewPracticeItems(w, { ...run, submitted: undefined }, lines)).toEqual([]);
  const locked = startRun(w, w.questionCollections![0], "test", [w.questionCollections![0].items[3]], 0, 1500);
  expect(() => startReviewPractice(locked, run, lines, "all", 1600)).toThrow(/existing test/);
});
