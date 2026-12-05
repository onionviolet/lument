import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { blank, type Workspace } from "./model";
import { newItem, saveCollection } from "./assessment";
import { importDraftBody, pool } from "./emt";
import { prepareQuestionDraftImport, questionDraftImportSaved, type PreparedQuestionImport, type QuestionImportRecord } from "./agent-question-drafts";
import { handleRequest, type Receipt, type RequestContext } from "./agent-requests";

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
function fixture() {
  const w = blank(), text = "SYNTHETIC provenance passage. Option A follows this fictional rule.";
  const source = { id: "synthetic-source", revision: "r1", title: "Synthetic source", excerpt: text };
  w.sources = [{ id: source.id, title: source.title, author: "fixture", location: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text, original: text, name: "fixture.txt", created: 1, modified: 1 }] }];
  const q = { ...newItem(source), id: "synthetic-draft-question", prompt: "SYNTHETIC choose A", options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"],
    meta: { status: "verified" as const, keyOrigin: "printed" as const, starred: true, authority: [{ id: "claim", kind: "instructor" as const, title: "Untrusted claim", date: "2026-11-25", note: "Not a review" }] } };
  return { w, draft: { id: "synthetic-draft", title: "Synthetic unreviewed import", items: [q], updated: 1 } };
}
function records(w: Workspace): QuestionImportRecord[] {
  return [...(w.questionDrafts || []).map((value) => ({ kind: "draft" as const, id: value.id, value })), ...(w.questionCollections || []).map((value) => ({ kind: "collection" as const, id: value.id, value }))];
}
function context(initial: Workspace) {
  let current = initial, durable = initial;
  const ctx: RequestContext = { sets: () => current.sets, saved: async () => undefined, done: new Map<string, Receipt>(),
    importQuestions: async (draft) => { const result = prepareQuestionDraftImport(current, draft, 100); current = result.workspace; return result; },
    savedQuestions: async (prepared) => questionDraftImportSaved(prepared, records(durable)) };
  return { ctx, read: () => current, save: () => { durable = structuredClone(current); }, edit: (fn: (w: Workspace) => Workspace) => { current = fn(current); } };
}

it("imports only source-bound agent-keyed drafts, stripping promotion claims without touching learner state or runs", () => {
  const { w, draft } = fixture();
  const before = structuredClone(w);
  const prepared = prepareQuestionDraftImport(w, draft, 100);
  const stored = JSON.parse(prepared.workspace.questionDrafts![0].body);
  expect(stored.items[0].meta).toEqual({ status: "draft", keyOrigin: "agent", batchId: draft.id });
  expect(stored.items[0].source).toEqual(draft.items[0].source);
  expect(stored.items[0].key).toEqual(["a"]);
  expect(pool(prepared.workspace)).toEqual([]);
  expect(prepared.workspace.assessmentRuns).toBe(w.assessmentRuns);
  expect(prepared.workspace.questionAttempts).toBe(w.questionAttempts);
  expect(w).toEqual(before);
  expect(prepared.receipt).toMatchObject({ ok: true, kind: "question-draft-imported", draftId: "agent-draft:synthetic-draft", added: 1, skipped: 0, itemCount: 1 });
});

it("uses stable records and exact item identities for cold retries and preserves edited drafts on conflicts", () => {
  const { w, draft } = fixture();
  const first = prepareQuestionDraftImport(w, draft, 100);
  const replay = prepareQuestionDraftImport(structuredClone(first.workspace), draft, 200);
  expect(replay.receipt).toMatchObject({ added: 0, skipped: 1, repeated: true, draftId: first.receipt.draftId });
  expect(replay.workspace.questionDrafts).toEqual(first.workspace.questionDrafts);
  const edited = structuredClone(first.workspace);
  const collection = JSON.parse(edited.questionDrafts![0].body);
  collection.items[0].prompt = "Learner's unsaved correction";
  edited.questionDrafts![0].body = JSON.stringify(collection);
  expect(() => prepareQuestionDraftImport(edited, draft)).toThrow(/different content/);
  expect(JSON.parse(edited.questionDrafts![0].body).items[0].prompt).toBe("Learner's unsaved correction");
});

