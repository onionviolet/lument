import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { answerRun, checkPractice, newItem, submitRun, type ChoiceItem } from "../assessment";
import { load, save } from "../db";
import { blank } from "../model";
import { returnToSpot } from "./drill";
import { captureTypeSpot, courseQuestionTypes, startTypePractice } from "./question-types";

function fixture() {
  const w = blank();
  const course = { id: "emt", title: "Synthetic EMT", subject: "", description: "", objectives: [],
    questionCollectionIds: ["bank", "second"] };
  w.courses = [course];
  const q = { ...newItem({ id: "source", revision: "r1", title: "Source", excerpt: "Widgets" }),
    id: "a", prompt: "Pick a widget.", explanation: "Choose blue.",
    options: [{ id: "blue", text: "Blue", rationale: "A widget." }, { id: "red", text: "Red", rationale: "A gadget." }],
    key: ["blue"] };
  const fill: ChoiceItem = { ...q, id: "b", format: "fill-blank", rule: "accepted-text-v1",
    options: [q.options[0]], prompt: "Enter a color." };
  w.questionCollections = [
    { id: "bank", title: "Widgets", updated: 1, items: [fill, q, { ...q, id: "draft", meta: { status: "draft" } }] },
    { id: "second", title: "More widgets", updated: 1, items: [{ ...fill, id: "c" }] },
    { id: "elsewhere", title: "Other", updated: 1, items: [{ ...fill, id: "outside" }] },
  ];
  return { w, course };
}

it("lists the reviewed formats in registry order, including course types with no worked example", () => {
  const { w, course } = fixture();
  const types = courseQuestionTypes(w, course.id);
  expect(types.map(t => [t.format, t.questions.map(p => p.q.id)])).toEqual([
    ["single-choice", ["a"]], ["fill-blank", ["b", "c"]],
  ]);
  expect(courseQuestionTypes(w, "absent")).toEqual([]);
});

it("drills only the selected type and restores the checked attempt and its source collection after a save", async () => {
  const { w, course } = fixture();
  const started = startTypePractice(w, course, "fill-blank");
  const [run] = started.assessmentRuns!;
  expect(run.items.map(q => q.id).sort()).toEqual(["b", "c"]);
  const checked = checkPractice(answerRun(started, run.id, "c", ["blue"]), run.id, "c");
  const finished = submitRun(checked, run.id);
  await load();
  await save(finished);
  const restored = (await load())!;
  expect(restored.questionAttempts).toMatchObject([{ runId: run.id, collectionId: run.collectionId,
    snapshot: { id: "c" }, correct: true }]);
  expect(restored.assessmentRuns).toMatchObject([{ id: run.id, origins: { b: "bank", c: "second" },
    submitted: expect.any(Number) }]);
});

it("returns to the same visible part of the question type, including a partially scrolled question", () => {
  const above = { getBoundingClientRect: () => ({ bottom: 38 }) };
  const item = { id: "question-b", focus: vi.fn(), getBoundingClientRect: () => ({ top: 40, bottom: 120 }) };
  const reader = { scrollTop: 420, getBoundingClientRect: () => ({ top: 52 }), contains: () => true,
    querySelectorAll: () => [above, item], ownerDocument: { getElementById: (id: string) => id === item.id && item } };
  const element = reader as unknown as HTMLElement;
  const spot = captureTypeSpot(element)!;
  expect(spot).toEqual({ itemId: item.id, scroll: 420, top: 40 });
  reader.scrollTop = 380;
  item.getBoundingClientRect = () => ({ top: 80, bottom: 160 });
  returnToSpot(element, spot);
  expect(reader.scrollTop).toBe(420);
  expect(item.focus).toHaveBeenCalledWith({ preventScroll: true });
});
