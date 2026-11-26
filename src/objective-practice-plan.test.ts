import { describe, expect, it } from "vitest";
import { blank, type Course, type Workspace } from "./model";
import { answerRun, checkPractice, newItem, saveCollection, setItemMeta, startRun, submitRun } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { place } from "./emt";
import { reviewedObjectiveLink } from "./emt-objectives";
import { OBJECTIVE_PRACTICE_BATCH, objectivePracticePlan, startObjectivePracticePlan } from "./objective-practice-plan";

function fixture() {
  let w = blank();
  const text = "Synthetic source for two reviewed objectives.";
  w.sources = [{ id: "source", title: "Synthetic source", location: "", author: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text, original: text, name: "fixture.txt", created: 1, modified: 1 }] }];
  const course: Course = { id: "course", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] };
  w.courses = [course];
  const objectives = [{ id: "first", title: "First objective", sourceId: "source", sourceRevision: "r1" }, { id: "second", title: "Second objective", sourceId: "source", sourceRevision: "r1" }];
  w = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Unit", objectiveIds: ["first", "second"] }], objectives, prerequisites: {}, artifacts: {} });
  const items = Array.from({ length: 8 }, (_, i) => ({ ...newItem({ id: "source", revision: "r1", title: "Synthetic source", excerpt: text }),
    id: `q${i}`, prompt: `Synthetic question ${i}`, options: [{ id: "a", text: "Correct", rationale: "Fixture" }, { id: "b", text: "Wrong", rationale: "Fixture" }], key: ["a"] }));
  const collection = { id: "questions", title: "Synthetic questions", items, updated: 1 };
  w = saveCollection(w, collection);
  for (const [i, q] of items.entries()) {
    const objective = objectives[i < 6 ? 0 : 1];
    w = setItemMeta(w, q.id, { objectiveLinks: [reviewedObjectiveLink(place(q, collection), { id: objective.id, text: objective.title, kind: "knowledge" }, "source", "r1")] });
  }
  return { w, course };
}
function checked(w: Workspace, id: string, correct: boolean, time: number) {
  const c = w.questionCollections![0], q = c.items.find((item) => item.id === id)!;
  w = startRun(w, c, "practice", [q], 0, time);
  const run = w.assessmentRuns!.at(-1)!;
  w = answerRun(w, run.id, id, [correct ? "a" : "b"], time + 1);
  w = checkPractice(w, run.id, id, time + 2);
  return submitRun(w, run.id, time + 3);
}

describe("bounded objective practice recommendation", () => {
  it("chooses a deterministic small batch with a specific objective, case order and origins", () => {
    const { w, course } = fixture();
    const first = objectivePracticePlan(w, course, 100);
    expect(first.objectiveTitles).toEqual(["First objective"]);
    expect(first.items.map((p) => p.q.id)).toEqual(["q0", "q1", "q2"]);
    expect(first.count).toBe(OBJECTIVE_PRACTICE_BATCH);
    expect(first.reason).toContain("3 current questions not tried yet");
    expect(objectivePracticePlan(w, course, 100)).toEqual(first);
    const next = startObjectivePracticePlan(w, course, 100);
    expect(next.assessmentRuns!.at(-1)).toMatchObject({ collectionId: "course-practice:course", mode: "practice", origins: { q0: "questions", q1: "questions", q2: "questions" } });
    expect(next.assessmentRuns!.at(-1)!.items).toHaveLength(3);
    expect(w.assessmentRuns).toBeUndefined();
  });

  it("prioritizes actual scheduled due work over unseen work and respects the deadline", () => {
    let { w, course } = fixture();
    w = checked(w, "q6", true, 100);
    expect(objectivePracticePlan(w, course, 200).objectiveIds).toEqual(["first"]);
    const due = objectivePracticePlan(w, course, 86400102);
    expect(due.objectiveIds).toEqual(["second"]);
    expect(due.items[0].q.id).toBe("q6");
    expect(due.reason).toContain("1 scheduled review due");
  });

  it("does not refill completed non-due objectives or use a historical miss after correction", () => {
    let { w, course } = fixture();
    w = checked(w, "q0", false, 100);
    w = checked(w, "q0", true, 110);
    for (let i = 1; i < 6; i++) w = checked(w, `q${i}`, true, 120 + i);
    expect(objectivePracticePlan(w, course, 200).objectiveIds).toEqual(["second"]);
    for (let i = 6; i < 8; i++) w = checked(w, `q${i}`, true, 130 + i);
    const none = objectivePracticePlan(w, course, 200);
    expect(none.count).toBe(0);
    expect(none.reason).toContain("No current reviewed questions");
    expect(() => startObjectivePracticePlan(w, course, 200)).toThrow(/No current/);
  });

  it("resumes an unfinished course run and guards launch while a test is active", () => {
    const { w, course } = fixture();
    const next = startObjectivePracticePlan(w, course, 100);
    const plan = objectivePracticePlan(next, course, 200);
    expect(plan.resumeRunId).toBe(next.assessmentRuns![0].id);
    expect(plan.items).toEqual([]);
    expect(() => startObjectivePracticePlan(next, course, 200)).toThrow(/unfinished/);
    const c = w.questionCollections![0];
    const test = startRun(w, c, "test", [c.items[0]], 0, 100);
    expect(() => startObjectivePracticePlan(test, course, 200)).toThrow(/existing test/);
  });

  it("omits stale objective/item links, stale source revisions and retired questions", () => {
    const { w, course } = fixture();
    const changed = structuredClone(w);
    for (const q of changed.questionCollections![0].items) q.prompt += " edited";
    expect(objectivePracticePlan(changed, course, 100).count).toBe(0);
    const retired = structuredClone(w);
    for (const q of retired.questionCollections![0].items) q.meta = { ...q.meta, status: "retired" };
    expect(objectivePracticePlan(retired, course, 100).count).toBe(0);
    const stale = structuredClone(w);
    stale.sources[0].current = "r2";
    expect(objectivePracticePlan(stale, course, 100).count).toBe(0);
    expect(objectivePracticePlan(w, { ...course, id: "unrelated" }, 100).count).toBe(0);
    const renamed = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Unit", objectiveIds: ["first", "second"] }],
      objectives: [{ id: "first", title: "Changed first objective", sourceId: "source", sourceRevision: "r1" }, { id: "second", title: "Changed second objective", sourceId: "source", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
    expect(objectivePracticePlan(renamed, course, 100).count).toBe(0);
  });

  it("preserves selected case order without pulling all remaining variants into the run", () => {
    let { w, course } = fixture();
    for (const q of w.questionCollections![0].items.slice(0, 2)) {
      q.case = { id: "shared-case", text: "Synthetic shared case." };
      w = setItemMeta(w, q.id, { objectiveLinks: [reviewedObjectiveLink(place(q, w.questionCollections![0]), { id: "first", text: "First objective", kind: "knowledge" }, "source", "r1")] });
    }
    w = checked(w, "q0", true, 100);
    w = checked(w, "q1", false, 110);
    const plan = objectivePracticePlan(w, course, 86400200);
    expect(plan.items.map((p) => p.q.id)).toEqual(["q0", "q1", "q2"]);
    expect(plan.count).toBe(3);
  });

  it("offers only still-latest misses as optional early retries after unseen work", () => {
    let { w, course } = fixture();
    for (let i = 0; i < 8; i++) w = checked(w, `q${i}`, i !== 0, 100 + i);
    const plan = objectivePracticePlan(w, course, 200);
    expect(plan.items.map((p) => p.q.id)).toEqual(["q0"]);
    expect(plan.reason).toContain("optional retry before the next scheduled review");
  });
});
