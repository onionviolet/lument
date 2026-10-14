import { id, type Workspace, type ContextItem, type Review } from "./model";
import { schedule } from "./engine";

export type ChoiceFormat = "single-choice" | "multiple-response";
export interface ChoiceOption {
  id: string;
  text: string;
  rationale: string;
}
export interface QuestionSource {
  id: string;
  revision: string;
  title: string;
  excerpt: string;
  page?: number;
}
export interface ChoiceItem {
  id: string;
  revision: number;
  prompt: string;
  format: ChoiceFormat;
  options: ChoiceOption[];
  key: string[];
  rule: "exact-set-v1";
  explanation: string;
  hints: string[];
  source: QuestionSource;
  objectiveId?: string;
  artifactId?: string;
}
export interface QuestionCollection {
  id: string;
  title: string;
  items: ChoiceItem[];
  updated: number;
}
export interface QuestionDraft {
  id: string;
  collectionId: string;
  body: string;
  updated: number;
}
export interface Disclosure {
  id: string;
  itemId: string;
  kind: "hint" | "feedback" | "reveal" | "prior-exposure";
  time: number;
  text: string;
}
export interface ChoiceAttempt {
  id: string;
  runId: string;
  collectionId: string;
  snapshot: ChoiceItem;
  response: string[];
  correct: boolean;
  time: number;
  assistance: "none" | "assisted" | "revealed" | "unknown";
  eventIds: string[];
}
export interface ChoiceMark {
  id: string;
  attemptId: string;
  correct: boolean;
  note: string;
  time: number;
}
export interface AssessmentRun {
  id: string;
  collectionId: string;
  title: string;
  mode: "practice" | "test";
  items: ChoiceItem[];
  responses: Record<string, string[]>;
  events: Disclosure[];
  started: number;
  deadline?: number;
  submitted?: number;
  attemptIds: string[];
  score?: number;
  denominator?: number;
}
const obj = (v: any) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: any) => typeof v === "string";
const nonempty = (v: any) => str(v) && !!v.trim();
const finite = (v: any) => typeof v === "number" && Number.isFinite(v);
const unique = (xs: any[]) => new Set(xs).size === xs.length;
const strings = (v: any) => Array.isArray(v) && v.every(str);
function fields(v: any, allowed: string[]) {
  if (!obj(v) || Object.keys(v).some((k) => !allowed.includes(k)))
    throw new Error("Unsupported fields in assessment object.");
}
// Case and whitespace folding only. Meaningful punctuation/operators are preserved.
export const optionText = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
export function validateItem(v: unknown): ChoiceItem {
  const q = v as ChoiceItem;
  fields(q, [
    "id",
    "revision",
    "prompt",
    "format",
    "options",
    "key",
    "rule",
    "explanation",
    "hints",
    "source",
    "objectiveId",
    "artifactId",
  ]);
  if (
    !nonempty(q.id) ||
    !Number.isInteger(q.revision) ||
    q.revision < 1 ||
    !nonempty(q.prompt) ||
    !["single-choice", "multiple-response"].includes(q.format) ||
    q.rule !== "exact-set-v1"
  )
    throw new Error(
      "Question needs a prompt, supported format and exact-set-v1 rule.",
    );
  if (
    !Array.isArray(q.options) ||
    q.options.length < 2 ||
    q.options.length > 30
  )
    throw new Error("Use 2–30 distinct options.");
  for (const o of q.options) {
    fields(o, ["id", "text", "rationale"]);
    if (!nonempty(o.id) || !nonempty(o.text) || !str(o.rationale))
      throw new Error(
        "Options need stable IDs, nonempty text and rationale text.",
      );
  }
  if (
    !unique(q.options.map((o) => o.id)) ||
    !unique(q.options.map((o) => optionText(o.text)))
  )
    throw new Error(
      "Option IDs and texts must be distinct (case and whitespace ignored).",
    );
  if (
    !strings(q.key) ||
    !q.key.length ||
    !unique(q.key) ||
    q.key.some((k) => !q.options.some((o) => o.id === k)) ||
    (q.format === "single-choice" && q.key.length !== 1)
  )
    throw new Error(
      "Choose a valid key: one option for single choice, one or more for multiple response.",
    );
  if (
    !str(q.explanation) ||
    !strings(q.hints) ||
    q.hints.some((h) => !h.trim())
  )
    throw new Error(
      "Explanation must be text; hints must be nonempty text entries.",
    );
  fields(q.source, ["id", "revision", "title", "excerpt", "page"]);
  if (
    !["id", "revision", "title", "excerpt"].every((k) =>
      nonempty((q.source as any)[k]),
    ) ||
    (q.source.page !== undefined &&
      (!Number.isInteger(q.source.page) || q.source.page < 1))
  )
    throw new Error(
      "Bind the question to an exact source revision and passage.",
    );
  if (
    [q.objectiveId, q.artifactId].some((v) => v !== undefined && !nonempty(v))
  )
    throw new Error("Invalid question association.");
  return q;
}
export function validateCollection(v: unknown): QuestionCollection {
  const c = v as QuestionCollection;
  fields(c, ["id", "title", "items", "updated"]);
  if (
    !nonempty(c.id) ||
    !nonempty(c.title) ||
    !finite(c.updated) ||
    !Array.isArray(c.items) ||
    !c.items.length ||
    c.items.length > 2000
  )
    throw new Error("Collection needs a title and 1–2000 valid questions.");
  c.items.forEach(validateItem);
  if (!unique(c.items.map((q) => q.id)))
    throw new Error("Question IDs must be distinct.");
  return c;
}
export function validateBindings(w: Workspace, c: QuestionCollection) {
  for (const q of c.items) {
    const source = w.sources.find((s) => s.id === q.source.id),
      r = source?.revisions.find((r) => r.id === q.source.revision);
    if (!r || !r.text.includes(q.source.excerpt))
      throw new Error(
        "The selected passage must exist verbatim in its source revision.",
      );
    if (
      q.source.page !== undefined &&
      !r.extraction?.pages?.some(
        (p) => p.number === q.source.page && p.text.includes(q.source.excerpt),
      )
    )
      throw new Error("Passage must exist on the cited page.");
    if (
      q.objectiveId &&
      !w.courses.some((c) => c.objectives.some((o) => o.id === q.objectiveId))
    )
      throw new Error("Choose an existing objective or leave it unattached.");
  }
}
export function demand(q: ChoiceItem) {
  return JSON.stringify([
    q.prompt,
    q.format,
    q.rule,
    q.options
      .map((o) => [o.id, o.text])
      .sort((a, b) => a[0].localeCompare(b[0])),
    [...q.key].sort(),
  ]);
}
export function saveCollection(w: Workspace, c: QuestionCollection): Workspace {
  if (activeTest(w))
    throw new Error("Submit the active test before editing questions.");
  validateCollection(c);
  validateBindings(w, c);
  if (
    (w.questionCollections || []).some(
      (x) =>
        x.id !== c.id &&
        x.items.some((q) => c.items.some((incoming) => incoming.id === q.id)),
    )
  )
    throw new Error("Question IDs already belong to another collection.");
  const old = w.questionCollections?.find((x) => x.id === c.id);
  const items = c.items.map((q) => {
    const prior = old?.items.find((x) => x.id === q.id);
    return {
      ...q,
      revision: prior
        ? prior.revision +
          (JSON.stringify({ ...q, revision: prior.revision }) !==
          JSON.stringify(prior)
            ? 1
            : 0)
        : 1,
    };
  });
  return {
    ...w,
    questionCollections: [
      ...(w.questionCollections || []).filter((x) => x.id !== c.id),
      { ...structuredClone(c), items, updated: Date.now() },
    ],
    questionDrafts: (w.questionDrafts || []).filter(
      (d) => d.collectionId !== c.id,
    ),
  };
}
export function newItem(source: QuestionSource): ChoiceItem {
  return {
    id: id(),
    revision: 1,
    prompt: "",
    format: "single-choice",
    options: [
      { id: id(), text: "", rationale: "" },
      { id: id(), text: "", rationale: "" },
    ],
    key: [],
    rule: "exact-set-v1",
    explanation: "",
    hints: [],
    source,
  };
}
export function gradeChoice(q: ChoiceItem, response: string[]) {
  validateItem(q);
  if (
    !strings(response) ||
    !unique(response) ||
    response.some((k) => !q.options.some((o) => o.id === k))
  )
    throw new Error("Response contains invalid or repeated option IDs.");
  return (
    response.length === q.key.length && response.every((k) => q.key.includes(k))
  );
}
export const activeTest = (w: Workspace) =>
  w.assessmentRuns?.find((r) => r.mode === "test" && r.submitted === undefined);
