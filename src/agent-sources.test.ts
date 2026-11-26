import { expect, it } from "vitest";
import { blank, type Course } from "./model";
import { newItem, saveCollection, type QuestionCollection } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { handleSourceRequest } from "./agent-sources";
import { prepareQuestionDraftImport } from "./agent-question-drafts";

function fixture() {
  let w = blank();
  const a: Course = { id: "course-a", title: "Synthetic A", subject: "Fixture", description: "", objectives: [],
    readingSchedule: [{ id: "day-a", date: "2026-11-25", topic: "Fixture", items: [{ kind: "source", target: "shared", title: "Shared", scope: "All" }, { kind: "source", target: "only-a", title: "A", scope: "All" }] }] };
  const b: Course = { ...a, id: "course-b", title: "Synthetic B", readingSchedule: [{ ...a.readingSchedule![0], id: "day-b", items: [{ kind: "source", target: "shared", title: "Shared", scope: "All" }, { kind: "source", target: "only-b", title: "B", scope: "All" }] }] };
  w.courses = [a, b];
  const text = "A😀B \n exact line";
  w.sources = ["shared", "only-a", "only-b"].map((id) => ({ id, title: `Synthetic ${id}`, location: "PRIVATE-LOCAL-PATH", author: "Fixture", kind: "text", current: "r2", missing: false,
    revisions: [{ id: "r1", text, original: "PRIVATE-ORIGINAL", name: "PRIVATE-NAME", created: 1, modified: 1 },
      { id: "r2", text: "First PDF page.\n\nSecond PDF page.", original: "PRIVATE-ORIGINAL", name: "PRIVATE-NAME", created: 2, modified: 2,
        extraction: { adapter: "pdfjs" as const, version: "fixture", warnings: [], pages: [{ number: 1, text: "First PDF page." }, { number: 2, text: "Second PDF page." }] } }] }));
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
