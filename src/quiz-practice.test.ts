import { it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { blank } from "./model";
import {
  newItem,
  saveCollection,
  ruleFor,
  answerRun,
  startRun,
  submitRun,
  demand,
  type ChoiceAttempt,
  type ChoiceFormat,
  type ChoiceItem,
} from "./assessment";
import {
  buildLearnerPractice,
  matchingPractice,
  practiceProgress,
  responseComplete,
  matchesPracticeHistory,
} from "./quiz-practice";
import { exportBackup } from "./backup";
const formats: ChoiceFormat[] = [
  "single-choice",
  "multiple-response",
  "category-sort",
  "options-table",
  "build-list",
  "ordering",
  "fill-blank",
  "exact-text",
  "numeric",
];
function fixture() {
  let w = blank();
  const text =
    "SYNTHETIC ENGINEERING FIXTURE. Blue widgets are round. Red widgets have corners. These are not clinical questions.";
  w.sources = [
    {
      id: "flow-source",
      title: "SYNTHETIC widget rules",
      location: "synthetic",
      author: "fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        {
          id: "r1",
          text,
          original: text,
          name: "synthetic.txt",
          created: 1,
          modified: 1,
        },
      ],
    },
  ];
  const source = {
    id: "flow-source",
    revision: "r1",
    title: "SYNTHETIC widget rules",
    excerpt: text,
  };
  const options = [
    { id: "a", text: "Blue", rationale: "SYNTHETIC blue explanation." },
    { id: "b", text: "Red", rationale: "SYNTHETIC red explanation." },
    {
      id: "c",
      text: "Neither",
      rationale: "SYNTHETIC distractor explanation.",
    },
  ];
  const items = formats.map((format, i): ChoiceItem => {
    const q: ChoiceItem = {
      ...newItem(source),
      id: "flow-" + i,
      prompt: `SYNTHETIC ${format}: apply the widget rule.`,
      format,
      rule: ruleFor(format),
      options: structuredClone(options),
      key: ["a"],
      explanation:
        "SYNTHETIC: blue widgets are round; red widgets have corners.",
      hints: ["SYNTHETIC hint: use the widget rule."],
      meta: { status: "reviewed", keyOrigin: "learner", starred: i === 0 },
    };
    if (format === "multiple-response") q.key = ["a", "b"];
    if (format === "category-sort" || format === "options-table") {
      q.rows = [
        {
          id: "x",
          text: "Round widget",
          rationale: "Blue is correct; red describes a widget with corners.",
        },
        {
          id: "y",
          text: "Widget with corners",
          rationale: "Red is correct; blue describes a round widget.",
        },
      ];
      q.key = ["x=a", "y=b"];
    }
    if (format === "ordering") {
      q.key = ["a", "b", "c"];
      q.case = {
        id: "ordering-case",
        text: "SYNTHETIC case: use blue, then red, then neither.",
      };
    }
    if (format === "build-list") q.key = ["a", "b"];
    if (format === "fill-blank") {
      q.options = [
        {
          id: "answer",
          text: "blue",
          rationale: "Synthetic accepted wording.",
        },
      ];
      q.key = ["answer"];
    }
    if (format === "exact-text") {
      q.options = [
        {
          id: "answer",
          text: "Blue\nRed",
          rationale: "Synthetic exact output.",
        },
      ];
      q.key = ["answer"];
    }
    if (format === "numeric") {
      q.options = [
        { id: "unit", text: "widgets", rationale: "Synthetic unit." },
      ];
      q.key = ["12", "0.1"];
    }
    return q;
  });
  w = saveCollection(w, {
    id: "flow-collection",
    title: "SYNTHETIC full quiz flow",
    items,
    updated: 1,
  });
  w.questionCollections!.push({
    id: "held-collection",
    title: "SYNTHETIC held",
    items: [{ ...items[0], id: "held", meta: { status: "draft" } }],
    updated: 1,
  });
  return w;
}
it("filters runnable questions across subjects without searching answer keys or explanations", () => {
  const w = fixture();
  expect(matchingPractice(w, {})).toHaveLength(9);
  expect(matchingPractice(w, { query: "full quiz" })).toHaveLength(9);
  expect(matchingPractice(w, { query: "distractor explanation" })).toEqual([]);
  expect(matchingPractice(w, { format: "category-sort" })).toHaveLength(1);
  expect(matchingPractice(w, { collectionId: "held-collection" })).toHaveLength(
    0,
  );
  expect(matchingPractice(w, { starred: true })).toHaveLength(1);
});
it("keeps tried and untried selection based on saved attempts and leaves frozen history unchanged", () => {
  let w = fixture();
  const c = w.questionCollections![0];
  w = startRun(w, c, "test", [c.items[0]], 0, 1000);
  const id = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, id, c.items[0].id, ["b"], 1100);
  w = submitRun(w, id, 1200);
  const history = structuredClone(w.questionAttempts);
  expect(matchingPractice(w, { history: "seen" }).map((p) => p.q.id)).toEqual([
    "flow-0",
  ]);
  expect(matchingPractice(w, { history: "new" })).toHaveLength(8);
  buildLearnerPractice(w, {}, 100);
  expect(w.questionAttempts).toEqual(history);
});
it("bounds session sizes and never expands a search selection to unseen case siblings", () => {
  const w = fixture();
  expect(buildLearnerPractice(w, {}, NaN, () => 0).items).toHaveLength(9);
  expect(buildLearnerPractice(w, {}, -10, () => 0).items).toHaveLength(1);
  const saved = buildLearnerPractice(w, { shuffle: false }, 2, () => { throw Error("Saved order cannot consume randomness"); });
  expect(saved.items.map(p => p.q.id)).toEqual(matchingPractice(w, {}).slice(0, 2).map(p => p.q.id));
  expect(
    buildLearnerPractice(w, { query: "ordering" }, 100, () => 0).items.map(
      (p) => p.q.format,
    ),
  ).toEqual(["ordering"]);
});
it("selects latest misses within the chosen topic and removes corrected retries", () => {
  let w = fixture();
  const c = w.questionCollections![0];
  const answer = (response: string[], time: number) => {
    w = startRun(w, c, "test", [c.items[0]], 0, time);
    const run = w.assessmentRuns!.at(-1)!.id;
    w = answerRun(w, run, c.items[0].id, response, time + 1);
    w = submitRun(w, run, time + 2);
  };
  answer(["b"], 1000);
  const snapshot = structuredClone(w);
  expect(matchingPractice(w, { history: "missed", starred: true }).map((p) => p.q.id)).toEqual(["flow-0"]);
  expect(matchingPractice(w, { history: "missed", collectionId: "held-collection" })).toEqual([]);
  expect(matchingPractice(w, { history: "missed", format: "numeric" })).toEqual([]);
  expect(practiceProgress(w, matchingPractice(w, {}))).toEqual({ items: 9, tried: 1, missed: 1, latestCorrect: 0, latestAccuracy: 0, correct: 0, attempts: 1 });
  expect(buildLearnerPractice(w, { history: "missed" }, 10).items.map((p) => p.q.id)).toEqual(["flow-0"]);
  expect(w).toEqual(snapshot);
  answer(["a"], 2000);
  // Deliberately reverse saved order: latest means timestamp, not array order.
  w.questionAttempts!.reverse();
  expect(matchingPractice(w, { history: "missed" })).toEqual([]);
  const available = matchingPractice(w, {});
  expect(practiceProgress(w, [...available, available[0]])).toEqual({ items: 9, tried: 1, missed: 0, latestCorrect: 1, latestAccuracy: 100, correct: 1, attempts: 2 });
});
it("keeps historical answers while treating a changed question demand as untried", () => {
  let w = fixture();
  const c = w.questionCollections![0];
  w = startRun(w, c, "test", [c.items[0]], 0, 1000);
  const run = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, run, c.items[0].id, ["b"], 1001);
  w = submitRun(w, run, 1002);
  const history = structuredClone(w.questionAttempts);
  w.questionCollections![0].items[0].prompt = "A changed synthetic demand";
  expect(matchingPractice(w, { history: "seen" })).toEqual([]);
  expect(matchingPractice(w, { history: "missed" })).toEqual([]);
  expect(matchingPractice(w, { history: "new" })).toHaveLength(9);
  expect(practiceProgress(w, matchingPractice(w, {}))).toMatchObject({ tried: 0, attempts: 0, missed: 0 });
  expect(w.questionAttempts).toEqual(history);
});
it("counts multipart response completion without treating wrong answers as absent", () => {
  const c = fixture().questionCollections![0].items;
  for (const q of c.filter((q) =>
    ["category-sort", "options-table"].includes(q.format),
  )) {
    expect(responseComplete(q, ["x=b"])).toBe(false);
    expect(responseComplete(q, ["x=b", "y=a"])).toBe(true);
  }
  const order = c.find((q) => q.format === "ordering")!;
  expect(responseComplete(order, ["a"])).toBe(false);
  expect(responseComplete(order, ["c", "b", "a"])).toBe(true);
  const mr = c.find((q) => q.format === "multiple-response")!;
  expect(responseComplete(mr, ["a"])).toBe(false);
  expect(responseComplete(mr, ["b", "c"])).toBe(true);
  expect(
    responseComplete(
      c.find((q) => q.format === "build-list")!,
      ["b"],
    ),
  ).toBe(true);
  const exact = c.find((q) => q.format === "exact-text")!;
  expect(responseComplete(exact, [])).toBe(false);
  expect(responseComplete(exact, [""])).toBe(true);
});

