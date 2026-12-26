import { expect, it } from "vitest";
import { blank, type Course } from "./model";
import { newItem, saveCollection, type QuestionCollection } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { handleSourceRequest, requireJobAccess } from "./agent-sources";
import { handleQuestionDraftRead, prepareQuestionCorrection } from "./agent-question-corrections";
import { prepareQuestionDraftImport, questionDraftImportSaved } from "./agent-question-drafts";
import { exportBackup, readBackup } from "./backup";
import { pageText } from "./document-contract";
import { confirmAndReview, importDraftBody } from "./emt";
import { validate } from "./storage";

function fixture() {
  let w = blank();
  const a: Course = { id: "course-a", title: "Synthetic A", subject: "Fixture", description: "", objectives: [],
    readingSchedule: [{ id: "day-a", date: "2026-11-25", topic: "Fixture", items: [{ kind: "source", target: "shared", title: "Shared", scope: "All" }, { kind: "source", target: "only-a", title: "A", scope: "All" }] }] };
  const b: Course = { ...a, id: "course-b", title: "Synthetic B", readingSchedule: [{ ...a.readingSchedule![0], id: "day-b", items: [{ kind: "source", target: "shared", title: "Shared", scope: "All" }, { kind: "source", target: "only-b", title: "B", scope: "All" }] }] };
  w.courses = [a, b];
  const text = "A😀B \n exact line";
  const pages = [{ number: 1, text: "First PDF page." }, { number: 2, text: "Second PDF page." }];
  w.sources = ["shared", "only-a", "only-b"].map((id) => ({ id, title: `Synthetic ${id}`, location: "PRIVATE-LOCAL-PATH", author: "Fixture", kind: "text", current: "r2", missing: false,
    revisions: [{ id: "r1", text, original: "PRIVATE-ORIGINAL", name: "PRIVATE-NAME", created: 1, modified: 1 },
      { id: "r2", text: pageText(pages), original: "PRIVATE-ORIGINAL", name: "PRIVATE-NAME", created: 2, modified: 2,
        extraction: { adapter: "pdfjs" as const, version: "fixture", warnings: [], pages } }] }));
  for (const [course, id, sourceId] of [[a, "objective-a", "only-a"], [b, "objective-b", "only-b"]] as const)
    w = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Unit", objectiveIds: [id] }], objectives: [{ id, title: id, sourceId, sourceRevision: "r2" }], prerequisites: {}, artifacts: {} });
  const q = { ...newItem({ id: "shared", revision: "r1", title: "Synthetic shared", excerpt: text }), id: "new-q", prompt: "Synthetic choose A",
    options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"] };
  return { w, q, draft: { id: "draft", title: "Synthetic scoped draft", items: [q] } };
}

it("lists only course member sources with pagination and permits shared ownership without paths or originals", () => {
  const { w } = fixture(), before = structuredClone(w);
  const first = handleSourceRequest({ kind: "list-course-sources", courseId: "course-a", limit: 1 }, w);
  expect(first).toMatchObject({ ok: true, kind: "course-sources", total: 2, offset: 0, nextOffset: 1, sources: [{ id: "shared", currentRevision: "r2", revisionCount: 2 }] });
  const second = handleSourceRequest({ kind: "list-course-sources", courseId: "course-a", offset: 1, limit: 1 }, w);
  expect(second).toMatchObject({ nextOffset: null, sources: [{ id: "only-a" }] });
  const other = handleSourceRequest({ kind: "list-course-sources", courseId: "course-b" }, w);
  expect(other.kind === "course-sources" && other.sources.map((s) => s.id)).toEqual(["shared", "only-b"]);
  expect(JSON.stringify([first, second, other])).not.toMatch(/PRIVATE/);
  expect(w).toEqual(before);
});

it("applies the learner's saved restriction to course reads and draft imports", () => {
  const { w, draft } = fixture();
  w.coursePolicies = [{ id: "course-a", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 1 }];
  const read = { kind: "read-source-revision", courseId: "course-b", sourceId: "only-b" };
  expect(handleSourceRequest(read, w)).toMatchObject({ ok: true, sourceId: "only-b" });
  expect(handleSourceRequest({ kind: "list-course-sources", courseId: "course-b" }, w))
    .toMatchObject({ sources: [{ id: "only-b" }] });
  expect(() => handleSourceRequest({ kind: "list-course-sources", courseId: "course-a" }, w)).toThrow(/course policy/);
  expect(() => prepareQuestionDraftImport(w, draft, 100, "course-a")).toThrow(/course policy/);
  expect(w.questionDrafts ?? []).toEqual([]);
});

it("reads historical exact UTF16 excerpts, page-relative ranges and bounded revision metadata", () => {
  const { w } = fixture();
  const old = handleSourceRequest({ kind: "read-source-revision", courseId: "course-a", sourceId: "shared", revisionId: "r1", offset: 1, limit: 2, revisionLimit: 1 }, w);
  expect(old).toMatchObject({ text: "😀", offset: 1, endOffset: 3, nextOffset: 3, isCurrent: false, revisionId: "r1", revisions: [{ id: "r2" }], nextRevisionOffset: 1 });
  const page = handleSourceRequest({ kind: "read-source-revision", courseId: "course-a", sourceId: "shared", page: 2, offset: 7, limit: 8, revisionOffset: 1, revisionLimit: 1 }, w);
  expect(page).toMatchObject({ page: 2, pageCount: 2, text: "PDF page", offset: 7, endOffset: 15, nextOffset: 15, revisions: [{ id: "r1" }], nextRevisionOffset: null });
  expect(JSON.stringify([old, page])).not.toMatch(/PRIVATE/);
  const end = handleSourceRequest({ kind: "read-source-revision", courseId: "course-a", sourceId: "shared", page: 1, offset: 15 }, w);
  expect(end).toMatchObject({ text: "", nextOffset: null, offset: 15, total: 15 });
});

it("refuses unrelated sources, unavailable courses/revisions/pages and invalid range bounds", () => {
  const { w } = fixture();
  const base = { kind: "read-source-revision", courseId: "course-a", sourceId: "shared" };
  expect(() => handleSourceRequest({ ...base, sourceId: "only-b" }, w)).toThrow(/does not belong/);
  for (const courseId of [undefined, "missing", 5]) expect(() => handleSourceRequest({ ...base, courseId }, w)).toThrow(/configured course/);
  for (const extra of [{ revisionId: "missing" }, { offset: -1 }, { offset: 0.5 }, { offset: 1000000 }, { limit: 0 }, { limit: 16001 }, { page: 0 }, { page: 3 }, { revisionId: "r1", page: 1 }, { revisionOffset: 3 }, { revisionLimit: 21 }])
    expect(() => handleSourceRequest({ ...base, ...extra }, w)).toThrow();
  expect(() => handleSourceRequest({ kind: "list-course-sources", courseId: "course-a", offset: 3 }, w)).toThrow();
  expect(() => handleSourceRequest(base, null)).toThrow(/workspace/);
});

it("binds configured draft writes to course sources and objectives while keeping unconfigured imports compatible", () => {
  const { w, q, draft } = fixture();
  const scoped = prepareQuestionDraftImport(w, { ...draft, items: [{ ...q, objectiveId: "objective-a" }] }, 100, "course-a");
  expect(scoped.receipt).toMatchObject({ courseId: "course-a", added: 1 });
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [{ ...q, objectiveId: "objective-b" }] }, 100, "course-a")).toThrow(/objective/);
  const unrelated = { ...q, source: { ...q.source, id: "only-b" } };
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [unrelated] }, 100, "course-a")).toThrow(/source does not belong/);
  expect(prepareQuestionDraftImport(w, { ...draft, items: [unrelated] }, 100).receipt).toMatchObject({ added: 1 });
  expect(() => prepareQuestionDraftImport(w, draft, 100, "missing")).toThrow(/configured course/);
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [{ ...q, meta: { objectiveLinks: [{ sourceId: "only-b", revision: "r1", objectiveId: "objective-b", objectiveText: "Other", questionFingerprint: "claim" }] } }] }, 100, "course-a")).toThrow(/objective/);
});

