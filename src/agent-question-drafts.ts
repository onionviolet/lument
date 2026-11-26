import type { Workspace } from "./model";
import { validateBindings, validateCollection, type ChoiceItem, type QuestionCollection, type QuestionDraft } from "./assessment";
import { importDraftBody, importedDraftFingerprint, sanitizeImported } from "./emt";
import { courseSourceScope } from "./agent-sources";
import type { QuestionCorrectionReceipt } from "./agent-question-corrections";

export type QuestionDraftReceipt = { ok: true; kind: "question-draft-imported"; collectionId: string; draftId?: string; courseId?: string; title: string; added: number; skipped: number; itemCount: number; repeated?: boolean };
export type QuestionImportRecord = { kind: "draft" | "collection"; id: string; value: QuestionDraft | QuestionCollection };
export interface PreparedQuestionImport<R = QuestionDraftReceipt> {
  workspace: Workspace;
  receipt: R;
  batchId: string;
  expected: { kind: QuestionImportRecord["kind"]; id: string; items: { id: string; fingerprint: string }[] }[];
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
  if (scope) for (const item of clean.items) {
    if (!scope.sourceIds.has(item.source.id)) throw new Error("A draft source does not belong to the configured course.");
    if ((item.objectiveId && !scope.objectiveIds.has(item.objectiveId)) || item.meta?.objectiveLinks?.some((link) => !scope.objectiveIds.has(link.objectiveId) || !scope.sourceIds.has(link.sourceId)))
      throw new Error("A draft objective does not belong to the configured course.");
  }
  // Course graph objectives are validated by the configured scope. The shared
  // legacy binding validator still checks exact source/revision/page passages.
  validateBindings(w, scope ? { ...clean, items: clean.items.map((item) => ({ ...item, objectiveId: undefined })) } : clean);
  const targetId = w.questionCollections?.some((c) => c.id === parsed.id) ? parsed.id + ":import" : parsed.id;
  const result = importDraftBody(w, JSON.stringify(parsed), now, "agent-draft:" + encodeURIComponent(targetId));
  const records: QuestionImportRecord[] = [
    ...(result.workspace.questionDrafts || []).map((value) => ({ kind: "draft" as const, id: value.id, value })),
    ...(result.workspace.questionCollections || []).map((value) => ({ kind: "collection" as const, id: value.id, value })),
  ];
  const byItem = new Map<string, { record: QuestionImportRecord; item: ChoiceItem }>();
  for (const record of records) {
    const collection: QuestionCollection = record.kind === "draft" ? JSON.parse((record.value as QuestionDraft).body) : record.value as QuestionCollection;
    for (const item of collection.items) byItem.set(item.id, { record, item });
  }
  const expected = new Map<string, PreparedQuestionImport["expected"][number]>();
  for (const item of clean.items) {
    const saved = byItem.get(item.id);
    if (!saved) throw new Error("An imported question is missing from its draft.");
    const key = saved.record.kind + ":" + saved.record.id;
    const group = expected.get(key) || { kind: saved.record.kind, id: saved.record.id, items: [] };
    group.items.push({ id: item.id, fingerprint: importedDraftFingerprint(item, parsed.id) });
    expected.set(key, group);
  }
  const changed = result.workspace.questionDrafts?.find((record) => !w.questionDrafts?.includes(record));
  const selected = changed ? { kind: "draft" as const, id: changed.id, value: changed } : byItem.get(clean.items[0].id)!.record;
  const selectedCollection: QuestionCollection = selected.kind === "draft" ? JSON.parse((selected.value as QuestionDraft).body) : selected.value as QuestionCollection;
  return { workspace: result.workspace, batchId: parsed.id, expected: [...expected.values()], receipt: { ok: true, kind: "question-draft-imported", collectionId: selectedCollection.id,
    ...(scope ? { courseId: scope.course.id } : {}),
    ...(selected.kind === "draft" ? { draftId: selected.id } : {}), title: selectedCollection.title, added: result.added, skipped: result.skipped,
    itemCount: selectedCollection.items.length, ...(result.added === 0 ? { repeated: true } : {}) } };
}

export function questionDraftImportSaved(prepared: PreparedQuestionImport<QuestionDraftReceipt | QuestionCorrectionReceipt>, records: readonly QuestionImportRecord[]) {
  const byRecord = new Map(records.map((record) => [record.kind + ":" + record.id, record]));
  return prepared.expected.every((expected) => {
    const record = byRecord.get(expected.kind + ":" + expected.id);
    if (!record) return false;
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