it("separates latest-correct questions from historical correct attempts without implying independence", () => {
  const w = fixture(), q = w.questionCollections![0].items[0];
  const attempt = (id: string, time: number, correct: boolean, assistance: ChoiceAttempt["assistance"]): ChoiceAttempt => ({
    id, runId: id, collectionId: "flow-collection", snapshot: structuredClone(q), response: [correct ? "a" : "b"], correct, time, assistance, eventIds: [],
  });
  w.questionAttempts = [attempt("old-right", 10, true, "none"), attempt("latest-wrong", 30, false, "none"), attempt("middle-right", 20, true, "revealed")];
  expect(matchingPractice(w, { history: "correct" })).toEqual([]);
  expect(practiceProgress(w, matchingPractice(w, {}))).toMatchObject({ tried: 1, missed: 1, latestCorrect: 0, correct: 2, attempts: 3 });
  const corrected = { ...w, questionAttempts: [...w.questionAttempts, attempt("correction", 40, true, "revealed")] };
  expect(matchingPractice(corrected, { history: "correct" }).map((p) => p.q.id)).toEqual([q.id]);
  const progress = practiceProgress(corrected, matchingPractice(corrected, {}));
  expect(progress).toMatchObject({ tried: 1, missed: 0, latestCorrect: 1, latestAccuracy: 100, correct: 3, attempts: 4 });
  expect(progress.latestCorrect + progress.missed).toBe(progress.tried);
  expect(practiceProgress(fixture(), matchingPractice(fixture(), {})).latestAccuracy).toBeNull();
  const metadataOnly = { ...q, revision: q.revision + 1, source: { ...q.source, revision: "source-r2" } };
  expect(matchesPracticeHistory(corrected, metadataOnly, "correct")).toBe(true);
  expect(matchesPracticeHistory(corrected, { ...metadataOnly, calculator: "basic" }, "correct")).toBe(false);
  expect(matchesPracticeHistory(corrected, { ...q, id: "different-id" }, "new")).toBe(true);
});

