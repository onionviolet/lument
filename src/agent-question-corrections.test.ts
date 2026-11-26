import { expect, it } from "vitest";
import { blank, type Course } from "./model";
import { newItem, saveCollection, startRun, answerRun, submitRun } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { prepareQuestionDraftImport, questionDraftImportSaved, type QuestionImportRecord } from "./agent-question-drafts";
import { handleQuestionDraftRead, prepareQuestionCorrection } from "./agent-question-corrections";
import { handleRequest, type RequestContext } from "./agent-requests";

function fixture() {
  let w = blank();
  const sources = ["a", "b"].map((id) => ({ id, revision: "r1", title: `Synthetic ${id}`, excerpt: `Synthetic ${id} passage.` }));
  w.sources = sources.map((source) => ({ id: source.id, title: source.title, location: "", author: "Fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }));
  w.courses = sources.map((source): Course => ({ id: source.id, title: `Synthetic course ${source.id}`, subject: "Fixture", description: "", objectives: [] }));
  for (const course of w.courses) w = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Synthetic unit", objectiveIds: [course.id + "-objective"] }],
    objectives: [{ id: course.id + "-objective", title: "Synthetic objective", sourceId: course.id, sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
  const q = { ...newItem(sources[0]), id: "synthetic-q", prompt: "Synthetic old prompt", objectiveId: "a-objective",
    options: [{ id: "a", text: "Alpha", rationale: "Fixture" }, { id: "b", text: "Beta", rationale: "Fixture" }], key: ["a"], explanation: "Fixture" };
  const baseline = { id: "synthetic-baseline", title: "Synthetic scored history", updated: 1,
    items: [{ ...q, id: "synthetic-baseline-question", meta: { status: "reviewed" as const, keyOrigin: "learner" as const } }] };
  w = saveCollection(w, baseline);
  w = startRun(w, baseline, "test", baseline.items, 0, 1);
  const runId = w.assessmentRuns![0].id;
  w = submitRun(answerRun(w, runId, baseline.items[0].id, ["a"], 2), runId, 3);
  w = prepareQuestionDraftImport(w, { id: "draft-a", title: "Synthetic draft A", items: [q, { ...q, id: "synthetic-sibling" }] }, 10, "a").workspace;
  w = prepareQuestionDraftImport(w, { id: "draft-b", title: "PRIVATE other course", items: [{ ...q, id: "other-q", source: sources[1], objectiveId: "b-objective" }] }, 20, "b").workspace;
  const read = handleQuestionDraftRead({ kind: "read-course-question-draft", courseId: "a", draftId: "agent-draft:draft-a", itemId: q.id }, w);
  if (read.kind !== "course-question-draft") throw new Error("Fixture read failed");
  const input = { courseId: "a", draftId: read.draftId, itemId: q.id, expectedQuestion: read.question, question: { ...read.question, prompt: "Synthetic corrected prompt" } };
  return { w, input, read };
}

it("discovers only scoped unreviewed locators and returns an exact bounded per-question guard", () => {
  const { w, input, read } = fixture();
  const first = handleQuestionDraftRead({ kind: "list-course-question-drafts", courseId: "a", limit: 1 }, w);
  expect(first).toMatchObject({ total: 2, nextOffset: 1, questions: [{ draftId: input.draftId, itemId: input.itemId, revision: 1 }] });
  expect(JSON.stringify(first)).not.toMatch(/PRIVATE|old prompt|key/);
  expect(read.question).toEqual(JSON.parse(w.questionDrafts![0].body).items[0]);
  expect(() => handleQuestionDraftRead({ kind: "read-course-question-draft", courseId: "b", draftId: input.draftId, itemId: input.itemId }, w)).toThrow(/configured course/);
  expect(() => handleQuestionDraftRead({ kind: "list-course-question-drafts", courseId: "a", limit: 51 }, w)).toThrow(/range/);
});

it("replaces exactly one question while preserving concurrent title edits, siblings, order and scored history; retries are exact no-ops", () => {
  const { w, input } = fixture();
  const original = JSON.parse(w.questionDrafts![0].body);
  const edited = { ...original, title: "Synthetic learner's latest title", updated: 30 };
  w.questionDrafts![0] = { ...w.questionDrafts![0], body: JSON.stringify(edited), updated: 30 };
  const before = structuredClone(w);
  const result = prepareQuestionCorrection(w, { ...input, question: { ...input.question, meta: { status: "verified", keyOrigin: "printed", starred: true } } }, 40);
  const saved = JSON.parse(result.workspace.questionDrafts![0].body);
  expect(saved.title).toBe(edited.title);
  expect(saved.items.map((q: { id: string }) => q.id)).toEqual([input.itemId, "synthetic-sibling"]);
  expect(saved.items[1]).toEqual(original.items[1]);
  expect(saved.items[0]).toMatchObject({ prompt: "Synthetic corrected prompt", revision: 2, meta: { status: "draft", keyOrigin: "agent", batchId: "draft-a" } });
  expect(saved.items[0].meta.starred).toBeUndefined();
  expect(result.workspace.questionCollections).toBe(w.questionCollections);
  expect(result.workspace.assessmentRuns).toBe(w.assessmentRuns);
  expect(result.workspace.questionAttempts).toBe(w.questionAttempts);
  expect(w.questionAttempts).toHaveLength(1);
  expect(result.workspace.assessmentRuns![0].score).toBe(1);
  expect(result.workspace.questionDrafts![1]).toBe(w.questionDrafts![1]);
  expect(w).toEqual(before);
  const replay = prepareQuestionCorrection(result.workspace, input, 100);
  expect(replay.workspace).toBe(result.workspace);
  expect(replay.receipt.repeated).toBe(true);
});

it("refuses stale guards, ID changes, promoted or published items, wrong scopes, invalid passages and no-op patches", () => {
  const { w, input } = fixture();
  for (const patch of [
    { expectedQuestion: { ...input.expectedQuestion, prompt: "stale" } }, { question: { ...input.question, id: "different" } },
    { courseId: "b" }, { question: { ...input.question, source: { ...input.question.source, excerpt: "Not in source" } } },
    { question: input.expectedQuestion }, { question: { ...input.question, prompt: "x".repeat(32000) } },
  ]) expect(() => prepareQuestionCorrection(w, { ...input, ...patch })).toThrow();
  const promoted = structuredClone(w), body = JSON.parse(promoted.questionDrafts![0].body);
  body.items[0].meta.status = "reviewed";
  promoted.questionDrafts![0].body = JSON.stringify(body);
  expect(() => prepareQuestionCorrection(promoted, input)).toThrow(/unreviewed/);
  const published = { ...w, questionCollections: [{ id: "live", title: "Synthetic live", items: [input.expectedQuestion], updated: 1 }] };
  expect(() => prepareQuestionCorrection(published, input)).toThrow(/unreviewed/);
});

it("requires durable readback before success and supports completed-ID dedup plus lost-receipt retry", async () => {
  const { w, input } = fixture();
  let current = w, durable = w;
  const context: RequestContext = { sets: () => [], saved: async () => undefined, done: new Map(),
    correctQuestion: async (value) => { const prepared = prepareQuestionCorrection(current, value, 50); current = prepared.workspace; return prepared; },
    savedQuestions: async (prepared) => questionDraftImportSaved(prepared, durable.questionDrafts!.map((value): QuestionImportRecord => ({ kind: "draft", id: value.id, value }))) };
  const request = { version: 1, id: "correction-request", kind: "correct-question-draft", ...input };
  expect(await handleRequest(request, context)).toMatchObject({ ok: false, error: expect.stringMatching(/confirmed/) });
  expect(context.done.size).toBe(0);
  durable = structuredClone(current);
  expect(await handleRequest(request, context)).toMatchObject({ ok: true, kind: "question-draft-corrected", repeated: true, revision: 2 });
  expect(await handleRequest(request, context)).toMatchObject({ ok: true, repeated: true, revision: 2 });
  expect(current.questionDrafts![0].updated).toBe(50);
});