it("keeps new drafts, receipts and corrections in the creating course even when both courses share the source", async () => {
  const { w, q, draft } = fixture();
  const first = prepareQuestionDraftImport(w, draft, 100, "course-a");
  const [stored] = first.workspace.questionDrafts!;
  expect(stored.agentCourseId).toBe("course-a");
  const backup = await readBackup((await exportBackup(first.workspace, async () => undefined)).blob);
  expect(backup.version).toBe(8);
  expect(() => validate({ format: "lumen-backup", version: 7, workspace: backup.workspace }, { version: 7 })).toThrow(/v7/);
  const restored = backup.workspace;
  expect(restored.questionDrafts).toEqual([stored]);
  expect(questionDraftImportSaved(first, [{ kind: "draft", id: stored.id, value: { ...stored, agentCourseId: "course-b" } }])).toBe(false);

  const next = { ...draft, title: "Different course", items: [{ ...q, id: "next-q" }] };
  expect(() => prepareQuestionDraftImport(restored, next, 200, "course-b")).toThrow(/new collection ID/);
  const exactItemInAnotherBatch = { ...draft, id: "other-batch", items: [{ ...q, meta: { batchId: draft.id } }] };
  expect(() => prepareQuestionDraftImport(restored, exactItemInAnotherBatch, 200, "course-b")).toThrow(/new collection ID/);
  expect(() => prepareQuestionDraftImport(restored, next, 200)).toThrow(/new collection ID/);
  const learnerImport = importDraftBody(restored, JSON.stringify(next), 200);
  expect(learnerImport.workspace.questionDrafts?.[0].agentCourseId).toBe("course-a");
  expect(learnerImport.added).toBe(1);
  const other = handleQuestionDraftRead({ kind: "list-course-question-drafts", courseId: "course-b" }, restored);
  expect(other).toMatchObject({ questions: [] });
  const read = { kind: "read-course-question-draft", draftId: stored.id, itemId: q.id };
  expect(() => handleQuestionDraftRead({ ...read, courseId: "course-b" }, restored)).toThrow(/unavailable/);
  const exact = handleQuestionDraftRead({ ...read, courseId: "course-a" }, restored);
  expect(exact.kind).toBe("course-question-draft");
  if (exact.kind !== "course-question-draft") throw new Error("Expected an exact question.");
  expect(() => prepareQuestionCorrection(restored, { ...read, courseId: "course-b", expectedQuestion: exact.question, question: { ...exact.question, explanation: "A different key explanation" } })).toThrow(/unavailable/);

  const second = prepareQuestionDraftImport(restored, next, 200, "course-a");
  expect(second.receipt).toMatchObject({ draftId: stored.id, title: draft.title, added: 1, itemCount: 2 });
  expect(prepareQuestionDraftImport(second.workspace, next, 300, "course-a").receipt).toMatchObject({ draftId: stored.id, repeated: true, added: 0, skipped: 1 });
  expect(prepareQuestionDraftImport(second.workspace, { ...next, id: "course-b-batch", items: [{ ...q, id: "course-b-q" }] }, 300, "course-b").receipt).toMatchObject({ courseId: "course-b", added: 1, itemCount: 1 });
  expect(restored.questionDrafts).toEqual([stored]);

  const collection = JSON.parse(stored.body) as QuestionCollection;
  const published = saveCollection(restored, { ...collection, items: collection.items.map(confirmAndReview) });
  expect(() => prepareQuestionDraftImport(published, draft, 400, "course-a")).toThrow(/new collection ID/);
  expect(published.questionCollections?.find((entry) => entry.id === collection.id)?.items).toHaveLength(1);
});

