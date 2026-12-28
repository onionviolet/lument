import { requestIdPattern, validReadingAssignments, importReadingItem } from "./reading-intake";
import { validReadingSchedule } from "./reading-schedule";
import { usesGuideRef, usesRunParts, validateAssessmentWorkspace } from "./assessment";
import { GUIDE_FIELDS, usesLateSheetFields, validateGuideWorkspace } from "./guide";
import { validateExamProfiles } from "./exam-profile";
import { hasFiledCollections, validateCollectionFilings } from "./collection-filing";
import { validArtifact, validConfiguration } from "./ai-validation";
import { blank, palettes, type Workspace, type SetData } from "./model";
import { validExtraction, validSourcePage } from "./document-contract";
import { validateActivity } from "./primitives";
import { validBoard } from "./board/model";
import { validFileCourse } from "./rehearsal/course-file";
import { validSavedStudyFile, validStudyFileProposal } from "./study-files";
export { open, load, save, loadOrSeed } from "./db";
import { REF, isRef, refHash } from "./media";
const isObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const string = (x: unknown) => typeof x === "string";
const number = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const bool = (x: unknown) => typeof x === "boolean";
const list = (x: unknown, fn: (v: any) => boolean) =>
  Array.isArray(x) && x.every(fn);
const optString = (x: unknown) => x === undefined || string(x);
const card = (c: any) =>
  isObject(c) &&
  string(c.id) &&
  number(c.revision) &&
  c.revision >= 1 &&
  string(c.term) &&
  string(c.definition) &&
  optString(c.readerDefinition) &&
  list(c.alternatives, string) &&
  string(c.explanation) &&
  string(c.notes) &&
  string(c.tags) &&
  bool(c.starred) &&
  [c.termImage, c.definitionImage].every(
    (x) =>
      x === undefined ||
      (string(x) &&
        (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(x) ||
          mediaAllowed(x))),
  ) &&
  (c.hotspot === undefined ||
    (isObject(c.hotspot) &&
      [c.hotspot.x, c.hotspot.y].every((v) => number(v) && v >= 0 && v <= 1))) &&
  optString(c.sourceId) &&
  optString(c.noteId) &&
  optString(c.artifactId) &&
  optString(c.sourceRevision) &&
  validSourcePage(c.sourcePage) &&
  (c.authorship === undefined ||
    ["learner", "AI draft", "original demo"].includes(c.authorship));
const options = (o: any) =>
  isObject(o) &&
  ["term", "definition"].includes(o.direction) &&
  ["all", "starred", "missed", "unmastered", "due"].includes(o.filter) &&
  bool(o.shuffle) &&
  bool(o.strict) &&
  bool(o.punctuation) &&
  number(o.count) &&
  o.count > 0 &&
  list(o.types, (x) =>
    ["flash", "typed", "choice", "boolean", "matching"].includes(x),
  ) &&
  number(o.timer) &&
  number(o.speed) &&
  string(o.lang) &&
  string(o.voice);
const att = (a: any) =>
  isObject(a) &&
  ["id", "cardId", "prompt", "expected", "response", "kind"].every((k) =>
    string(a[k]),
  ) &&
  number(a.revision) &&
  number(a.time) &&
  number(a.latency) &&
  (a.correct === null || bool(a.correct)) &&
  (a.override === undefined || bool(a.override));
