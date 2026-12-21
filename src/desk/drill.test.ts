import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blank } from "../model";
import { currentRevision, importGuide } from "../guide";
import { newItem, submitRun } from "../assessment";
import { questionActivity } from "../question-activity";
import { practiceRecord } from "../quiz-history";
import { beginDrill, captureSpot, checkDrill, drillChoices, guideChoices, isWideDrill, returnToSpot, spotState, type Linked } from "./drill";

function fixture() {
  const sheet = JSON.parse(readFileSync(new URL("../../studio/examples/number-theory-review.sheet.json", import.meta.url), "utf8"));
  const w = importGuide(blank(), sheet).workspace;
  const guide = w.guides![0];
  const revisionId = currentRevision(guide).id;
  const question = (itemId: string, id: string, revision = revisionId) => ({
    ...newItem({ id: "notes", revision: "v1", title: "Synthetic notes", excerpt: "Two is even." }),
    id, prompt: "Which number is even?",
    options: [{ id: "a", text: "Two", rationale: "Even." }, { id: "b", text: "One", rationale: "Odd." }],
    key: ["a"], meta: { guideRef: { guideId: guide.id, itemId, revisionId: revision } },
  });
  const q = question("Q2", "current");
  w.questionCollections = [{ id: "numbers", title: "Numbers", updated: 1, items: [
    q, question("Q2", "old", "superseded"), question("Q7", "disputed"), question("Q8", "collected"),
    { ...q, id: "draft", meta: { ...q.meta, status: "draft" } },
  ] }];
  return { w, q, guide };
}

it("saves a checked variation with its run, source and reveal history exactly once", async () => {
  const { w, q, guide } = fixture();
  const pool = guideChoices(w, guide);
  expect(pool.map(entry => entry.q.id)).toEqual([q.id]);
  const { runId, next } = beginDrill(w, guide, "Q2", pool, new Set([q.id]));
  const checked = checkDrill(next, runId, q.id, "b");
  const db = await import("../db");
  await db.load();
  await db.save(submitRun(checked, runId));
  vi.resetModules();
  const loaded = (await (await import("../db")).load())!;
  const [attempt] = loaded.questionAttempts!;
  expect(loaded.questionAttempts).toHaveLength(1);
  expect(attempt).toMatchObject({ runId, collectionId: "numbers", snapshot: q, correct: false, response: ["b"], assistance: "revealed" });
  expect(loaded.assessmentRuns![0]).toMatchObject({ origins: { current: "numbers" }, attemptIds: [attempt.id] });
  expect(practiceRecord(loaded, q).lastCorrect).toBe(false);
  expect(questionActivity(loaded, "all").scored).toBe(1);
  expect(practiceRecord(loaded, { ...q, key: ["b"] }).lastCorrect).toBeUndefined();
});

it("keeps an item's own questions apart from its neighbours'", () => {
  const link = (itemId: string, id: string) => ({ itemId, q: { id } }) as Linked;
  const linked = [link("Q1", "a"), link("Q2", "b"), link("Q2", "c"), link("Q3", "d"), link("Q4", "e")];
  const ids = (choices: Linked[]) => choices.map(choice => choice.q.id);
  const at = (spot: string) => drillChoices(linked, ["Q1", "Q2", "X", "Q3", "Q4"], spot);
  expect([ids(at("Q2").own), ids(at("Q2").nearby)]).toEqual([["b", "c"], ["a"]]);
  expect([ids(at("X").own), ids(at("X").nearby)]).toEqual([[], ["b", "c", "d"]]);
  expect(at("gone")).toEqual({ own: [], nearby: [] });
});

it("reads one state from drills and the check on the page", () => {
  expect(spotState([])).toBe("none");
  expect(spotState([undefined, undefined])).toBe("none");
  expect(spotState([true, undefined])).toBe("part");
  expect(spotState([true, true])).toBe("ok");
  expect(spotState([true, false])).toBe("miss");
  expect(spotState([true], "missed")).toBe("miss");
  expect(spotState([], "correct")).toBe("ok");
  expect(spotState([undefined], "correct")).toBe("part");
  expect(spotState([], "excluded")).toBe("none");
});

it("returns focus and the original item offset even when layout above it changes", () => {
  const item = { id: "guide-item-Q2", getBoundingClientRect: () => ({ top: 95 }), focus: vi.fn() };
  const reader = { scrollTop: 680, contains: () => true, ownerDocument: { getElementById: () => item } };
  const spot = captureSpot(reader as unknown as HTMLElement, item as unknown as HTMLElement);
  reader.scrollTop = 700;
  item.getBoundingClientRect = () => ({ top: 145 });
  returnToSpot(reader as unknown as HTMLElement, spot);
  expect(reader.scrollTop).toBe(750);
  expect(item.focus).toHaveBeenCalledWith({ preventScroll: true });
  reader.contains = () => false;
  returnToSpot(reader as unknown as HTMLElement, spot);
  expect(reader.scrollTop).toBe(680);
});

it("widens the panel only for category sorts, options tables and hotspots", () => {
  expect(["category-sort", "options-table", "hotspot"].map(f => isWideDrill(f as never))).toEqual([true, true, true]);
  expect(["single-choice", "multi-select", undefined].map(f => isWideDrill(f as never))).toEqual([false, false, false]);
});