it("profiles large history aggregation against a scan reference and reuses the index for warm filters", () => {
  const w = fixture(), template = w.questionCollections![0].items[0];
  const items = Array.from({ length: 2_000 }, (_, i) => ({ q: { ...template, id: `large-${i}`, prompt: `Synthetic demand ${i}` } }));
  let snapshotReads = 0;
  w.questionAttempts = Array.from({ length: 20_000 }, (_, i): ChoiceAttempt => {
    const q = items[i % items.length].q;
    return { id: `attempt-${i}`, runId: "synthetic", collectionId: "flow-collection", get snapshot() { snapshotReads++; return q; }, response: ["a"],
      correct: i % 3 !== 0, time: i, assistance: i % 5 ? "none" : "revealed", eventIds: [] };
  });
  const started = performance.now();
  const indexed = practiceProgress(w, items);
  const indexedMs = performance.now() - started;
  expect(snapshotReads).toBeLessThanOrEqual(w.questionAttempts.length * 3);
  const indexedReads = snapshotReads;
  const warmStarted = performance.now();
  for (const { q } of items) matchesPracticeHistory(w, q, "correct");
  expect(practiceProgress(w, items)).toEqual(indexed);
  const warmMs = performance.now() - warmStarted;
  expect(snapshotReads).toBe(indexedReads);
  const scanStarted = performance.now();
  const reference = { items: items.length, tried: 0, missed: 0, latestCorrect: 0, latestAccuracy: null as number | null, attempts: 0, correct: 0 };
  for (const { q } of items) {
    const fingerprint = demand(q);
    const history = w.questionAttempts.filter((a) => a.snapshot.id === q.id && demand(a.snapshot) === fingerprint);
    const latest = history.reduce<ChoiceAttempt | undefined>((last, a) => !last || a.time >= last.time ? a : last, undefined);
    if (history.length) reference.tried++;
    if (latest?.correct === false) reference.missed++;
    if (latest?.correct === true) reference.latestCorrect++;
    reference.attempts += history.length;
    reference.correct += history.filter((a) => a.correct).length;
  }
  reference.latestAccuracy = reference.tried ? reference.latestCorrect / reference.tried * 100 : null;
  const scanMs = performance.now() - scanStarted;
  expect(indexed).toEqual(reference);
  console.info(`Synthetic practice profile (2000 questions / 20000 attempts): indexed ${indexedMs.toFixed(1)}ms; warm ${warmMs.toFixed(1)}ms; scan reference ${scanMs.toFixed(1)}ms.`);
}, 60_000); // The comparison implementation deliberately scans 40 million entries.
it.skipIf(!process.env.QUIZ_FLOW_OUT)(
  "writes the isolated full quiz-flow backup",
  async () => {
    const out = process.env.QUIZ_FLOW_OUT!;
    mkdirSync(out, { recursive: true });
    const w = fixture();
    const b = await exportBackup(w, async () => undefined);
    writeFileSync(
      `${out}/synthetic.lumen.zip`,
      new Uint8Array(await b.blob.arrayBuffer()),
    );
    writeFileSync(`${out}/expected.json`, JSON.stringify(w));
  },
);