it("refuses to claim a shared legacy batch while allowing a uniquely attributable append", () => {
  const { w, q, draft } = fixture();
  const old = prepareQuestionDraftImport(w, draft, 100).workspace;
  const next = { ...draft, items: [{ ...q, id: "additional" }] };
  for (const courseId of ["course-a", "course-b"])
    expect(() => prepareQuestionDraftImport(old, next, 200, courseId)).toThrow(/new collection ID/);
  const exclusive = { ...draft, items: [{ ...q, source: { ...q.source, id: "only-a" } }] };
  const uniqueOld = prepareQuestionDraftImport(w, exclusive, 100).workspace;
  const append = prepareQuestionDraftImport(uniqueOld, next, 200, "course-a");
  expect(append.workspace.questionDrafts?.[0].agentCourseId).toBe("course-a");
  expect(append.receipt).toMatchObject({ added: 1, itemCount: 2 });
});

it("discovers scoped graph objective IDs that can be inspected and explicitly promoted normally", () => {
  const { w, q, draft } = fixture();
  const result = handleSourceRequest({ kind: "list-course-objectives", courseId: "course-a", limit: 1 }, w);
  expect(result).toMatchObject({ kind: "course-objectives", total: 1, nextOffset: null, objectives: [
    { id: "objective-a", title: "objective-a", kind: "graph", sourceId: "only-a", sourceRevision: "r2", state: "current", units: [{ id: "unit", title: "Unit" }] },
  ] });
  const prepared = prepareQuestionDraftImport(w, { ...draft, items: [{ ...q, objectiveId: "objective-a" }] }, 100, "course-a");
  const inspected = JSON.parse(prepared.workspace.questionDrafts![0].body) as QuestionCollection;
  expect(inspected.items[0].meta?.status).toBe("draft");
  inspected.items[0].meta = { ...inspected.items[0].meta, status: "reviewed", keyOrigin: "learner" };
  expect(() => saveCollection(prepared.workspace, inspected)).not.toThrow();
});

