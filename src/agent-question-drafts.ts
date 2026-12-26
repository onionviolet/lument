import { aiContextRef, requireAIContext } from "./ai-policy";
import type { Workspace } from "./model";
import { validateBindings, validateCollection, type QuestionCollection, type QuestionDraft } from "./assessment";
import { importDraftBody, importedDraftFingerprint, sanitizeImported } from "./emt";
import { courseIncludesQuestion, courseSourceScope, questionAIContext } from "./agent-sources";
import type { QuestionCorrectionReceipt } from "./agent-question-corrections";

export type QuestionDraftReceipt = { ok: true; kind: "question-draft-imported"; collectionId: string; draftId?: string; courseId?: string; title: string; added: number; skipped: number; itemCount: number; repeated?: boolean };
export type QuestionImportRecord = { kind: "draft" | "collection"; id: string; value: QuestionDraft | QuestionCollection };
export interface PreparedQuestionImport<R = QuestionDraftReceipt> {
  workspace: Workspace;
  receipt: R;
  batchId: string;
  expected: { kind: QuestionImportRecord["kind"]; id: string; agentCourseId?: string; items: { id: string; fingerprint: string }[] }[];
}

function requireDraftScope(
  w: Workspace,
  scope: ReturnType<typeof courseSourceScope> | undefined,
  collection: QuestionCollection,
  owner?: string,
) {
  if (!scope && owner === undefined) return;
  if (scope && collection.items.every((item) => courseIncludesQuestion(scope, item))) {
    if (owner === scope.course.id) return;
    // A shared-only legacy batch has no reliable creating course.
    if (owner === undefined && !w.courses.some((course) => {
      if (course.id === scope.course.id) return false;
      const otherScope = courseSourceScope(w, course.id);
      return collection.items.every((item) => courseIncludesQuestion(otherScope, item));
    })) return;
  }
  throw new Error("The existing batch cannot be assigned to this course. Choose a new collection ID.");
}

// The same draft-only importer as the browser, with complete source/key shape
// validation before an agent request is allowed to change the latest workspace.
export function prepareQuestionDraftImport(w: Workspace, draft: unknown, now = Date.now(), courseId?: unknown): PreparedQuestionImport {
  if (!draft || typeof draft !== "object" || Array.isArray(draft)) throw new Error("Send an authoring draft object.");
  const parsed = draft as QuestionCollection;
  if (Object.keys(parsed).some((key) => !["id", "title", "items", "updated"].includes(key)) || !Array.isArray(parsed.items) ||
      (parsed.updated !== undefined && (typeof parsed.updated !== "number" || !Number.isFinite(parsed.updated)))) throw new Error("Unsupported authoring draft fields.");
  const clean = validateCollection({ id: parsed.id, title: parsed.title, items: parsed.items.map((q) => sanitizeImported(q, parsed.id)), updated: now });
  const scope = courseId === undefined ? undefined : courseSourceScope(w, courseId);
  requireAIContext(w, [
    ...(scope ? [aiContextRef("course", scope.course.id)] : []),
    ...clean.items.flatMap(questionAIContext),
  ]);
  if (scope) for (const item of clean.items) {
    if (!scope.sourceIds.has(item.source.id)) throw new Error("A draft source does not belong to the configured course.");
    if (!courseIncludesQuestion(scope, item))
      throw new Error("A draft objective does not belong to the configured course.");
  }
  // Course graph objectives are validated by the configured scope. The shared
  // legacy binding validator still checks exact source/revision/page passages.
  validateBindings(w, scope ? { ...clean, items: clean.items.map((item) => ({ ...item, objectiveId: undefined })) } : clean);
  const targetId = w.questionCollections?.some((c) => c.id === parsed.id) ? parsed.id + ":import" : parsed.id;
  for (const draft of w.questionDrafts || []) {
    if (draft.collectionId === targetId)
      requireDraftScope(w, scope, JSON.parse(draft.body) as QuestionCollection, draft.agentCourseId);
  }
  const result = importDraftBody(w, JSON.stringify(parsed), now, "agent-draft:" + encodeURIComponent(targetId), scope?.course.id);
  const records: QuestionImportRecord[] = [
    ...(result.workspace.questionDrafts || []).map((value) => ({ kind: "draft" as const, id: value.id, value })),
    ...(result.workspace.questionCollections || []).map((value) => ({ kind: "collection" as const, id: value.id, value })),
  ];
  const byItem = new Map<string, { record: QuestionImportRecord; collection: QuestionCollection }>();
  for (const record of records) {
    const collection: QuestionCollection = record.kind === "draft" ? JSON.parse((record.value as QuestionDraft).body) : record.value as QuestionCollection;
    for (const item of collection.items) byItem.set(item.id, { record, collection });
  }
  const expected = new Map<string, PreparedQuestionImport["expected"][number]>();
  for (const item of clean.items) {
    const saved = byItem.get(item.id);
    if (!saved) throw new Error("An imported question is missing from its draft.");
    const key = saved.record.kind + ":" + saved.record.id;
    let group = expected.get(key);
    if (!group) {
      const owner = "agentCourseId" in saved.record.value ? saved.record.value.agentCourseId : undefined;
      requireAIContext(w, saved.collection.items.flatMap(questionAIContext));
      requireDraftScope(w, scope, saved.collection, owner);
      group = { kind: saved.record.kind, id: saved.record.id, agentCourseId: owner, items: [] };
      expected.set(key, group);
    }
    group.items.push({ id: item.id, fingerprint: importedDraftFingerprint(item, parsed.id) });
  }
  const changed = result.workspace.questionDrafts?.find((record) => !w.questionDrafts?.includes(record));
  const selected = changed ? { kind: "draft" as const, id: changed.id, value: changed } : byItem.get(clean.items[0].id)!.record;
  const selectedCollection: QuestionCollection = selected.kind === "draft" ? JSON.parse((selected.value as QuestionDraft).body) : selected.value as QuestionCollection;
  return { workspace: result.workspace, batchId: parsed.id, expected: [...expected.values()], receipt: { ok: true, kind: "question-draft-imported", collectionId: selectedCollection.id,
    ...(scope ? { courseId: scope.course.id } : {}),
    ...(selected.kind === "draft" ? { draftId: selected.id } : {}), title: selectedCollection.title, added: result.added, skipped: result.skipped,
    itemCount: selectedCollection.items.length, ...(result.added === 0 ? { repeated: true } : {}) } };
}

export function questionDraftImportSaved(prepared: PreparedQuestionImport<unknown>, records: readonly QuestionImportRecord[]) {
  const byRecord = new Map(records.map((record) => [record.kind + ":" + record.id, record]));
  return prepared.expected.every((expected) => {
    const record = byRecord.get(expected.kind + ":" + expected.id);
    if (!record) return false;
    const owner = "agentCourseId" in record.value ? record.value.agentCourseId : undefined;
    if (owner !== expected.agentCourseId) return false;
    try {
      const collection: QuestionCollection = record.kind === "draft" ? JSON.parse((record.value as QuestionDraft).body) : record.value as QuestionCollection;
      const byId = new Map(collection.items.map((item) => [item.id, item]));
      return expected.items.every((item) => {
        const actual = byId.get(item.id);
        return !!actual && importedDraftFingerprint(actual, prepared.batchId) === item.fingerprint;
      });
    } catch { return false; }
  });
}
