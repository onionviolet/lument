import { describe, expect, it } from "vitest";
import { blank } from "./model";
import {
  answerRun,
  newItem,
  saveCollection,
  setItemMeta,
  startRun,
  submitRun,
  type ChoiceItem,
} from "./assessment";
import { buildDueQuestions, buildMissed, missedQuestions, questionDueState, scheduledQuestions } from "./weak-spots";
import { pool } from "./emt";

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

describe("missed-question practice for any course", () => {
  it("builds oldest due questions only, sharing a version-bound pool without changing saved history", () => {
    const now = 100 * DAY;
    let w = sit(course(), { g0: "b" }, now - 5 * DAY);
    w = sit(w, { g1: "b" }, now - 3 * DAY);
    w = sit(w, { g2: "b" }, now);
    const before = structuredClone(w);
    const built = buildDueQuestions(w, 1, now);
    expect(built.items.map((p) => p.q.id)).toEqual(["g0"]);
    expect(built.profile).toMatchObject({ kind: "due", scored: false });
    expect(buildDueQuestions(w, 10, now).items.map((p) => p.q.id)).toEqual(["g0", "g1"]);
    expect(w).toEqual(before);
    w.questionCollections![0].items[0].prompt = "Changed synthetic demand";
    expect(buildDueQuestions(w, 10, now).items.map((p) => p.q.id)).toEqual(["g1"]);
    w = setItemMeta(w, "g1", { status: "retired" });
    expect(buildDueQuestions(w, 10, now).items).toEqual([]);
  });
  it("returns nothing before any attempt", () => {
    expect(missedQuestions(course())).toEqual([]);
    expect(buildMissed(course(), 5).items).toEqual([]);
  });

  it("picks only items missed last time, newest miss first, without EMT tags", () => {
    const now = 100 * DAY;
    let w = sit(course(), { g0: "a", g1: "b" }, now - 20 * DAY); // g0 wrong (old), g1 right
    w = sit(w, { g2: "a" }, now - DAY); // g2 wrong (recent)
    const built = buildMissed(w, 10, now, () => 0.5);
    expect(built.items.map((p) => p.q.id)).toEqual(["g2", "g0"]);
    expect(built.notes[0]).toMatch(/1 of 2 were missed in the last 7 days/);
    expect(built.profile).toMatchObject({ kind: "weak", scored: false });
    expect(JSON.stringify(built)).not.toMatch(/readiness|predict|likely to pass/i);
  });

  it("a later correct answer clears the miss", () => {
    const now = 100 * DAY;
    let w = sit(course(), { g0: "a" }, now - 5 * DAY);
    w = sit(w, { g0: "b" }, now - DAY);
    expect(missedQuestions(w, now).map((x) => x.p.q.id)).toEqual([]);
  });

  it("honors the limit and reports a shortfall", () => {
    const now = 100 * DAY;
    const w = sit(course(), { g0: "a", g1: "a", g2: "a" }, now - DAY);
    const built = buildMissed(w, 2, now, () => 0.5);
    expect(built.items).toHaveLength(2);
    expect(buildMissed(w, 5, now, () => 0.5).short).toBe(2);
  });

  it("never runs retired or draft items", () => {
    const now = 100 * DAY;
    let w = sit(course(), { g0: "a", g1: "a" }, now - DAY);
    w = setItemMeta(w, "g0", { status: "retired" });
    w = setItemMeta(w, "g1", { status: "draft" });
    expect(missedQuestions(w, now)).toEqual([]);
  });

  it("the history filter separates tried and not-yet-tried questions", () => {
    const w = sit(course(), { g0: "b", g1: "a" }, DAY);
    const ids = (h: "any" | "new" | "seen") => pool(w, { history: h }).map((p) => p.q.id).sort();
    expect(ids("seen")).toEqual(["g0", "g1"]);
    expect(ids("new")).toEqual(["g2", "g3"]);
    expect(ids("any")).toEqual(["g0", "g1", "g2", "g3"]);
  });
});

describe("collection tile due count", () => {
  it("equals Today's due count and keeps untried questions out of it", () => {
    const now = 100 * DAY;
    let w = sit(course(), { g0: "b" }, now - 5 * DAY); // attempted, due
    w = sit(w, { g1: "b" }, now); // attempted, not due
    const items = w.questionCollections![0].items; // g2 and g3 untried
    const today = scheduledQuestions(w).filter((row) => row.due <= now).length;
    const tile = questionDueState(w, items, now);
    expect(today).toBe(1);
    expect(tile.due).toBe(today);
    expect(items.filter((q) => !tile.tried(q)).map((q) => q.id)).toEqual(["g2", "g3"]);
  });
});
