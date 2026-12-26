import { aiContextRef, aiPolicyReason, requireAIContext } from "./ai-policy";
import type { Workspace } from "./model";
import { validateBindings, validateCollection, validateItem, type ChoiceItem, type QuestionCollection, type QuestionDraft } from "./assessment";
import { importedDraftFingerprint, sanitizeImported } from "./emt";
import { courseIncludesQuestion, courseSourceScope, questionAIContext } from "./agent-sources";
import type { PreparedQuestionImport } from "./agent-question-drafts";

export const questionDraftReadKinds = ["list-course-question-drafts", "read-course-question-draft"] as const;
const MAX_QUESTION = 32000;
const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
function boundedQuestion(value: unknown, validate = true): ChoiceItem {
  if (!value || typeof value !== "object" || Array.isArray(value) || canonical(value).length > MAX_QUESTION) throw new Error("A correction question must fit within 32000 serialized characters.");
  if (validate) validateItem(value as ChoiceItem);
  return value as ChoiceItem;
}
function identifier(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 8192) throw new Error("Choose a valid draft and question ID.");
  return value;
}
function eligible(q: ChoiceItem, scope: ReturnType<typeof courseSourceScope>) {
  return q.meta?.status === "draft" && q.meta.keyOrigin === "agent" && !!q.meta.batchId &&
    courseIncludesQuestion(scope, q);
}
function target(w: Workspace, courseId: unknown, draftId: unknown, itemId: unknown) {
  const scope = courseSourceScope(w, courseId);
  requireAIContext(w, [aiContextRef("course", scope.course.id)]);
  const draft = w.questionDrafts?.find((entry) => entry.id === identifier(draftId));
  if (!draft || (draft.agentCourseId !== undefined && draft.agentCourseId !== scope.course.id))
    throw new Error("The unreviewed draft is unavailable in the configured course.");
  const collection = JSON.parse(draft.body) as QuestionCollection;
  const q = collection.items.find((item) => item.id === identifier(itemId));
  if (collection.id !== draft.collectionId || !q || !eligible(q, scope) ||
      w.questionCollections?.some((live) => live.items.some((item) => item.id === q.id)))
    throw new Error("This question is unavailable as an unreviewed draft in the configured course.");
  requireAIContext(w, questionAIContext(q));
  return { scope, draft, collection, q };
}
function range(value: unknown, fallback: number, max: number) {
  const n = value === undefined ? fallback : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > max) throw new Error("Invalid draft metadata range.");
  return n;
}
export function handleQuestionDraftRead(request: Record<string, unknown>, w: Workspace | null) {
  if (!w) throw new Error("The workspace is unavailable.");
  const scope = courseSourceScope(w, request.courseId);
  requireAIContext(w, [aiContextRef("course", scope.course.id)]);
  if (request.kind === "list-course-question-drafts") {
    const published = new Set((w.questionCollections || []).flatMap((collection) => collection.items.map((q) => q.id)));
    const questions = [...(w.questionDrafts || [])].sort((a, b) => b.updated - a.updated).flatMap((draft) => {
      if (draft.agentCourseId !== undefined && draft.agentCourseId !== scope.course.id) return [];
      const collection = JSON.parse(draft.body) as QuestionCollection;
      return collection.items.filter((q) => eligible(q, scope) && !published.has(q.id) && !aiPolicyReason(w, questionAIContext(q))).map((q) => ({ draftId: identifier(draft.id), collectionId: identifier(collection.id), title: collection.title.slice(0, 1000), itemId: identifier(q.id), revision: q.revision }));
    });
    const offset = range(request.offset, 0, questions.length), limit = range(request.limit, 20, 50);
    if (!limit) throw new Error("Choose a draft metadata limit between 1 and 50.");
    const page = questions.slice(offset, offset + limit);
    return { ok: true as const, kind: "course-question-drafts" as const, courseId: scope.course.id, total: questions.length, offset, limit,
      nextOffset: offset + page.length < questions.length ? offset + page.length : null, questions: page };
  }
  if (request.kind !== "read-course-question-draft") throw new Error("Unsupported question draft read.");
  const { draft, collection, q } = target(w, request.courseId, request.draftId, request.itemId);
  return { ok: true as const, kind: "course-question-draft" as const, courseId: scope.course.id, draftId: draft.id, collectionId: collection.id,
    title: collection.title.slice(0, 1000), guardKind: "exact-question-v1" as const, question: boundedQuestion(q) };
}
export type QuestionDraftReadReceipt = ReturnType<typeof handleQuestionDraftRead>;
export type QuestionCorrectionReceipt = { ok: true; kind: "question-draft-corrected"; courseId: string; draftId: string; collectionId: string; itemId: string; revision: number; title: string; itemCount: number; repeated?: boolean };
export interface QuestionCorrectionInput { draftId: unknown; itemId: unknown; expectedQuestion: unknown; question: unknown; courseId?: unknown }

export function prepareQuestionCorrection(w: Workspace, input: QuestionCorrectionInput, now = Date.now()): PreparedQuestionImport<QuestionCorrectionReceipt> {
  const { scope, draft, collection, q } = target(w, input.courseId, input.draftId, input.itemId);
  const expected = boundedQuestion(input.expectedQuestion), proposed = boundedQuestion(input.question, false);
  if (expected.id !== q.id || proposed.id !== q.id) throw new Error("Correction IDs must match the selected question.");
  const clean = sanitizeImported({ ...proposed, revision: expected.revision + 1, meta: { ...proposed.meta, batchId: q.meta!.batchId } }, q.meta!.batchId!);
  boundedQuestion(clean);
  requireAIContext(w, questionAIContext(clean));
  if (!eligible(clean, scope)) throw new Error("The corrected question source or objective is outside the configured course.");
  validateBindings(w, { ...collection, items: [clean] });
  const repeated = canonical(q) === canonical(clean);
  if (!repeated && canonical(q) !== canonical(expected)) throw new Error("The draft question changed. Read its latest exact question before correcting it.");
  if (!repeated && importedDraftFingerprint(q, q.meta!.batchId!) === importedDraftFingerprint({ ...clean, revision: q.revision }, q.meta!.batchId!))
    throw new Error("This correction would change nothing.");
  const updated = repeated ? collection : validateCollection({ ...collection, updated: Math.max(now, collection.updated + 1), items: collection.items.map((item) => item.id === q.id ? clean : item) });
  const stored: QuestionDraft = repeated ? draft : { ...draft, body: JSON.stringify(updated), updated: Math.max(now, draft.updated + 1) };
  return { workspace: repeated ? w : { ...w, questionDrafts: w.questionDrafts!.map((entry) => entry.id === draft.id ? stored : entry) }, batchId: q.meta!.batchId!,
    expected: [{ kind: "draft", id: draft.id, agentCourseId: draft.agentCourseId, items: [{ id: q.id, fingerprint: importedDraftFingerprint(clean, q.meta!.batchId!) }] }],
    receipt: { ok: true, kind: "question-draft-corrected", courseId: scope.course.id, draftId: draft.id, collectionId: collection.id, itemId: q.id,
      revision: clean.revision, title: collection.title, itemCount: collection.items.length, ...(repeated ? { repeated: true } : {}) } };
}
