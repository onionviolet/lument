import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blank, type Course, type Workspace } from "./model";
import { answerRun, newItem, saveCollection, setItemMeta, startRun, submitRun } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { coursePractice } from "./course-practice";
import { reviewedObjectiveLink } from "./emt-objectives";
import { place } from "./emt";
import { startTransferPractice, transferPractice } from "./transfer-practice";
import { exportBackup, readBackup } from "./backup";

// All text is original and synthetic. Useful shape for browser proof fixtures:
// one missed, one unseen reviewed variant, one unlinked keyword lookalike.
export function transferFixture() {
  let w = blank();
  const text = "Synthetic rule: identify scene hazards before entry.";
  w.sources = [{ id: "transfer-source", title: "Synthetic transfer", location: "", author: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text, original: text, name: "synthetic.txt", created: 1, modified: 1 }] }];
  const course: Course = { id: "transfer-course", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] };
  w.courses = [course];
  w = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Module", objectiveIds: ["hazards"] }],
    objectives: [{ id: "hazards", title: "Identify scene hazards", sourceId: "transfer-source", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
  const source = { id: "transfer-source", revision: "r1", title: "Synthetic transfer", excerpt: text };
  const first = { ...newItem(source), id: "missed", prompt: "Identify scene hazards before entry.",
    options: [{ id: "a", text: "Check hazards", rationale: "Fixture" }, { id: "b", text: "Ignore hazards", rationale: "Fixture" }], key: ["a"] };
  const variant = { ...structuredClone(first), id: "variant", prompt: "A synthetic scene has an entry hazard. What should you do first?" };
  const unlinked = { ...structuredClone(first), id: "lookalike", prompt: "Identify scene hazards in another unreviewed example." };
  const collection = { id: "transfer-set", title: "Synthetic transfer questions", updated: 1, items: [first, variant, unlinked] };
  w = saveCollection(w, collection);
  const objective = coursePractice(w, course)[0].objectives[0];
  for (const q of [first, variant]) w = setItemMeta(w, q.id, { objectiveLinks: [reviewedObjectiveLink(place(q, collection), objective.objective, "transfer-source", "r1")] });
  const current = w.questionCollections![0];
  w = startRun(w, current, "test", [current.items[0]], 0, 100);
  const run = w.assessmentRuns![0];
  w = answerRun(w, run.id, "missed", ["b"], 101);
  w = submitRun(w, run.id, 102);
  return { w, course, missed: w.questionAttempts![0].snapshot };
}

describe("reviewed objective transfer practice", () => {
  it("starts only an unseen linked variant, preserving course origins and the missed history", () => {
    const { w, missed, course } = transferFixture();
    const before = structuredClone(w);
    expect(transferPractice(w, missed).map((g) => [g.objectiveId, g.items.map((p) => p.q.id)])).toEqual([["hazards", ["variant"]]]);
    const next = startTransferPractice(w, missed, course.id, "hazards", 200);
    expect(next.assessmentRuns!.at(-1)).toMatchObject({ mode: "practice", collectionId: `course-practice:${course.id}`, origins: { variant: "transfer-set" } });
    expect(next.assessmentRuns!.at(-1)!.items.map((q) => q.id)).toEqual(["variant"]);
    expect(next.questionAttempts).toEqual(before.questionAttempts);
    expect(w).toEqual(before);
    expect(transferPractice(next, missed)).toEqual([]);
  });

  it("keeps other courses' reviewed questions available when one structure note needs repair", () => {
    const { w, course, missed } = transferFixture();
    w.courses.unshift({ ...course, id: "broken" });
    w.notes.push({ ...w.notes[0], id: "broken-structure", title: "Course structure · broken", body: "Unfinished edit" });
    expect(transferPractice(w, missed).map(group => group.courseId)).toEqual([course.id]);
  });

  it("excludes stale source revisions and changed objective text", () => {
    const { w, missed } = transferFixture();
    const changed = structuredClone(w);
    changed.sources[0].current = "r2";
    changed.sources[0].revisions.push({ ...changed.sources[0].revisions[0], id: "r2" });
    expect(transferPractice(changed, missed)).toEqual([]);
    const course = w.courses[0];
    const renamed = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Module", objectiveIds: ["hazards"] }],
      objectives: [{ id: "hazards", title: "Changed objective", sourceId: "transfer-source", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
    expect(transferPractice(renamed, missed)).toEqual([]);
  });

  it("requires a fresh reviewed link after question edits and rechecks retired state at start", () => {
    const { w, missed, course } = transferFixture();
    const edited = structuredClone(w);
    edited.questionCollections![0].items[1].prompt += " Changed.";
    expect(transferPractice(edited, missed)).toEqual([]);
    const objective = coursePractice(edited, course)[0].objectives[0];
    const item = edited.questionCollections![0].items[1];
    const reviewed = setItemMeta(edited, item.id, { objectiveLinks: [reviewedObjectiveLink(place(item, edited.questionCollections![0]), objective.objective, "transfer-source", "r1")] });
    expect(transferPractice(reviewed, missed)[0].items[0].q.id).toBe("variant");
    const retired = setItemMeta(reviewed, item.id, { status: "retired" });
    expect(transferPractice(retired, missed)).toEqual([]);
    expect(() => startTransferPractice(retired, missed, course.id, "hazards")).toThrow(/No unseen/);
    expect(transferPractice(setItemMeta(reviewed, item.id, { status: "draft" }), missed)).toEqual([]);
  });

  it("excludes duplicate demands, prior attempts and snapshots opened without answering", () => {
    const { w, missed } = transferFixture();
    const duplicate = structuredClone(w);
    duplicate.questionCollections![0].items[1].prompt = missed.prompt;
    const objective = coursePractice(duplicate, duplicate.courses[0])[0].objectives[0];
    const copy = duplicate.questionCollections![0].items[1];
    const linkedDuplicate = setItemMeta(duplicate, copy.id, { objectiveLinks: [reviewedObjectiveLink(place(copy, duplicate.questionCollections![0]), objective.objective, "transfer-source", "r1")] });
    expect(transferPractice(linkedDuplicate, missed)).toEqual([]);
    const attempted: Workspace = { ...w, questionAttempts: [...w.questionAttempts!, { ...w.questionAttempts![0], id: "other", snapshot: w.questionCollections![0].items[1] }] };
    expect(transferPractice(attempted, missed)).toEqual([]);
    const staleSeed = structuredClone(w);
    staleSeed.questionCollections![0].items[0].prompt += " Changed.";
    expect(transferPractice(staleSeed, missed)).toEqual([]);
  });
});

const out = process.env.EMT_PROOF_OUT;
it.skipIf(!out)("writes a portable synthetic missed-result transfer fixture", async () => {
  const { w, missed } = transferFixture();
  const exported = await exportBackup(w, async () => undefined);
  const restored = await readBackup(exported.blob);
  expect(restored.workspace.questionAttempts).toHaveLength(1);
  expect(transferPractice(restored.workspace, missed)[0].items.map((p) => p.q.id)).toEqual(["variant"]);
  mkdirSync(out!, { recursive: true });
  writeFileSync(join(out!, "transfer-synthetic.lumen.zip"), new Uint8Array(await exported.blob.arrayBuffer()));
});