// Media refs are valid only when the backup carries (or reports missing) that file.
let refs: Set<string> = new Set();
const mediaAllowed = (x: string) => isRef(x) && refs.has(refHash(x));
export function validate(
  value: unknown,
  { version = 1, media = [] }: { version?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13; media?: string[] } = {},
): Workspace {
  refs = new Set(media);
  const fail = () => {
    throw new Error(
      `This is not a valid Lumen v${version} backup. Nothing was changed.`,
    );
  };
  if (
    !isObject(value) ||
    value.format !== "lumen-backup" ||
    value.version !== version ||
    !isObject(value.workspace)
  )
    return fail();
  const w = value.workspace;
  if (w.boards !== undefined &&
      (!Array.isArray(w.boards) || (w.boards.length > 0 && version < 13) || !w.boards.every((b: unknown) => validBoard(b, mediaAllowed)) ||
        new Set(w.boards.map((board: { id: string }) => board.id)).size !== w.boards.length))
    return fail();
  if (w.fileCourses !== undefined &&
      (version < 12 || !list(w.fileCourses, validFileCourse) ||
        new Set(w.fileCourses.map((course: { id: string }) => course.id)).size !== w.fileCourses.length))
    return fail();
  if (w.studyFiles !== undefined &&
      (version < 9 || !list(w.studyFiles, validSavedStudyFile) ||
        new Set(w.studyFiles.map((file: { id: string }) => file.id)).size !== w.studyFiles.length))
    return fail();
  if (w.studyFileProposals !== undefined &&
      (version < 9 || !list(w.studyFileProposals, validStudyFileProposal) ||
        new Set(w.studyFileProposals.map((file: { id: string }) => file.id)).size !== w.studyFileProposals.length))
    return fail();
  const studyWorkspace = w as Workspace;
  for (const proposal of studyWorkspace.studyFileProposals || []) {
    if (proposal.status !== "accepted") continue;
    const file = studyWorkspace.studyFiles?.find((entry) => entry.id === proposal.fileId);
    if (file?.courseId !== proposal.courseId || !file.revisions.some((revision) =>
      revision.id === proposal.revisionId && revision.digest === proposal.digest)) return fail();
  }
  const validSet = (s: any) =>
    isObject(s) &&
    string(s.id) &&
    string(s.title) &&
    string(s.description) &&
    list(s.cards, card) &&
    bool(s.favorite) &&
    bool(s.archived) &&
    number(s.updated) &&
    optString(s.folderId) &&
    (s.order === undefined || number(s.order));
  const validNote = (n: any) =>
    isObject(n) &&
    ["id", "title", "body"].every((k) => string(n[k])) &&
    number(n.created) &&
    number(n.updated) &&
    ["learner", "AI draft"].includes(n.authorship) &&
    bool(n.reviewed) &&
    optString(n.sourceId) &&
    optString(n.sourceRevision) &&
    validSourcePage(n.sourcePage) &&
    optString(n.excerpt) &&
    optString(n.before) &&
    optString(n.after) &&
    optString(n.artifactId);
  if (
    w.trash !== undefined &&
    (!list(
      w.trash,
      (t) =>
        isObject(t) &&
        string(t.id) &&
        number(t.deletedAt) &&
        ((t.kind === "set" && validSet(t.item)) || (t.kind === "note" && validNote(t.item))) &&
        t.item.id === t.id,
    ) ||
      new Set(w.trash.map((t: any) => t.id)).size !== w.trash.length)
  )
    return fail();
  if (
    w.schema !== 1 ||
    !list(
      w.sets,
      validSet,
    ) ||
    !list(
      w.folders,
      (f) =>
        isObject(f) &&
        string(f.id) &&
        string(f.title) &&
        optString(f.parentId) &&
        (f.archived === undefined || bool(f.archived)),
    )
  )
    return fail();
  if (
    !list(
      w.reviews,
      (r) =>
        isObject(r) &&
        string(r.cardId) &&
        [
          "revision",
          "correct",
          "wrong",
          "known",
          "streak",
          "due",
          "last",
          "interval",
        ].every((k) => number(r[k])),
    )
  )
    return fail();
  if (
    !list(
      w.sessions,
      (s) =>
        isObject(s) &&
        string(s.id) &&
        list(s.setIds, string) &&
        string(s.title) &&
        ["Flashcards", "Learn", "Test", "Write", "Spell", "Match"].includes(
          s.mode,
        ) &&
        list(
          s.questions,
          (q) =>
            isObject(q) &&
            string(q.id) &&
            card(q.card) &&
            ["flash", "typed", "choice", "boolean", "matching"].includes(
              q.kind,
            ) &&
            list(q.choices, string) &&
            string(q.expected) &&
            string(q.prompt),
        ) &&
        number(s.index) &&
        s.index >= 0 &&
        s.index <= s.questions.length &&
        bool(s.flipped) &&
        isObject(s.responses) &&
        Object.values(s.responses).every(string) &&
        list(s.attempts, att) &&
        bool(s.done) &&
        number(s.started) &&
        options(s.options) &&
        (s.reviewFrom === undefined || s.reviewFrom === "home" || s.reviewFrom === "stats") &&
        list(s.matched, string) &&
        list(s.matchOrder, string) &&
        list(s.retryIds, string) &&
        number(s.hint),
    )
  )
    return fail();
  const validSource = (s: any) =>
        isObject(s) &&
        ["id", "title", "location", "author", "kind", "current"].every((k) =>
          string(s[k]),
        ) &&
        bool(s.missing) &&
        list(
          s.revisions,
          (r) =>
            isObject(r) &&
            ["id", "text", "original", "name"].every((k) => string(r[k])) &&
            (!r.original.startsWith(REF) || mediaAllowed(r.original)) &&
            number(r.modified) &&
            number(r.created) &&
            (r.extraction === undefined ||
              validExtraction(r.extraction, r.text)),
        ) &&
        s.revisions.some((r: any) => r.id === s.current);
  if (!list(w.sources, validSource)) return fail();
  if (w.readingImports !== undefined &&
      (!list(w.readingImports, (draft) => {
        if (!isObject(draft) || !string(draft.id) || !requestIdPattern.test(draft.id) ||
            !string(draft.courseId) || !string(draft.fingerprint) || !/^[0-9a-f]{64}$/.test(draft.fingerprint)) return false;
        if (draft.status === "declined") return true;
        if (draft.status === "saved") return string(draft.sourceId) && string(draft.revisionId);
        if (draft.status !== "pending" || !validSource(draft.source) ||
            draft.source.revisions.length !== 1 || !validReadingAssignments(draft.assignments)) return false;
        try {
          return draft.assignments.every((assignment) => !!importReadingItem(assignment, draft.source, draft.source.current));
        } catch {
          return false;
        }
      }) || new Set(w.readingImports.map((draft: any) => draft.id)).size !== w.readingImports.length))
    return fail();
  if (
    !list(
      w.notes,
      validNote,
    )
  )
    return fail();
  if (
    !list(
      w.courses,
      (c) =>
        isObject(c) &&
        ["id", "title", "subject", "description"].every((k) => string(c[k])) &&
        (c.readingSchedule === undefined || validReadingSchedule(c.readingSchedule)) &&
        (c.studySetIds === undefined || list(c.studySetIds, string)) &&
        (c.questionCollectionIds === undefined || list(c.questionCollectionIds, string)) &&
        list(
          c.objectives,
          (o) =>
            isObject(o) &&
            ["id", "title", "sourceId", "setId"].every((k) => string(o[k])) &&
            bool(o.introduced) &&
            bool(o.studied) &&
            isObject(o.activity) &&
            [
              "id",
              "title",
              "prompt",
              "answer",
              "explanation",
              "hint",
              "sourceId",
            ].every((k) => string(o.activity[k])) &&
            ["number", "code", "argument"].includes(o.activity.kind),
        ),
    )
  )
    return fail();
  if (
    !list(
      w.evidence,
      (e) =>
        isObject(e) &&
        ["id", "courseId", "objectiveId", "response", "feedback"].every((k) =>
          string(e[k]),
        ) &&
        number(e.time) &&
        (e.correct === null || bool(e.correct)) &&
        (e.settled === undefined || bool(e.settled)),
    )
  )
    return fail();
  if (
    !isObject(w.preferences) ||
    !number(w.preferences.goal) ||
    !["light", "dark"].includes(w.preferences.theme) ||
    (w.preferences.palette !== undefined && !palettes.includes(w.preferences.palette)) ||
    !bool(w.preferences.aiEnabled) ||
    !string(w.preferences.aiEndpoint) ||
    !string(w.preferences.aiModel)
  )
    return fail();
  if (w.ai !== undefined && !validConfiguration(w.ai)) return fail();
  if (
    w.artifacts !== undefined &&
    (!list(w.artifacts, validArtifact) ||
      new Set(w.artifacts.map((a: any) => a.id)).size !== w.artifacts.length)
  )
    return fail();
  for (const key of [
    "sets",
    "folders",
    "sessions",
    "sources",
    "notes",
    "courses",
    "evidence",
  ]) {
    const ids = w[key].map((x: any) => x.id);
    if (new Set(ids).size !== ids.length) return fail();
  }
  // Card IDs stay unique across live and deleted sets, so a restore cannot collide.
  const cards = [...w.sets, ...(w.trash || []).filter((t: any) => t.kind === "set").map((t: any) => t.item)].flatMap(
    (s: any) => s.cards.map((c: any) => c.id),
  );
  if (new Set(cards).size !== cards.length) return fail();
  for (const session of w.sessions) {
    const ids = session.questions.map((q: any) => q.id);
    if (
      new Set(ids).size !== ids.length ||
      !Number.isInteger(session.index) ||
      (!session.done && session.index === ids.length && ids.length > 0)
    )
      return fail();
    const tiles = new Set(ids.flatMap((x: string) => [x + ":p", x + ":a"]));
    if (
      session.mode === "Match" &&
      (session.matchOrder.length !== tiles.size ||
        new Set(session.matchOrder).size !== tiles.size ||
        session.matchOrder.some((x: string) => !tiles.has(x)) ||
        session.matched.some((x: string) => !tiles.has(x)) ||
        new Set(session.matched).size !== session.matched.length ||
        session.matched.length % 2 !== 0)
    )
      return fail();
    if (session.ended !== undefined && !number(session.ended)) return fail();
    for (const q of session.questions) {
      if (q.accepted !== undefined && !list(q.accepted, string)) return fail();
      if (q.kind === "boolean" && (!bool(q.truth) || !string(q.statement)))
        return fail();
    }
    if (
      session.options.timer < 0 ||
      session.options.speed <= 0 ||
      session.options.count > 20000 ||
      !Number.isInteger(session.options.count)
    )
      return fail();
  }
  for (const source of w.sources) {
    const ids = source.revisions.map((r: any) => r.id);
    if (new Set(ids).size !== ids.length) return fail();
  }
  for (const course of w.courses)
    for (const o of course.objectives) {
      // Same rules as freshly drafted activities; the source may be absent from a partial export.
      try {
        const {
          id: _id,
          artifactId: _a,
          sourceRevision: _r,
          ...rest
        } = o.activity || {};
        validateActivity(rest, [rest.sourceId]);
      } catch {
        return fail();
      }
      if (
        !optString(o.activity.sourceRevision) ||
        !optString(o.activity.artifactId)
      )
        return fail();
      if (
        o.activity.tolerance !== undefined &&
        (!number(o.activity.tolerance) || o.activity.tolerance < 0)
      )
        return fail();
      if (o.activity.rubric !== undefined && !string(o.activity.rubric))
        return fail();
    }
  for (const evidence of w.evidence) {
    for (const key of ["reviewDue", "reviewInterval", "reviewStreak"])
      if (evidence[key] !== undefined && !number(evidence[key])) return fail();
    for (const key of ["prompt", "expected", "sourceRevision"])
      if (evidence[key] !== undefined && !string(evidence[key])) return fail();
  }
  if (!citationsHold(w as Workspace)) return fail();
  try {
    validateAssessmentWorkspace(w as Workspace);
    // Guide records exist only from envelope 8; an older envelope carrying them is not ours.
    if (version < 8 && GUIDE_FIELDS.some((k) => (w[k]?.length ?? 0) > 0)) return fail();
    validateGuideWorkspace(w as Workspace);
    // Pattern tables, model answers and translation boxes on guide sheets exist only from envelope 11.
    if (version < 11 && usesLateSheetFields(w as Workspace)) return fail();
  } catch {
    return fail();
  }
  if (version < 8 && (w as Workspace).questionDrafts?.some((draft) => draft.agentCourseId !== undefined))
    return fail();
  // Guide references on questions exist only from envelope 10.
  if (version < 10 && usesGuideRef(w as Workspace)) return fail();
  // Filed collections exist only from envelope 10.
  if (hasFiledCollections(w as Workspace)) {
    if (version < 10) return fail();
    try { validateCollectionFilings(w as Workspace); } catch { return fail(); }
  }
  // Rehearsal parts on runs exist only from envelope 10.
  if (version < 10 && usesRunParts(w as Workspace)) return fail();
  // Exam profiles exist only from envelope 10.
  if (w.examProfiles !== undefined) {
    if (version < 10 && w.examProfiles.length > 0) return fail();
    try { validateExamProfiles(w as Workspace); } catch { return fail(); }
  }
  return w as Workspace;
}
export const backup = (w: Workspace) => ({
  format: "lumen-backup",
  version: 1,
  exported: new Date().toISOString(),
  workspace: w,
});
export function setExport(w: Workspace, set: SetData): Workspace {
  return {
    schema: 1,
    sets: [set],
    folders: [],
    reviews: w.reviews.filter((r) => set.cards.some((c) => c.id === r.cardId)),
    sessions: w.sessions.filter(
      (s) => s.setIds.length === 1 && s.setIds[0] === set.id,
    ),
    courses: [],
    sources: w.sources.filter((s) =>
      set.cards.some((c) => c.sourceId === s.id),
    ),
    notes: [],
    evidence: [],
    questionCollections: [],
    questionDrafts: [],
    assessmentRuns: [],
    questionAttempts: [],
    questionMarks: [],
    artifacts: [],
    preferences: blank().preferences,
  };
}
/** Missing sources remain exportable; existing revisions must have the pages that are cited. */
function citationsHold(w: Workspace) {
  const revisions = new Map(w.sources.map((s) => [s.id, new Map(s.revisions.map((r) => [r.id, r]))]));
  const holds = (item: { sourceId?: string; sourceRevision?: string; sourcePage?: number }) => {
    if (item.sourcePage === undefined) return true;
    if (!item.sourceId || !item.sourceRevision) return false;
    const revision = revisions.get(item.sourceId)?.get(item.sourceRevision);
    return !revision || !!revision.extraction?.pages?.some((p) => p.number === item.sourcePage);
  };
  return w.notes.every(holds) && w.sets.every((s) => s.cards.every(holds)) && w.sessions.every((s) => s.questions.every((q) => holds(q.card)));
}
// Settings (preferences and AI configuration) stay the current workspace's
// unless the learner explicitly chooses to take them from their own backup.
export function merge(
  current: Workspace,
  incoming: Workspace,
  { settings = false }: { settings?: boolean } = {},
): Workspace {
  validateAssessmentWorkspace(current);
  validateAssessmentWorkspace(incoming);
  for (const k of [
    "questionCollections",
    "questionDrafts",
    "assessmentRuns",
    "questionAttempts",
    "questionMarks",
  ] as const)
    if (
      (incoming[k] || []).some((x) =>
        (current[k] || []).some((y) => x.id === y.id),
      )
    )
      throw new Error(
        "Assessment IDs overlap existing work. Nothing was replaced.",
      );
  const questionIds = new Set(
    (current.questionCollections || []).flatMap((c) =>
      c.items.map((q) => q.id),
    ),
  );
  if (
    (incoming.questionCollections || []).some((c) =>
      c.items.some((q) => questionIds.has(q.id)),
    )
  )
    throw new Error(
      "Question IDs overlap existing work. Nothing was replaced.",
    );
  for (const k of [
    "sets",
    "folders",
    "sessions",
    "sources",
    "notes",
    "courses",
    "evidence",
  ] as const) {
    if (incoming[k].some((x) => current[k].some((y) => x.id === y.id)))
      throw new Error(
        "This backup overlaps existing work. Restore in an empty profile or clear this workspace after saving a backup. Nothing was replaced.",
      );
  }
  if (
    (incoming.artifacts || []).some((a) =>
      (current.artifacts || []).some((b) => a.id === b.id),
    )
  )
    throw new Error(
      "Artifact IDs overlap existing work. Nothing was replaced.",
    );
  for (const k of GUIDE_FIELDS)
    if ((incoming[k] || []).some((x: { id: string }) => (current[k] || []).some((y: { id: string }) => x.id === y.id)))
      throw new Error("Study guide IDs overlap existing work. Nothing was replaced.");
  if ((incoming.examProfiles || []).some((p) => (current.examProfiles || []).some((q) => p.id === q.id || (p.preset && p.preset === q.preset))))
    throw new Error("Exam profiles overlap existing work. Nothing was replaced.");
  if ((incoming.trash || []).some((t) => (current.trash || []).some((u) => t.id === u.id)))
    throw new Error("Recently deleted items overlap existing work. Nothing was replaced.");
  const setsWithTrash = (x: Workspace) => [
    ...x.sets,
    ...(x.trash || []).flatMap((t) => (t.kind === "set" ? [t.item] : [])),
  ];
  const cards = new Set(setsWithTrash(current).flatMap((s) => s.cards.map((c) => c.id)));
  if (setsWithTrash(incoming).some((s) => s.cards.some((c) => cards.has(c.id))))
    throw new Error("Card IDs overlap existing work. Nothing was replaced.");
  const w = blank();
  for (const k of [
    "sets",
    "folders",
    "sessions",
    "sources",
    "notes",
    "courses",
    "evidence",
    "reviews",
  ] as const)
    (w[k] as unknown[]) = [...current[k], ...incoming[k]];
  const source = settings ? incoming : current;
  w.preferences = source.preferences;
  if (source.ai || current.ai) w.ai = source.ai || current.ai;
  if (incoming.artifacts || current.artifacts)
    w.artifacts = [...(current.artifacts || []), ...(incoming.artifacts || [])];
  if (incoming.boards?.some((board) => current.boards?.some((entry) => entry.id === board.id)))
    throw new Error("Board IDs overlap existing work. Nothing was replaced.");
  if (incoming.boards || current.boards)
    w.boards = [...(current.boards || []), ...(incoming.boards || [])];
  if (incoming.fileCourses?.some(course => current.fileCourses?.some(entry => entry.id === course.id)))
    throw new Error("File course IDs overlap existing work. Nothing was replaced.");
  if (incoming.fileCourses || current.fileCourses)
    w.fileCourses = [...(current.fileCourses || []), ...(incoming.fileCourses || [])];
  if ((incoming.studyFiles || []).some((file) => (current.studyFiles || []).some((entry) => entry.id === file.id)))
    throw new Error("Study file IDs overlap existing work. Nothing was replaced.");
  if (incoming.studyFiles || current.studyFiles)
    w.studyFiles = [...(current.studyFiles || []), ...(incoming.studyFiles || [])];
  if ((incoming.studyFileProposals || []).some((file) => (current.studyFileProposals || []).some((entry) => entry.id === file.id)))
    throw new Error("Study file proposal IDs overlap existing work. Nothing was replaced.");
  if (incoming.studyFileProposals || current.studyFileProposals)
    w.studyFileProposals = [...(current.studyFileProposals || []), ...(incoming.studyFileProposals || [])];
  if ((incoming.readingImports || []).some((draft) =>
    (current.readingImports || []).some((other) => other.id === draft.id)))
    throw new Error("Reading request IDs overlap existing work. Nothing was replaced.");
  if (incoming.readingImports || current.readingImports)
    w.readingImports = [...(current.readingImports || []), ...(incoming.readingImports || [])];
  if (incoming.trash || current.trash)
    w.trash = [...(current.trash || []), ...(incoming.trash || [])];
  for (const k of [
    "questionCollections",
    "questionDrafts",
    "assessmentRuns",
    "questionAttempts",
    "questionMarks",
  ] as const)
    if (incoming[k] || current[k])
      (w[k] as unknown[]) = [...(current[k] || []), ...(incoming[k] || [])];
  for (const k of GUIDE_FIELDS)
    if (incoming[k] || current[k]) (w[k] as unknown[]) = [...(current[k] || []), ...(incoming[k] || [])];
  if (incoming.examProfiles || current.examProfiles) w.examProfiles = [...(current.examProfiles || []), ...(incoming.examProfiles || [])];
  validateExamProfiles(w);
  validateCollectionFilings(w);
  validateAssessmentWorkspace(w);
  validateGuideWorkspace(w);
  // Two backups can each be fine alone, yet cite a page the other one's source doesn't have.
  if (!citationsHold(w) && citationsHold(current)) throw new Error("A page cited in one library isn't in the source the other one holds, so a backup of both could not be restored. Nothing was changed.");
  return w;
}
// The browser download path on its own: an anchor click that always "succeeds" from the
// page's point of view. Used by download() and as the "Download instead" fallback.
export function browserDownload(
  name: string,
  content: string | Blob,
  type = "application/json",
) {
  const u = URL.createObjectURL(
    typeof content === "string" ? new Blob([content], { type }) : content,
  );
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  // Large backups take a moment to hand over; revoke later.
  setTimeout(() => URL.revokeObjectURL(u), 60000);
  return true;
}
export function download(
  name: string,
  content: string | Blob,
  type = "application/json",
) {
  if (window.lumenDesktop?.saveDownload) {
    return window.lumenDesktop.saveDownload(name, typeof content === "string" ? new Blob([content], { type }) : content)
      .catch(error => { window.alert(String(error)); return false; });
  }
  return browserDownload(name, content, type);
}
// Like download(), but a dismissed desktop save dialog ("dismissed") is told apart from a
// write failure, which throws with the reason instead of opening an alert. Jobs use this.
export async function saveFile(
  name: string,
  content: string | Blob,
  type = "application/json",
): Promise<"saved" | "dismissed"> {
  if (window.lumenDesktop?.saveDownload) {
    try {
      const blob = typeof content === "string" ? new Blob([content], { type }) : content;
      return (await window.lumenDesktop.saveDownload(name, blob)) ? "saved" : "dismissed";
    } catch (e) {
      throw new Error(typeof e === "string" ? e : (e as Error)?.message || "The file could not be written.");
    }
  }
  browserDownload(name, content, type);
  return "saved";
}