it("paginates legacy and graph metadata with honest availability states and no learner or passage data", () => {
  let { w } = fixture();
  const course = w.courses[0];
  course.objectives = [{ id: "legacy-a", title: "Synthetic legacy objective", sourceId: "shared", setId: "", introduced: true, studied: true,
    activity: { id: "private-activity", kind: "number", title: "PRIVATE KEY", prompt: "PRIVATE PROMPT", answer: "PRIVATE ANSWER", sourceId: "shared", tolerance: 0, explanation: "PRIVATE EXPLANATION", hint: "PRIVATE HINT" } }];
  w.notes = w.notes.filter((note) => note.title !== "Course structure · " + course.id);
  w = saveCourseGraph(w, course, { units: [{ id: "unit-a", title: "Synthetic unit", objectiveIds: ["legacy-a", "objective-a", "unbound-a"] }],
    objectives: [{ id: "objective-a", title: "Synthetic graph objective", sourceId: "only-a", sourceRevision: "r1" }, { id: "unbound-a", title: "Synthetic unbound objective" }], prerequisites: {}, artifacts: {} });
  const before = structuredClone(w);
  const first = handleSourceRequest({ kind: "list-course-objectives", courseId: course.id, limit: 1 }, w);
  expect(first).toMatchObject({ total: 3, nextOffset: 1, objectives: [{ id: "legacy-a", kind: "legacy", sourceId: "shared", state: "current", units: [{ id: "unit-a" }] }] });
  const rest = handleSourceRequest({ kind: "list-course-objectives", courseId: course.id, offset: 1, limit: 2 }, w);
  expect(rest).toMatchObject({ nextOffset: null, objectives: [{ id: "objective-a", sourceRevision: "r1", state: "stale" }, { id: "unbound-a", state: "unbound" }] });
  expect(JSON.stringify([first, rest])).not.toMatch(/PRIVATE|objective-b|introduced|studied|answer|attempt|text|reviewed/i);
  const missing = { ...w, sources: w.sources.filter((s) => s.id !== "only-a") };
  expect(handleSourceRequest({ kind: "list-course-objectives", courseId: course.id }, missing)).toMatchObject({ objectives: [{}, { state: "missing" }, {}] });
  for (const extra of [{ limit: 51 }, { limit: 0 }, { offset: -1 }, { offset: 4 }, { offset: 0.5 }, { courseId: "missing" }])
    expect(() => handleSourceRequest({ kind: "list-course-objectives", courseId: course.id, ...extra }, w)).toThrow();
  expect(w).toEqual(before);
});

it("does not infer a stored unit when legacy objectives have no graph, and preserves legacy promotion with unrelated corrupt graphs", () => {
  const { w, q, draft } = fixture();
  const legacy = { id: "legacy", title: "Synthetic legacy", sourceId: "shared", setId: "", introduced: false, studied: false,
    activity: { id: "a", kind: "number" as const, title: "Synthetic", prompt: "Synthetic", answer: "1", sourceId: "shared", tolerance: 0, explanation: "Fixture", hint: "Fixture" } };
  const current = { ...w, courses: [{ ...w.courses[0], objectives: [legacy] }], notes: [] };
  expect(handleSourceRequest({ kind: "list-course-objectives", courseId: "course-a" }, current)).toMatchObject({ objectives: [{ id: "legacy", units: [], unitCount: 0 }] });
  const broken = { ...current, notes: [{ ...w.notes[0], id: "broken", title: "Course structure · course-a", body: "invalid graph", updated: 1 }] };
  expect(() => saveCollection(broken, { ...draft, updated: 1, items: [{ ...q, objectiveId: "legacy", meta: { status: "reviewed", keyOrigin: "learner" } }] })).not.toThrow();
  expect(() => saveCollection(current, { ...draft, updated: 1, items: [{ ...q, objectiveId: "absent" }] })).toThrow(/objective/);
});

it("rechecks titles of completed jobs against shared sources and current course settings", () => {
  const { w, q } = fixture();
  const refs = { collectionIds: ["synthetic"] };
  w.questionCollections = [{ id: "synthetic", title: "Example", items: [q], updated: 1 } as QuestionCollection];
  expect(() => requireJobAccess(w, refs)).not.toThrow();
  const restricted: typeof w = { ...w, coursePolicies: [
    { id: "course-b", aiHelp: "not-allowed", collected: [], examWindows: [], updated: 0 },
  ] };
  expect(() => requireJobAccess(restricted, refs)).toThrow(/policy/);
  expect(() => requireJobAccess(restricted, { collectionIds: ["removed"] })).toThrow(/unavailable/);
  expect(() => requireJobAccess(w, refs)).not.toThrow();
});
