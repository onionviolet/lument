import { describe, expect, it } from "vitest";
import { blank } from "./model";
import {
  answerRun,
  newItem,
  saveCollection,
  startRun,
  submitRun,
  type ChoiceItem,
} from "./assessment";

const DAY = 86_400_000;
const src = { id: "s", revision: "r1", title: "Synthetic", excerpt: "SYNTHETIC passage." };
function course() {
  const w = blank();
  w.sources = [
    {
      id: "s", title: "Synthetic", location: "synthetic", author: "fixture", kind: "text",
      current: "r1", missing: false,
      revisions: [{ id: "r1", text: src.excerpt, original: "x", name: "s.txt", modified: 1, created: 1 }],
    },
  ];
  const items: ChoiceItem[] = [0, 1, 2, 3].map((i) => ({
    ...newItem(src),
    id: "g" + i,
    prompt: `SYNTHETIC general question ${i}?`,
    options: [
      { id: "a", text: "Alpha " + i, rationale: "synthetic a" },
      { id: "b", text: "Beta " + i, rationale: "synthetic b" },
      { id: "c", text: "Gamma " + i, rationale: "synthetic c" },
      { id: "d", text: "Delta " + i, rationale: "synthetic d" },
    ],
    key: ["b"],
    explanation: "synthetic",
    meta: { status: "reviewed" },
  }));
  return saveCollection(w, { id: "gen", title: "Programming basics", items, updated: 1 });
}
function sit(w: ReturnType<typeof course>, answers: Record<string, string>, at: number) {
  const c = w.questionCollections![0];
  const items = c.items.filter((q) => q.id in answers);
  let next = startRun(w, c, "test", items, 0, at);
  const id = next.assessmentRuns!.at(-1)!.id;
  for (const q of items) next = answerRun(next, id, q.id, [answers[q.id]], at + 10);
  return submitRun(next, id, at + 20);
}

import { MIN_FOR_PERCENT, progressCsv, progressRows } from "./progress-report";

describe("progress report", () => {
  it("counts attempts per collection and withholds a percentage until there is enough evidence", () => {
    const now = 50 * DAY;
    let w = sit(course(), { g0: "a", g1: "b" }, now - 3 * DAY);
    let rows = progressRows(w, "collection");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      label: "Programming basics",
      items: 4,
      seenItems: 2,
      attempts: 2,
      correct: 1,
      sittings: 1,
      band: "sparse",
    });
    expect(rows[0].accuracy).toBeUndefined();
    for (let i = 0; i < MIN_FOR_PERCENT; i++) w = sit(w, { g1: "b" }, now - i * 1000);
    rows = progressRows(w, "collection");
    expect(rows[0].attempts).toBe(2 + MIN_FOR_PERCENT);
    expect(rows[0].accuracy).toBe(Math.round(((1 + MIN_FOR_PERCENT) / (2 + MIN_FOR_PERCENT)) * 100));
    expect(rows[0].lastSeen).toBeGreaterThan(now - 3 * DAY);
  });

  it("skips items with no chapter or domain tag in those groupings", () => {
    const w = sit(course(), { g0: "b" }, DAY);
    expect(progressRows(w, "chapter")).toEqual([]);
    expect(progressRows(w, "domain")).toEqual([]);
  });

  it("writes escaped CSV with a header and no readiness column", () => {
    const w = sit(course(), { g0: "a" }, DAY);
    const rows = progressRows(w, "collection", () => 'Prog, "basics"');
    const csv = progressCsv(rows, "collection");
    const [head, line] = csv.trim().split("\n");
    expect(head).toBe("collection,questions,questions_seen,attempts,correct,accuracy_percent,sittings,last_seen,evidence");
    expect(line.startsWith('"Prog, ""basics""",4,1,1,0,,1,')).toBe(true);
    expect(csv).not.toMatch(/readiness|predict|proficien/i);
  });
});
it("summarizes a long imported history in one topic and finds its latest sitting even when stored out of order", () => {
  const w = sit(course(), { g0: "b" }, DAY);
  const original = w.questionAttempts![0];
  const count = 160000;
  w.questionAttempts = Array.from({ length: count }, (_, index) => ({
    ...original, id: String(index), runId: String(index % 3), time: count - index, correct: index % 2 === 0,
  }));
  expect(progressRows(w, "collection")[0]).toMatchObject({
    attempts: count, correct: count / 2, accuracy: 50, seenItems: 1, items: 4, sittings: 3, lastSeen: count,
  });
});
