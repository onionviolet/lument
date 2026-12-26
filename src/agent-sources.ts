import { aiContextRef, aiPolicyReason, requireAIContext } from "./ai-policy";
import type { Workspace } from "./model";
import { courseResources } from "./course-workspace";
import { readCourseGraph } from "./course-graph";
import type { ChoiceItem } from "./assessment";

export const sourceRequestKinds = ["list-course-sources", "list-course-objectives", "read-source-revision"] as const;
interface ObjectiveMetadata {
  id: string; title: string; kind: "legacy" | "graph"; sourceId?: string; sourceRevision?: string;
  state: "current" | "stale" | "missing" | "unbound";
  units: { id: string; title: string }[]; unitCount: number; unitsTruncated: boolean;
}
export function questionAIContext(question: ChoiceItem) {
  return [
    aiContextRef("source", question.source.id),
    ...(question.objectiveId ? [aiContextRef("objective", question.objectiveId)] : []),
    ...(question.meta?.objectiveLinks ?? []).flatMap((link) => [
      aiContextRef("source", link.sourceId), aiContextRef("objective", link.objectiveId),
    ]),
  ];
}
const TEXT_LIMIT = 16000;
const scopes = new WeakMap<Workspace, Map<string, {
  course: Workspace["courses"][number]; sources: Workspace["sources"]; sourceIds: Set<string>; objectiveIds: Set<string>;
  sourceById: Map<string, Workspace["sources"][number]>;
  objectives: ObjectiveMetadata[];
}>>();

export function courseIncludesQuestion(
  scope: ReturnType<typeof courseSourceScope>,
  question: ChoiceItem,
) {
  return scope.sourceIds.has(question.source.id) &&
    (!question.objectiveId || scope.objectiveIds.has(question.objectiveId)) &&
    !question.meta?.objectiveLinks?.some(
      (link) => !scope.objectiveIds.has(link.objectiveId) || !scope.sourceIds.has(link.sourceId),
    );
}

export function courseSourceScope(w: Workspace, courseId: unknown) {
  const course = typeof courseId === "string" ? w.courses.find((c) => c.id === courseId) : undefined;
  if (!course) throw new Error("The configured course is unavailable.");
  const cached = scopes.get(w)?.get(course.id);
  if (cached) return cached;
  const { sources } = courseResources(w, course);
  const { graph, document } = readCourseGraph(w, course, true);
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const noteIds = new Set(w.notes.map((note) => note.id));
  const memberships = new Map<string, { id: string; title: string }[]>();
  // The no-document graph synthesizes a legacy unit. Do not advertise it as a
  // stored membership that the caller can rely on.
  if (document) for (const unit of graph.units) for (const id of unit.objectiveIds)
    memberships.set(id, [...(memberships.get(id) || []), { id: identifier(unit.id), title: unit.title.slice(0, 1000) }]);
  const objectives: ObjectiveMetadata[] = [
    ...course.objectives.map((o) => ({ id: o.id, title: o.title, kind: "legacy" as const, sourceId: o.sourceId || undefined, sourceRevision: undefined, noteId: undefined })),
    ...(graph.objectives || []).map((o) => ({ ...o, kind: "graph" as const })),
  ].map((objective) => {
    const source = objective.sourceId ? sourceById.get(objective.sourceId) : undefined;
    const revision = objective.sourceRevision ?? source?.current;
    const missing = (objective.sourceId && (!source || source.missing || !source.revisions.some((r) => r.id === revision))) ||
      (objective.noteId && !noteIds.has(objective.noteId));
    const units = memberships.get(objective.id) || [];
    return { id: identifier(objective.id), title: objective.title.slice(0, 1000), kind: objective.kind,
      ...(objective.sourceId ? { sourceId: identifier(objective.sourceId) } : {}),
      ...(objective.sourceRevision ? { sourceRevision: identifier(objective.sourceRevision) } : {}),
      state: missing ? "missing" : objective.sourceRevision && source?.current !== objective.sourceRevision ? "stale" :
        !objective.sourceId && !objective.noteId ? "unbound" : "current",
      units: units.slice(0, 10), unitCount: units.length, unitsTruncated: units.length > 10 };
  });
  const scope = { course, sources, sourceById, objectives, sourceIds: new Set(sources.map((s) => s.id)), objectiveIds: new Set(objectives.map((o) => o.id)) };
  const byCourse = scopes.get(w) || new Map();
  byCourse.set(course.id, scope);
  scopes.set(w, byCourse);
  return scope;
}

function integer(value: unknown, fallback: number, min: number, max: number, label: string) {
  const result = value === undefined ? fallback : value;
  if (typeof result !== "number" || !Number.isSafeInteger(result) || result < min || result > max) throw new Error(`Choose ${label} between ${min} and ${max}.`);
  return result;
}
function identifier(value: unknown) {
  if (typeof value !== "string" || !value || value.length > 8192) throw new Error("Source and revision IDs must be nonempty text up to 8192 characters.");
  return value;
}

