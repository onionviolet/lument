import { validateAssessmentWorkspace } from "./assessment";
import { validArtifact, validConfiguration } from "./ai-validation";
import { blank, type Workspace, type SetData } from "./model";
import { validExtraction, validSourcePage } from "./document-contract";
import { validateActivity } from "./primitives";
const DB = "lumen-learning";
let db: IDBDatabase;
let generation = 0;
export async function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("workspace");
    r.onsuccess = () => {
      db = r.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () =>
      reject(new Error("Close other Lumen tabs to finish opening storage."));
  });
}
export async function load() {
  await open();
  return new Promise<Workspace | null>((resolve, reject) => {
    const tx = db.transaction("workspace", "readonly"),
      s = tx.objectStore("workspace");
    const r = s.get("data"),
      g = s.get("generation");
    tx.oncomplete = () => {
      generation = g.result || 0;
      resolve(r.result || null);
    };
    tx.onerror = () => reject(tx.error);
  });
}
export async function save(w: Workspace) {
  return new Promise<void>((resolve, reject) => {
    if (!db)
      return reject(
        new Error("Storage is unavailable. Your draft stays in this tab."),
      );
    const tx = db.transaction("workspace", "readwrite"),
      store = tx.objectStore("workspace");
    let failure: unknown;
    const g = store.get("generation");
    g.onsuccess = () => {
      if ((g.result || 0) !== generation) {
        tx.abort();
        return;
      }
      try {
        store.put(w, "data");
        store.put(generation + 1, "generation");
      } catch (e) {
        failure = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => {
      generation++;
      resolve();
    };
    tx.onabort = () =>
      reject(
        failure ||
          tx.error ||
          new Error(
            "Another tab changed this workspace. Export your draft before reloading.",
          ),
      );
    tx.onerror = () => {};
  });
}
// First run seeds a workspace. If another tab seeded first, its save wins and
// this tab adopts the stored workspace instead of showing an empty one (F33).
export async function loadOrSeed(seed: () => Workspace) {
  const stored = await load();
  if (stored) return stored;
  const state = seed();
  try {
    await save(state);
    return state;
  } catch (e) {
    const winner = await load();
    if (winner) return winner;
    throw e;
  }
}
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
  list(c.alternatives, string) &&
  string(c.explanation) &&
  string(c.notes) &&
  string(c.tags) &&
  bool(c.starred) &&
  [c.termImage, c.definitionImage].every(
    (x) =>
      x === undefined ||
      (string(x) &&
        /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(x)),
  ) &&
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
export function validate(value: unknown): Workspace {
  const fail = () => {
    throw new Error(
      "This is not a valid Lumen v1 backup. Nothing was changed.",
    );
  };
  if (
    !isObject(value) ||
    value.format !== "lumen-backup" ||
    value.version !== 1 ||
    !isObject(value.workspace)
  )
    return fail();
  const w = value.workspace;
  if (
    w.schema !== 1 ||
    !list(
      w.sets,
      (s) =>
        isObject(s) &&
        string(s.id) &&
        string(s.title) &&
        string(s.description) &&
        list(s.cards, card) &&
        bool(s.favorite) &&
        bool(s.archived) &&
        number(s.updated) &&
        optString(s.folderId),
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
        list(s.matched, string) &&
        list(s.matchOrder, string) &&
        list(s.retryIds, string) &&
        number(s.hint),
    )
  )
    return fail();
  if (
    !list(
      w.sources,
      (s) =>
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
            number(r.modified) &&
            number(r.created) &&
            (r.extraction === undefined ||
              validExtraction(r.extraction, r.text)),
        ) &&
        s.revisions.some((r: any) => r.id === s.current),
    )
  )
    return fail();
  if (
    !list(
      w.notes,
      (n) =>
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
        optString(n.artifactId),
    )
  )
    return fail();
  if (
    !list(
      w.courses,
      (c) =>
        isObject(c) &&
        ["id", "title", "subject", "description"].every((k) => string(c[k])) &&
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
  const cards = w.sets.flatMap((s: any) => s.cards.map((c: any) => c.id));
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
  for (const item of [
    ...w.notes,
    ...w.sets.flatMap((s: any) => s.cards),
    ...w.sessions.flatMap((s: any) => s.questions.map((q: any) => q.card)),
  ]) {
    if (item.sourcePage === undefined) continue;
    if (!item.sourceId || !item.sourceRevision) return fail();
    const source = w.sources.find((s: any) => s.id === item.sourceId);
    const revision = source?.revisions.find(
      (r: any) => r.id === item.sourceRevision,
    );
    // Missing sources remain exportable; existing revisions must support their citations.
    if (
      revision &&
      !revision.extraction?.pages?.some(
        (p: any) => p.number === item.sourcePage,
      )
    )
      return fail();
  }
  try {
    validateAssessmentWorkspace(w as Workspace);
  } catch {
    return fail();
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
  const cards = new Set(current.sets.flatMap((s) => s.cards.map((c) => c.id)));
  if (incoming.sets.some((s) => s.cards.some((c) => cards.has(c.id))))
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
  for (const k of [
    "questionCollections",
    "questionDrafts",
    "assessmentRuns",
    "questionAttempts",
    "questionMarks",
  ] as const)
    if (incoming[k] || current[k])
      (w[k] as unknown[]) = [...(current[k] || []), ...(incoming[k] || [])];
  validateAssessmentWorkspace(w);
  return w;
}
export function download(
  name: string,
  content: string,
  type = "application/json",
) {
  const u = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