export function startRun(
  w: Workspace,
  c: QuestionCollection,
  mode: AssessmentRun["mode"],
  items: ChoiceItem[],
  timer = 0,
  time = Date.now(),
): Workspace {
  if (activeTest(w))
    throw new Error("Resume and submit the existing test first.");
  if (
    !items.length ||
    !unique(items.map((q) => q.id)) ||
    !finite(timer) ||
    timer < 0
  )
    throw new Error("Select at least one question and a nonnegative timer.");
  items.forEach(validateItem);
  const run: AssessmentRun = {
    id: id(),
    collectionId: c.id,
    title: c.title,
    mode,
    items: structuredClone(items),
    responses: {},
    events: items.flatMap((q) => {
      const exposed = (w.assessmentRuns || []).some((prior) => {
        if (
          !prior.items.some(
            (old) => old.id === q.id && demand(old) === demand(q),
          )
        )
          return false;
        return (
          (prior.mode === "test" &&
            prior.submitted !== undefined &&
            prior.submitted <= time &&
            prior.submitted + 86400000 > time) ||
          prior.events.some(
            (e) =>
              e.itemId === q.id && e.time <= time && e.time + 86400000 > time,
          )
        );
      });
      return exposed
        ? [
            {
              id: id(),
              itemId: q.id,
              kind: "prior-exposure" as const,
              time,
              text: "Earlier feedback or answer disclosure is recent. This response is assisted; independent retrieval returns after a day without disclosure.",
            },
          ]
        : [];
    }),
    started: time,
    attemptIds: [],
    ...(mode === "test" && timer > 0 ? { deadline: time + timer * 60000 } : {}),
  };
  return { ...w, assessmentRuns: [...(w.assessmentRuns || []), run] };
}
function runFor(w: Workspace, runId: string) {
  const r = w.assessmentRuns?.find((r) => r.id === runId);
  if (!r) throw new Error("Run unavailable.");
  return r;
}
function replaceRun(w: Workspace, r: AssessmentRun): Workspace {
  return {
    ...w,
    assessmentRuns: (w.assessmentRuns || []).map((x) =>
      x.id === r.id ? r : x,
    ),
  };
}
export function answerRun(
  w: Workspace,
  runId: string,
  itemId: string,
  response: string[],
  time = Date.now(),
) {
  const r = runFor(w, runId),
    q = r.items.find((q) => q.id === itemId);
  if (!q || r.submitted !== undefined)
    throw new Error("This response is closed.");
  if (r.deadline !== undefined && time >= r.deadline)
    return submitRun(w, runId, time);
  gradeChoice(q, response);
  return replaceRun(w, {
    ...r,
    responses: { ...r.responses, [itemId]: [...response] },
  });
}
export function disclose(
  w: Workspace,
  runId: string,
  itemId: string,
  kind: Exclude<Disclosure["kind"], "prior-exposure">,
  time = Date.now(),
): Workspace {
  const r = runFor(w, runId),
    q = r.items.find((q) => q.id === itemId);
  if (!q || r.mode === "test" || r.submitted !== undefined)
    throw new Error("Assistance is unavailable in an unfinished test.");
  const count = r.events.filter(
    (e) => e.itemId === itemId && e.kind === "hint",
  ).length;
  const text =
    kind === "hint"
      ? q.hints[count]
      : kind === "feedback"
        ? q.options
            .filter((o) => (r.responses[itemId] || []).includes(o.id))
            .map((o) => o.rationale)
            .filter(Boolean)
            .join("\n")
        : q.explanation;
  if (kind === "hint" && !text) throw new Error("No further authored hints.");
  return replaceRun(w, {
    ...r,
    events: [
      ...r.events,
      {
        id: id(),
        itemId,
        kind,
        time,
        text: text || "Review the selected option and try again.",
      },
    ],
  });
}
function attempt(
  w: Workspace,
  r: AssessmentRun,
  q: ChoiceItem,
  time: number,
): ChoiceAttempt {
  const events = r.events.filter((e) => e.itemId === q.id && e.time <= time);
  const response = [...(r.responses[q.id] || [])];
  return {
    id: id(),
    runId: r.id,
    collectionId: r.collectionId,
    snapshot: structuredClone(q),
    response,
    correct: gradeChoice(q, response),
    time,
    assistance: events.some((e) => e.kind === "reveal")
      ? "revealed"
      : events.length
        ? "assisted"
        : "none",
    eventIds: events.map((e) => e.id),
  };
}
export function checkPractice(
  w: Workspace,
  runId: string,
  itemId: string,
  time = Date.now(),
): Workspace {
  const r = runFor(w, runId),
    q = r.items.find((q) => q.id === itemId);
  if (!q || r.mode !== "practice" || r.submitted !== undefined)
    throw new Error("Practice check unavailable.");
  const a = attempt(w, r, q, time);
  // Correctness feedback itself makes any following retry assisted in this run.
  const next = replaceRun(w, {
    ...r,
    attemptIds: [...r.attemptIds, a.id],
    events: [
      ...r.events,
      {
        id: id(),
        itemId,
        kind: "feedback",
        time,
        text: a.correct
          ? "Correct."
          : "Not yet. Use an authored hint, reconsider the selected options, then retry.",
      },
    ],
  });
  return { ...next, questionAttempts: [...(w.questionAttempts || []), a] };
}
export function submitRun(
  w: Workspace,
  runId: string,
  time = Date.now(),
): Workspace {
  const r = runFor(w, runId);
  if (r.submitted !== undefined) return w;
  const attempts =
    r.mode === "test" ? r.items.map((q) => attempt(w, r, q, time)) : [];
  const next = replaceRun(w, {
    ...r,
    submitted: time,
    attemptIds: [...r.attemptIds, ...attempts.map((a) => a.id)],
    ...(r.mode === "test"
      ? {
          score: attempts.filter((a) => a.correct).length,
          denominator: r.items.length,
        }
      : {}),
  });
  return {
    ...next,
    questionAttempts: [...(w.questionAttempts || []), ...attempts],
  };
}
export function missedItems(w: Workspace, r: AssessmentRun) {
  if (r.mode !== "test" || r.submitted === undefined)
    throw new Error("Submit a test first.");
  const missed = new Set(
    (w.questionAttempts || [])
      .filter((a) => r.attemptIds.includes(a.id) && !a.correct)
      .map((a) => a.snapshot.id),
  );
  return r.items.filter((q) => missed.has(q.id)); // Historical snapshots, even if current content changed.
}
export function questionReview(w: Workspace, q: ChoiceItem, time = Date.now()) {
  const all = (w.questionAttempts || [])
    .filter((a) => a.snapshot.id === q.id)
    .sort((a, b) => a.time - b.time);
  const history = all.filter((a) => demand(a.snapshot) === demand(q));
  let review: Review | undefined;
  for (const a of history)
    review = schedule(review, {
      id: a.id,
      cardId: q.id,
      revision: q.revision,
      prompt: q.prompt,
      expected: "",
      response: JSON.stringify(a.response),
      correct: a.assistance === "none" || !a.correct ? a.correct : null,
      kind: a.assistance === "none" ? "choice" : "flash",
      time: a.time,
      latency: 0,
    });
  const reason = !history.length
    ? all.length
      ? "Learning demand changed; prior streak does not apply."
      : "No checked response yet."
    : history.at(-1)!.assistance !== "none"
      ? "Assisted or revealed response; independent retrieval still needed."
      : !history.at(-1)!.correct
        ? "Missed response; short return."
        : "Review interval elapsed after independent retrieval.";
  return {
    due: review?.due || 0,
    streak: review?.streak || 0,
    interval: review?.interval || 0,
    reason,
    isDue: !review || review.due <= time,
    independent: history.filter((a) => a.correct && a.assistance === "none")
      .length,
  };
}
export function parseAssessmentDraft(
  value: unknown,
  context: ContextItem[],
  artifactId: string,
) {
  const v = value as any;
  fields(v, ["title", "items"]);
  if (
    !nonempty(v.title) ||
    !Array.isArray(v.items) ||
    !v.items.length ||
    v.items.length > 20
  )
    throw new Error("Draft needs a title and 1–20 questions.");
  const items = v.items.map((q: any, index: number) => {
    fields(q, [
      "prompt",
      "format",
      "options",
      "key",
      "rule",
      "explanation",
      "hints",
      "sourceId",
    ]);
    if (
      new Set(
        context
          .filter((c) => c.kind === "source" && c.id === q.sourceId)
          .map((c) => JSON.stringify([c.revision, c.text])),
      ).size > 1
    )
      throw new Error(
        "Select one exact passage per source for question generation; ambiguous source bindings are refused.",
      );
    const c = context.find((c) => c.kind === "source" && c.id === q.sourceId);
    if (!c?.revision)
      throw new Error("Questions must cite a selected source revision.");
    return validateItem({
      id: artifactId + ":" + index,
      revision: 1,
      prompt: q.prompt,
      format: q.format,
      options: q.options,
      key: q.key,
      rule: q.rule,
      explanation: q.explanation,
      hints: q.hints,
      source: {
        id: c.id,
        revision: c.revision,
        title: c.title,
        excerpt: c.text,
        ...(c.sourcePage === undefined ? {} : { page: c.sourcePage }),
      },
      artifactId,
    });
  });
  return { type: "assessment" as const, title: v.title as string, items };
}
// Backup validation also checks cross-record grading, identity and disclosure consistency.
export function validateAssessmentWorkspace(w: Workspace) {
  const arrays = [
    "questionCollections",
    "questionDrafts",
    "assessmentRuns",
    "questionAttempts",
    "questionMarks",
  ] as const;
  for (const key of arrays)
    if (
      w[key] !== undefined &&
      (!Array.isArray(w[key]) || !unique(w[key]!.map((x: any) => x.id)))
    )
      throw new Error("Invalid assessment arrays or duplicate IDs.");
  for (const c of w.questionCollections || []) validateCollection(c);
  const itemIds = (w.questionCollections || []).flatMap((c) =>
    c.items.map((q) => q.id),
  );
  if (!unique(itemIds)) throw new Error("Question IDs overlap collections.");
  for (const d of w.questionDrafts || []) {
    fields(d, ["id", "collectionId", "body", "updated"]);
    if (
      ![d.id, d.collectionId].every(nonempty) ||
      !str(d.body) ||
      !finite(d.updated)
    )
      throw new Error("Invalid authoring draft.");
  }
  for (const d of w.questionDrafts || []) {
    const c = JSON.parse(d.body);
    fields(c, ["id", "title", "items", "updated"]);
    if (
      c.id !== d.collectionId ||
      !str(c.title) ||
      !finite(c.updated) ||
      !Array.isArray(c.items) ||
      !c.items.length
    )
      throw new Error("Invalid authoring draft structure.");
    for (const q of c.items) {
      fields(q, [
        "id",
        "revision",
        "prompt",
        "format",
        "options",
        "key",
        "rule",
        "explanation",
        "hints",
        "source",
        "objectiveId",
        "artifactId",
      ]);
      if (
        !nonempty(q.id) ||
        !Number.isInteger(q.revision) ||
        !str(q.prompt) ||
        !str(q.explanation) ||
        !strings(q.key) ||
        !["single-choice", "multiple-response"].includes(q.format) ||
        q.rule !== "exact-set-v1" ||
        ![
          q.source.id,
          q.source.revision,
          q.source.title,
          q.source.excerpt,
        ].every(str) ||
        !strings(q.hints) ||
        !Array.isArray(q.options) ||
        !obj(q.source)
      )
        throw new Error("Invalid authoring fields.");
      for (const o of q.options)
        if (!obj(o) || ![o.id, o.text, o.rationale].every(str))
          throw new Error("Invalid draft option.");
    }
  }

  for (const r of w.assessmentRuns || []) {
    fields(r, [
      "id",
      "collectionId",
      "title",
      "mode",
      "items",
      "responses",
      "events",
      "started",
      "deadline",
      "submitted",
      "attemptIds",
      "score",
      "denominator",
    ]);
    if (
      ![r.id, r.collectionId, r.title].every(nonempty) ||
      !["practice", "test"].includes(r.mode) ||
      !Array.isArray(r.items) ||
      !r.items.length ||
      !unique(r.items.map((q) => q.id)) ||
      !obj(r.responses) ||
      !Array.isArray(r.events) ||
      !strings(r.attemptIds) ||
      !unique(r.attemptIds) ||
      !finite(r.started) ||
      [r.deadline, r.submitted, r.score, r.denominator].some(
        (x) => x !== undefined && !finite(x),
      )
    )
      throw new Error("Invalid assessment run.");
    r.items.forEach(validateItem);
    for (const [key, response] of Object.entries(r.responses)) {
      const q = r.items.find((q) => q.id === key);
      if (!q) throw new Error("Response outside run.");
      gradeChoice(q, response);
    }
    if (!unique(r.events.map((e) => e.id)))
      throw new Error("Duplicate disclosure IDs.");
    for (const e of r.events) {
      fields(e, ["id", "itemId", "kind", "time", "text"]);
      if (
        !nonempty(e.id) ||
        !r.items.some((q) => q.id === e.itemId) ||
        !["hint", "feedback", "reveal", "prior-exposure"].includes(e.kind) ||
        !finite(e.time) ||
        !str(e.text) ||
        (r.mode === "test" && e.kind !== "prior-exposure")
      )
        throw new Error("Invalid disclosure.");
    }
    if (
      r.submitted === undefined &&
      (r.score !== undefined ||
        r.denominator !== undefined ||
        (r.mode === "test" && r.attemptIds.length))
    )
      throw new Error("Unsubmitted test cannot contain grading.");
  }
  for (const a of w.questionAttempts || []) {
    fields(a, [
      "id",
      "runId",
      "collectionId",
      "snapshot",
      "response",
      "correct",
      "time",
      "assistance",
      "eventIds",
    ]);
    validateItem(a.snapshot);
    const r = w.assessmentRuns?.find((r) => r.id === a.runId),
      q = r?.items.find((q) => q.id === a.snapshot.id);
    if (
      !nonempty(a.id) ||
      !r ||
      !q ||
      r.collectionId !== a.collectionId ||
      JSON.stringify(q) !== JSON.stringify(a.snapshot) ||
      !r.attemptIds.includes(a.id) ||
      !finite(a.time) ||
      typeof a.correct !== "boolean" ||
      a.correct !== gradeChoice(a.snapshot, a.response) ||
      !["none", "assisted", "revealed", "unknown"].includes(a.assistance) ||
      !strings(a.eventIds) ||
      !unique(a.eventIds)
    )
      throw new Error("Invalid historical attempt.");
    const events = r.events.filter(
      (e) => e.itemId === q.id && e.time <= a.time && a.eventIds.includes(e.id),
    );
    if (
      events.length !== a.eventIds.length ||
      (a.assistance === "none" && a.eventIds.length) ||
      (a.assistance === "revealed" &&
        !events.some((e) => e.kind === "reveal")) ||
      (a.assistance === "assisted" && !events.length)
    )
      throw new Error("Invalid attempt assistance.");
  }
  for (const r of w.assessmentRuns || []) {
    const attempts = (w.questionAttempts || []).filter((a) =>
      r.attemptIds.includes(a.id),
    );
    if (attempts.length !== r.attemptIds.length)
      throw new Error("Missing attempts.");
    if (
      r.mode === "test" &&
      r.submitted !== undefined &&
      (attempts.length !== r.items.length ||
        !unique(attempts.map((a) => a.snapshot.id)) ||
        r.denominator !== r.items.length ||
        r.score !== attempts.filter((a) => a.correct).length)
    )
      throw new Error("Invalid test result.");
  }
  if (
    (w.assessmentRuns || []).filter(
      (r) => r.mode === "test" && r.submitted === undefined,
    ).length > 1
  )
    throw new Error("Only one active test permitted.");
  for (const m of w.questionMarks || []) {
    fields(m, ["id", "attemptId", "correct", "note", "time"]);
    if (
      !nonempty(m.id) ||
      !w.questionAttempts?.some((a) => a.id === m.attemptId) ||
      typeof m.correct !== "boolean" ||
      !str(m.note) ||
      !finite(m.time)
    )
      throw new Error("Invalid later mark.");
  }
}