// Reads saved text only. Never serves local paths, original files or blob data.
export function handleSourceRequest(request: Record<string, unknown>, w: Workspace | null) {
  if (!w) throw new Error("The workspace is unavailable.");
  const { course, sources: scopedSources, sourceById, objectives: scopedObjectives } = courseSourceScope(w, request.courseId);
  requireAIContext(w, [aiContextRef("course", course.id)]);
  const sources = scopedSources.filter((source) => !aiPolicyReason(w, [aiContextRef("source", source.id)]));
  const objectives = scopedObjectives.filter((objective) => !aiPolicyReason(w, [
    { ...aiContextRef("objective", objective.id), sourceId: objective.sourceId },
  ]));
  if (request.kind === "list-course-objectives") {
    const offset = integer(request.offset, 0, 0, objectives.length, "an objective offset");
    const limit = integer(request.limit, 20, 1, 50, "an objective limit");
    const page = objectives.slice(offset, offset + limit);
    return { ok: true as const, kind: "course-objectives" as const, courseId: course.id, total: objectives.length, offset, limit,
      nextOffset: offset + page.length < objectives.length ? offset + page.length : null, objectives: page };
  }
  if (request.kind === "list-course-sources") {
    const offset = integer(request.offset, 0, 0, sources.length, "a source offset");
    const limit = integer(request.limit, 20, 1, 50, "a source limit");
    const page = sources.slice(offset, offset + limit);
    return { ok: true as const, kind: "course-sources" as const, courseId: course.id, total: sources.length, offset, limit,
      nextOffset: offset + page.length < sources.length ? offset + page.length : null,
      sources: page.map((source) => ({ id: identifier(source.id), title: source.title.slice(0, 1000), kind: source.kind.slice(0, 100), currentRevision: identifier(source.current), revisionCount: source.revisions.length, missing: source.missing })) };
  }
  if (request.kind !== "read-source-revision") throw new Error("Unsupported source request kind.");
  const sourceId = identifier(request.sourceId);
  const source = sourceById.get(sourceId);
  if (!source) throw new Error("This source does not belong to the configured course.");
  requireAIContext(w, [aiContextRef("source", sourceId)]);
  const revisionId = identifier(request.revisionId ?? source.current);
  const revision = source.revisions.find((r) => r.id === revisionId);
  if (!revision) throw new Error("The requested source revision is unavailable.");
  const pages = revision.extraction?.pages || [];
  const page = request.page === undefined ? undefined : integer(request.page, 1, 1, Math.max(1, pages.length), "a PDF page");
  const extracted = page === undefined ? undefined : pages.find((p) => p.number === page);
  if (page !== undefined && !extracted) throw new Error("This revision has no extracted text for that page.");
  const text = extracted?.text ?? revision.text;
  const offset = integer(request.offset, 0, 0, text.length, "a text offset");
  const limit = integer(request.limit, 4000, 1, TEXT_LIMIT, "a text limit");
  const endOffset = Math.min(offset + limit, text.length);
  const revisionOffset = integer(request.revisionOffset, 0, 0, source.revisions.length, "a revision offset");
  const revisionLimit = integer(request.revisionLimit, 10, 1, 20, "a revision limit");
  const revisionEnd = source.revisions.length - revisionOffset;
  const versions = source.revisions.slice(Math.max(0, revisionEnd - revisionLimit), revisionEnd).reverse();
  return { ok: true as const, kind: "source-revision" as const, courseId: course.id, sourceId: source.id, sourceTitle: source.title.slice(0, 1000),
    revisionId: revision.id, currentRevision: source.current, isCurrent: revision.id === source.current, ...(page !== undefined ? { page } : {}), pageCount: pages.length,
    offset, endOffset, total: text.length, limit, nextOffset: endOffset < text.length ? endOffset : null, text: text.slice(offset, endOffset),
    revisions: versions.map((r) => ({ id: identifier(r.id), created: r.created, charCount: r.text.length, pageCount: r.extraction?.pages?.length || 0 })),
    revisionOffset, nextRevisionOffset: revisionOffset + versions.length < source.revisions.length ? revisionOffset + versions.length : null };
}
export type SourceReceipt = ReturnType<typeof handleSourceRequest>;

// Check the current library, not the course that happened to be selected when
// the job started. A collection can also use a source shared by two courses.
export function requireJobAccess(w: Workspace, refs: unknown) {
  if (!refs || typeof refs !== "object") throw Error("Missing job references.");
  const { setId, collectionIds } = refs as { setId?: unknown; collectionIds?: unknown };
  if (!Array.isArray(collectionIds) || collectionIds.some(id => typeof id !== "string" || !id) ||
      (setId !== undefined && (typeof setId !== "string" || !setId)))
    throw Error("Invalid job references.");
  if (!w.coursePolicies?.some(p => p.aiHelp === "not-allowed")) return;
  if (typeof setId === "string") {
    if (!w.sets.some(set => set.id === setId)) throw Error("The job's set is unavailable.");
    requireAIContext(w, [aiContextRef("card", setId)]);
  }
  for (const id of collectionIds) {
    const live = w.questionCollections?.find(c => c.id === id);
    const drafts = (w.questionDrafts ?? []).filter(d => d.collectionId === id);
    if (!live && !drafts.length) throw Error("The job's collection is unavailable.");
    const owners = w.courses.filter(c => courseResources(w, c).collections.some(x => x.id === id));
    requireAIContext(w, owners.map(c => aiContextRef("course", c.id)));
    if (live) requireAIContext(w, live.items.flatMap(questionAIContext));
    for (const draft of drafts) {
      if (draft.agentCourseId) requireAIContext(w, [aiContextRef("course", draft.agentCourseId)]);
      const parsed = JSON.parse(draft.body) as { items: ChoiceItem[] };
      requireAIContext(w, parsed.items.flatMap(questionAIContext));
    }
  }
}