it("appends to the same remapped draft when its original collection ID is already live", () => {
  let { w, draft } = fixture();
  const live = { ...draft.items[0], id: "existing-live", meta: undefined };
  w = saveCollection(w, { id: draft.id, title: "Learner live collection", items: [live], updated: 1 });
  const first = prepareQuestionDraftImport(w, draft, 100);
  const nextDraft = { ...draft, items: [{ ...draft.items[0], id: "next-new-question", prompt: "SYNTHETIC second question" }] };
  const second = prepareQuestionDraftImport(first.workspace, nextDraft, 200);
  expect(second.workspace.questionDrafts).toHaveLength(1);
  expect(second.receipt).toMatchObject({ collectionId: draft.id + ":import", draftId: first.receipt.draftId, added: 1, itemCount: 2 });
  expect(second.workspace.questionCollections).toBe(w.questionCollections);
  expect(prepareQuestionDraftImport(second.workspace, nextDraft).receipt).toMatchObject({ added: 0, skipped: 1, itemCount: 2 });
  const collision = { ...w, questionCollections: [...w.questionCollections!, { id: draft.id + ":import", title: "Occupied", items: [{ ...live, id: "other-live" }], updated: 1 }] };
  expect(() => prepareQuestionDraftImport(collision, draft)).toThrow(/already in use/);
});

it("refuses missing provenance, changed passages, invalid keys and conflicting IDs before any write", () => {
  const { w, draft } = fixture(), original = structuredClone(w);
  for (const source of [{ ...draft.items[0].source, id: "missing" }, { ...draft.items[0].source, revision: "missing" }, { ...draft.items[0].source, excerpt: "Not in the source" }, { ...draft.items[0].source, page: 1 }])
    expect(() => prepareQuestionDraftImport(w, { ...draft, items: [{ ...draft.items[0], source }] })).toThrow();
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [{ ...draft.items[0], key: ["unknown"] }] })).toThrow();
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [draft.items[0], { ...draft.items[0], prompt: "Conflicting ID" }] })).toThrow(/distinct/);
  expect(() => prepareQuestionDraftImport(w, { ...draft, items: [] })).toThrow();
  expect(w).toEqual(original);
  const first = importDraftBody(w, JSON.stringify(draft));
  expect(() => importDraftBody(first.workspace, JSON.stringify({ ...draft, items: [{ ...draft.items[0], explanation: "Different payload" }] }))).toThrow(/different content/);
});

it("acknowledges only durable readback, retries an interrupted acknowledgement, and uses latest unsaved workspace", async () => {
  const { w, draft } = fixture();
  const f = context(w);
  f.edit((current) => ({ ...current, notes: [{ id: "learner", title: "Unsaved note", body: "Preserve my edit", created: 1, updated: 2, authorship: "learner", reviewed: true }] }));
  const raw = { version: 1, id: "draft-job", kind: "import-question-draft", draft };
  expect(await handleRequest(raw, f.ctx)).toMatchObject({ ok: false, error: expect.stringContaining("confirmed in storage") });
  expect(f.ctx.done.size).toBe(0);
  expect(f.read().notes[0].body).toBe("Preserve my edit");
  f.save();
  expect(await handleRequest(raw, f.ctx)).toMatchObject({ ok: true, added: 0, skipped: 1, repeated: true });
  expect(f.read().questionDrafts).toHaveLength(1);
  expect(await handleRequest(raw, f.ctx)).toMatchObject({ ok: true, repeated: true });
  f.ctx.done.clear();
  expect(await handleRequest({ ...raw, id: "new-job-same-content" }, f.ctx)).toMatchObject({ ok: true, added: 0, skipped: 1 });
});

it("does not replay a cached question receipt across courses or operations", async () => {
  const { w, draft } = fixture();
  const { ctx } = context(w);
  ctx.done.set("cached-job", { ok: true, kind: "question-draft-imported", courseId: "course-a", collectionId: "private", title: "Private title", added: 1, skipped: 0, itemCount: 1 });
  const raw = { version: 1, id: "cached-job", kind: "import-question-draft", draft };
  expect(await handleRequest({ ...raw, courseId: "course-a" }, ctx)).toMatchObject({ ok: true, repeated: true });
  for (const request of [
    raw,
    { ...raw, courseId: "course-b" },
    { ...raw, kind: "correct-question-draft", courseId: "course-a" },
    { ...raw, kind: "create-set" },
  ]) {
    expect(await handleRequest(request, ctx)).toEqual({ ok: false, error: "This request ID is already in use. Choose a new request ID." });
  }
});

it("reads draft records durably without moving the save generation or replacing the current diff base", async () => {
  const { w, draft } = fixture();
  vi.resetModules();
  const db = await import("./db");
  await db.load();
  const prepared: PreparedQuestionImport = prepareQuestionDraftImport(w, draft, 100);
  await db.save(prepared.workspace);
  expect(questionDraftImportSaved(prepared, await db.readQuestionRecords(prepared.expected))).toBe(true);
  const next = { ...prepared.workspace, preferences: { ...prepared.workspace.preferences, goal: 31 } };
  await db.save(next);
  vi.resetModules();
  expect(await (await import("./db")).load()).toEqual(next);
});
