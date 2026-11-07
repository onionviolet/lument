import { id, type Workspace, type ContextItem, type Review } from "./model";
import { schedule } from "./engine";
import { isDataUrl, isRef } from "./media";

export type ChoiceFormat =
  | "single-choice"
  | "multiple-response"
  | "category-sort"
  | "options-table"
  | "build-list"
  | "ordering"
  | "fill-blank"
  | "exact-text"
  | "numeric";
export const CHOICE_FORMATS: ChoiceFormat[] = [
  "single-choice",
  "multiple-response",
  "category-sort",
  "options-table",
  "build-list",
  "ordering",
  "fill-blank",
  "exact-text",
  "numeric",
];
export type ChoiceRule =
  | "exact-set-v1"
  | "exact-table-v1"
  | "exact-sequence-v1"
  | "accepted-text-v1"
  | "exact-text-v1"
  | "numeric-tolerance-v1";
export const ruleFor = (f: ChoiceFormat): ChoiceRule =>
  f === "numeric"
    ? "numeric-tolerance-v1"
    : f === "exact-text"
      ? "exact-text-v1"
    : f === "fill-blank"
      ? "accepted-text-v1"
      : isClassification(f)
        ? "exact-table-v1"
        : f === "build-list" || f === "ordering"
          ? "exact-sequence-v1"
          : "exact-set-v1";
export const isClassification = (f: ChoiceFormat) =>
  f === "options-table" || f === "category-sort";
export const isSequence = (f: ChoiceFormat) =>
  f === "build-list" || f === "ordering";
// Formats whose one option is not a choice: accepted wording, or the unit.
export const isTyped = (f: ChoiceFormat) =>
  f === "fill-blank" || f === "exact-text" || f === "numeric";
// key = [value, tolerance], options = [unit]. Plain decimals only, no thousands marks.
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
export const parseNumber = (x: unknown) =>
  typeof x === "string" && NUMBER.test(x.trim()) ? Number(x.trim()) : undefined;
// A typed answer may repeat the unit ("12 mL"); the unit is stripped before parsing.
export function numericAnswer(q: ChoiceItem, text: string) {
  const unit = optionText(q.options[0]?.text ?? "");
  const t = text.normalize("NFC").trim();
  const bare =
    unit && optionText(t).endsWith(unit)
      ? t.slice(0, t.length - unit.length).trim()
      : t;
  return parseNumber(bare);
}

// Item metadata is additive and optional. An accepted item without `status` reads as
// reviewed. `demand()` ignores it, so promoting or retiring never resets evidence.
export type ItemStatus =
  "draft" | "reviewed" | "verified" | "disputed" | "retired";
export const ITEM_STATUSES: ItemStatus[] = [
  "draft",
  "reviewed",
  "verified",
  "disputed",
  "retired",
];
export type Jurisdiction = "national" | "virginia";
export type ExamTarget = "nremt" | "course-final" | "both";
export const NREMT_DOMAINS = [
  { id: "scene-size-up", label: "Scene Size-Up and Safety", low: 15, high: 19 },
  { id: "primary-assessment", label: "Primary Assessment", low: 39, high: 43 },
  {
    id: "secondary-assessment",
    label: "Secondary Assessment",
    low: 5,
    high: 9,
  },
  {
    id: "treatment-transport",
    label: "Patient Treatment and Transport",
    low: 20,
    high: 24,
  },
  { id: "operations", label: "Operations", low: 10, high: 14 },
] as const;
export type DomainId = (typeof NREMT_DOMAINS)[number]["id"];
export const MENTAL_ACTIONS = [
  "branch selection",
  "next best action",
  "discrimination",
  "trend and reassessment",
  "mechanism to consequence",
  "contraindication or exception",
  "sequence reconstruction",
  "course-final recall",
] as const;
export interface AuthorityRecord {
  id: string;
  kind: "instructor" | "protocol" | "primary-source" | "medical-director";
  title: string;
  date: string;
  note: string;
}
export const RIGHTS = [
  "owned-personal",
  "course-provided",
  "public",
  "third-party",
  "unknown",
] as const;
export interface SourceReview {
  reviewer: string;
  date: string;
  basis: string;
  fingerprint: string;
}
export interface ItemAudit {
  sourceReview?: SourceReview;
  provenance?: {
    origin: string;
    author: string;
    retrieved: string;
    edition: string;
  };
  rights?: (typeof RIGHTS)[number];
  currency?: { basis: string; checked: string };
  accuracy?: "unchecked" | "agrees" | "conflicts";
  conflict?: { summary: string; sources: string[] };
  note?: string;
}
export interface ItemMeta {
  status?: ItemStatus;
  keyOrigin?: "agent" | "learner" | "printed" | "instructor";
  jurisdiction?: Jurisdiction;
  target?: ExamTarget;
  nremtDomain?: DomainId;
  nremtTask?: string;
  pediatric?: boolean;
  aaosChapter?: number;
  aaosPages?: string;
  eduStandard?: string;
  mentalAction?: string;
  authority?: AuthorityRecord[];
  audit?: ItemAudit;
  batchId?: string;
  origin?: { file: string; label: string };
  trainingVariant?: boolean;
  // Learner-reviewed objective links bind to both source revision and question content.
  objectiveLinks?: { sourceId: string; revision: string; objectiveId: string; objectiveText: string; questionFingerprint: string }[];
  // Learner's own mark. Like status it never changes revision, demand or history.
  starred?: boolean;
}
export const statusOf = (q: ChoiceItem): ItemStatus =>
  q.meta?.status ?? "reviewed";
export interface ItemRow {
  id: string;
  text: string;
  rationale: string;
}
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
// A stem shared by several questions. Items with the same case id sit together in a
// run and show the same text above their own question.
export interface ItemCase {
  id: string;
  text: string;
}
// An image for the stem. `src` is a stored-media ref (or a data URL before it is
// stored); alt text is required.
export interface ItemImage {
  src: string;
  alt: string;
}
export interface ChoiceItem {
  id: string;
  revision: number;
  prompt: string;
  format: ChoiceFormat;
  options: ChoiceOption[];
  rows?: ItemRow[];
  key: string[];
  rule: ChoiceRule;
  explanation: string;
  hints: string[];
  source: QuestionSource;
  objectiveId?: string;
  artifactId?: string;
  meta?: ItemMeta;
  case?: ItemCase;
  image?: ItemImage;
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
  // Quiz-runner state. All optional, so earlier runs read unchanged.
  flags?: string[];
  position?: number;
  nav?: "free" | "forward";
  origins?: Record<string, string>;
  profile?: RunProfile;
  // Learner notes and highlighted passages, keyed by item id. Never graded.
  notes?: Record<string, string>;
  highlights?: Record<string, string[]>;
}
export const NOTE_MAX = 4000;
export const HIGHLIGHT_MAX = 500;
export interface RunProfile {
  kind: "domain" | "weak" | "due" | "mock" | "custom" | "missed";
  scored: boolean;
  reviewedFallbacks: number;
  note?: string;
}
export const RUN_FIELDS = [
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
  "flags",
  "position",
  "nav",
  "origins",
  "profile",
  "notes",
  "highlights",
];
export const ITEM_FIELDS = [
  "id",
  "revision",
  "prompt",
  "format",
  "options",
  "rows",
  "key",
  "rule",
  "explanation",
  "hints",
  "source",
  "objectiveId",
  "artifactId",
  "meta",
  "case",
  "image",
];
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
  fields(q, ITEM_FIELDS);
  if (
    !nonempty(q.id) ||
    !Number.isInteger(q.revision) ||
    q.revision < 1 ||
    !nonempty(q.prompt) ||
    !CHOICE_FORMATS.includes(q.format) ||
    q.rule !== ruleFor(q.format)
  )
    throw new Error(
      "Question needs a prompt, a supported format and the matching grading rule.",
    );
  if (
    !Array.isArray(q.options) ||
    q.options.length < (isTyped(q.format) ? 1 : 2) ||
    q.options.length > 30
  )
    throw new Error(
      q.format === "numeric"
        ? "A numeric question has one option: its unit."
        : q.format === "fill-blank"
          ? "Give 1–30 distinct accepted answers."
          : "Use 2–30 distinct options.",
    );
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
  validateKey(q);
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
  if (q.meta !== undefined) validateMeta(q.meta);
  if (q.meta?.keyOrigin === "agent" && statusOf(q) === "reviewed" &&
      q.meta.audit?.sourceReview?.fingerprint !== reviewFingerprint(q))
    throw new Error("Source review is stale. Recheck the changed question and passage.");
  if (q.case !== undefined) {
    fields(q.case, ["id", "text"]);
    if (!nonempty(q.case.id) || !nonempty(q.case.text))
      throw new Error("A case needs a name and shared text.");
  }
  if (q.image !== undefined) {
    fields(q.image, ["src", "alt"]);
    if (
      !nonempty(q.image.alt) ||
      !(
        isRef(q.image.src) ||
        (isDataUrl(q.image.src) &&
          /^data:image\/(png|jpeg|gif|webp);base64,/.test(q.image.src))
      )
    )
      throw new Error(
        "A question image needs stored image media and alt text that describes it.",
      );
  }
  return q;
}
function validateKey(q: ChoiceItem) {
  const bad = (m: string) => {
    throw new Error(m);
  };
  if (isClassification(q.format)) {
    if (
      !Array.isArray(q.rows) ||
      q.rows.length < 2 ||
      q.rows.length > 12 ||
      q.rows.some((r) => {
        fields(r, ["id", "text", "rationale"]);
        return !nonempty(r.id) || !nonempty(r.text) || !str(r.rationale);
      }) ||
      !unique(q.rows.map((r) => r.id))
    )
      bad("An options table needs 2–12 distinct rows with text.");
    if (q.format === "category-sort" && (
      q.options.length > 8 ||
      !unique(q.rows!.map(r => optionText(r.text))) ||
      [...q.options, ...q.rows!].some(x => x.id.includes("=")) ||
      q.rows!.some(r => !r.rationale.trim())
    )) bad("Category sorting needs 2–8 categories, distinct token texts, delimiter-free IDs and a rationale for every token.");
    const rows = q.rows!;
    const pairs = rows.map((r) => {
      const hit = (q.key || []).filter(
        (k) => str(k) && k.startsWith(r.id + "="),
      );
      return hit.length === 1 &&
        q.options.some((o) => r.id + "=" + o.id === hit[0])
        ? hit[0]
        : "";
    });
    if (
      !strings(q.key) ||
      pairs.some((p) => !p) ||
      q.key.length !== rows.length
    )
      bad("Choose exactly one column for every row of the options table.");
    return;
  }
  if (q.rows !== undefined) bad("Only classification formats have rows.");
  if (q.format === "numeric") {
    // key = [value, tolerance (absolute, 0 or more)]; the one option names the unit.
    const [v, t] = [parseNumber(q.key?.[0]), parseNumber(q.key?.[1])];
    if (
      !strings(q.key) ||
      q.key.length !== 2 ||
      v === undefined ||
      t === undefined ||
      t < 0 ||
      q.options.length !== 1
    )
      bad(
        "A numeric key is a value and a tolerance of 0 or more, with one unit option.",
      );
    return;
  }
  if (q.format === "fill-blank" || q.format === "exact-text") {
    // Every accepted answer is keyed; the typed response must match any one of them.
    if (
      !strings(q.key) ||
      q.key.length !== q.options.length ||
      !unique(q.key) ||
      q.key.some((k) => !q.options.some((o) => o.id === k))
    )
      bad("A fill-in-the-blank key lists every accepted answer.");
    return;
  }
  if (
    !strings(q.key) ||
    !q.key.length ||
    !unique(q.key) ||
    q.key.some((k) => !q.options.some((o) => o.id === k))
  )
    bad(
      "Choose a valid key: one option for single choice, one or more otherwise.",
    );
  if (q.format === "single-choice" && q.key.length !== 1)
    bad("Single choice needs exactly one keyed option.");
  if (q.format === "ordering" && q.key.length !== q.options.length)
    bad("An ordering key places every option exactly once.");
  if (
    q.format === "build-list" &&
    (q.key.length < 2 || q.key.length >= q.options.length)
  )
    bad(
      "A build list keys an ordered subset and leaves at least one distractor.",
    );
}
const META_KEYS = [
  "status",
  "keyOrigin",
  "jurisdiction",
  "target",
  "nremtDomain",
  "nremtTask",
  "pediatric",
  "aaosChapter",
  "aaosPages",
  "eduStandard",
  "mentalAction",
  "authority",
  "audit",
  "batchId",
  "origin",
  "trainingVariant",
  "objectiveLinks",
  "starred",
];
export function validateMeta(m: unknown): ItemMeta {
  const v = m as ItemMeta;
  fields(v, META_KEYS);
  const opt = (x: any, ok: (y: any) => boolean) => x === undefined || ok(x);
  if (
    !opt(v.status, (x) => ITEM_STATUSES.includes(x)) ||
    !opt(v.keyOrigin, (x) =>
      ["agent", "learner", "printed", "instructor"].includes(x),
    ) ||
    !opt(v.jurisdiction, (x) => ["national", "virginia"].includes(x)) ||
    !opt(v.target, (x) => ["nremt", "course-final", "both"].includes(x)) ||
    !opt(v.nremtDomain, (x) => NREMT_DOMAINS.some((d) => d.id === x)) ||
    !opt(v.nremtTask, str) ||
    !opt(v.pediatric, (x) => typeof x === "boolean") ||
    !opt(v.aaosChapter, (x) => Number.isInteger(x) && x >= 1 && x <= 99) ||
    !opt(v.aaosPages, str) ||
    !opt(v.eduStandard, str) ||
    !opt(v.mentalAction, str) ||
    !opt(v.batchId, nonempty) ||
    !opt(v.trainingVariant, (x) => typeof x === "boolean") ||
    !opt(v.starred, (x) => typeof x === "boolean") ||
    !opt(v.origin, (x) => {
      fields(x, ["file", "label"]);
      return str(x.file) && str(x.label);
    })
  )
    throw new Error("Invalid item metadata.");
  if (v.objectiveLinks !== undefined) {
    if (!Array.isArray(v.objectiveLinks) || v.objectiveLinks.length > 100)
      throw new Error("Invalid objective links.");
    for (const link of v.objectiveLinks) {
      fields(link, ["sourceId", "revision", "objectiveId", "objectiveText", "questionFingerprint"]);
      if (![link.sourceId, link.revision, link.objectiveId, link.objectiveText, link.questionFingerprint].every(nonempty))
        throw new Error("Objective links require a source revision, objective and question fingerprint.");
    }
    if (!unique(v.objectiveLinks.map((link) => JSON.stringify([link.sourceId, link.objectiveId]))))
      throw new Error("Duplicate objective links.");
  }
  if (v.authority !== undefined) {
    if (!Array.isArray(v.authority) || !unique(v.authority.map((a) => a?.id)))
      throw new Error("Invalid authority records.");
    for (const a of v.authority) {
      fields(a, ["id", "kind", "title", "date", "note"]);
      if (
        !nonempty(a.id) ||
        ![
          "instructor",
          "protocol",
          "primary-source",
          "medical-director",
        ].includes(a.kind) ||
        !nonempty(a.title) ||
        !str(a.date) ||
        !str(a.note)
      )
        throw new Error("Invalid authority record.");
    }
  }
  if (v.audit !== undefined) {
    const a = v.audit;
    fields(a, [
      "sourceReview",
      "provenance",
      "rights",
      "currency",
      "accuracy",
      "conflict",
      "note",
    ]);
    if (a.sourceReview !== undefined) {
      fields(a.sourceReview, ["reviewer", "date", "basis", "fingerprint"]);
      if (![a.sourceReview.reviewer, a.sourceReview.basis, a.sourceReview.fingerprint].every(nonempty) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(a.sourceReview.date))
        throw new Error("Source review needs a reviewer, date, basis and bound fingerprint.");
    }
    if (a.provenance !== undefined) {
      fields(a.provenance, ["origin", "author", "retrieved", "edition"]);
      if (!Object.values(a.provenance).every(str))
        throw new Error("Invalid provenance audit.");
    }
    if (a.currency !== undefined) {
      fields(a.currency, ["basis", "checked"]);
      if (!str(a.currency.basis) || !str(a.currency.checked))
        throw new Error("Invalid currency audit.");
    }
    if (a.conflict !== undefined) {
      fields(a.conflict, ["summary", "sources"]);
      if (!str(a.conflict.summary) || !strings(a.conflict.sources))
        throw new Error("Invalid conflict audit.");
    }
    if (
      !opt(a.rights, (x) => (RIGHTS as readonly string[]).includes(x)) ||
      !opt(a.accuracy, (x) =>
        ["unchecked", "agrees", "conflicts"].includes(x),
      ) ||
      !opt(a.note, str)
    )
      throw new Error("Invalid audit field.");
  }
  const status = v.status ?? "reviewed";
  if (status === "verified" && !v.authority?.length)
    throw new Error("Verified needs an attached authority record.");
  if (
    status === "verified" &&
    v.jurisdiction === "virginia" &&
    !v.authority!.some((a) => /^\d{4}-\d{2}-\d{2}/.test(a.date))
  )
    throw new Error("A verified Virginia item needs a dated Virginia record.");
  if (
    (status === "reviewed" || status === "verified") &&
    v.keyOrigin === "agent" &&
    (status === "verified" || !v.audit?.sourceReview || v.audit.accuracy !== "agrees")
  )
    throw new Error(
      "An agent-written key needs a recorded source review or learner confirmation before review. Verified requires learner confirmation.",
    );
  return v;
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
  const base = [
    q.prompt,
    q.format,
    q.rule,
    q.options
      .map((o) => [o.id, o.text])
      .sort((a, b) => a[0].localeCompare(b[0])),
    // Numeric keys are [value, tolerance]; their order carries meaning.
    isSequence(q.format) || q.format === "numeric" ? q.key : [...q.key].sort(),
  ];
  // Rows enter the demand only for tables, and a shared stem or image only when set,
  // so earlier items keep their exact value. Learner state (meta) never enters.
  const parts = q.rows
    ? [
        ...base,
        q.rows
          .map((r) => [r.id, r.text])
          .sort((a, b) => a[0].localeCompare(b[0])),
      ]
    : base;
  const extra = {
    ...(q.case ? { case: q.case.text } : {}),
    ...(q.image ? { image: q.image.src } : {}),
  };
  return JSON.stringify(Object.keys(extra).length ? [...parts, extra] : parts);
}
// Review evidence binds content as well as the scored demand. Metadata remains outside it.
export function reviewFingerprint(q: ChoiceItem) {
  return JSON.stringify([demand(q), q.source, q.explanation,
    q.options.map(o => [o.id, o.rationale]), q.rows?.map(r => [r.id, r.rationale])]);
}
// Called only after the reviewer has checked the source. This records evidence;
// it does not perform semantic validation or impersonate learner confirmation.
export function recordSourceReview(q: ChoiceItem, reviewer: string, date: string, basis: string): ChoiceItem {
  const next: ChoiceItem = {...q, meta: {...q.meta, status: "reviewed", audit: {...q.meta?.audit,
    accuracy: "agrees", sourceReview: {reviewer, date, basis, fingerprint: reviewFingerprint(q)}}}};
  validateItem(next);
  return next;
}
export function saveCollection(w: Workspace, c: QuestionCollection): Workspace {
  if (activeTest(w))
    throw new Error("Submit the active test before editing questions.");
  if (Array.isArray(c?.items)) {
    if (c.items.some((q) => statusOf(q) === "draft"))
      throw new Error(
        "Check the key of each draft question against its passage and mark it reviewed before saving.",
      );
  }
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
          (JSON.stringify({
            ...q,
            revision: prior.revision,
            meta: undefined,
          }) !== JSON.stringify({ ...prior, meta: undefined })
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
export function blankFor(
  format: ChoiceFormat,
  source: QuestionSource,
): ChoiceItem {
  const q = { ...newItem(source), format, rule: ruleFor(format) };
  if (isClassification(format))
    q.rows = [
      { id: id(), text: "", rationale: "" },
      { id: id(), text: "", rationale: "" },
    ];
  if (format === "fill-blank" || format === "exact-text")
    q.options = [{ id: id(), text: "", rationale: "" }];
  if (isSequence(format))
    q.options = [...q.options, { id: id(), text: "", rationale: "" }];
  return q;
}
export function gradeChoice(q: ChoiceItem, response: string[]) {
  validateItem(q);
  if (isClassification(q.format)) {
    const valid = new Set(
      (q.rows || []).flatMap((r) => q.options.map((o) => r.id + "=" + o.id)),
    );
    if (!strings(response)) throw new Error("Response must be a list of placements.");
    const rowsUsed = response.map((k) => k.split("=")[0]);
    if (
      !strings(response) ||
      !unique(response) ||
      response.some((k) => !valid.has(k)) ||
      !unique(rowsUsed)
    )
      throw new Error("Response contains invalid or repeated table cells.");
    return (
      response.length === q.key.length &&
      response.every((k) => q.key.includes(k))
    );
  }
  if (q.format === "numeric") {
    if (!strings(response) || response.length > 1)
      throw new Error("A numeric response is one piece of text.");
    // Partial typing like "-" or "1." is simply not correct yet.
    const x = response.length ? numericAnswer(q, response[0]) : undefined;
    const [v, t] = q.key.map(Number);
    return (
      x !== undefined && Math.abs(x - v) <= t + 1e-9 * Math.max(1, Math.abs(v))
    );
  }
  if (q.format === "fill-blank" || q.format === "exact-text") {
    if (!strings(response) || response.length > 1)
      throw new Error("A fill-in-the-blank response is one piece of text.");
    return (
      response.length === 1 &&
      !!response[0].trim() &&
      q.options.some((o) => q.format === "exact-text"
        ? o.text.replace(/\r\n/g, "\n") === response[0].replace(/\r\n/g, "\n")
        : optionText(o.text) === optionText(response[0]))
    );
  }
  if (
    !strings(response) ||
    !unique(response) ||
    response.some((k) => !q.options.some((o) => o.id === k))
  )
    throw new Error("Response contains invalid or repeated option IDs.");
  if (isSequence(q.format))
    return (
      response.length === q.key.length &&
      response.every((k, i) => k === q.key[i])
    );
  return (
    response.length === q.key.length && response.every((k) => q.key.includes(k))
  );
}
// Multiple response on the NREMT is always 2 of 5 or 3 of 6, with three wrong.
export const mrShapeOk = (q: ChoiceItem) =>
  q.format !== "multiple-response" ||
  (q.options.length === 5 && q.key.length === 2) ||
  (q.options.length === 6 && q.key.length === 3);
// Only reviewed and verified items run. Missing status is a legacy reviewed item.
export const runnable = (q: ChoiceItem) =>
  statusOf(q) === "reviewed" || statusOf(q) === "verified";
export const activeTest = (w: Workspace) =>
  w.assessmentRuns?.find((r) => r.mode === "test" && r.submitted === undefined);
export type RunExtras = Partial<
  Pick<AssessmentRun, "nav" | "origins" | "profile">
>;
// Items that share a case id stay together, in `order`, where the first of them sits.
export function keepCaseItems(
  items: ChoiceItem[],
  order: ChoiceItem[] = items,
) {
  const at = (q: ChoiceItem) => order.findIndex((x) => x.id === q.id);
  const groups = new Map<string, ChoiceItem[]>();
  for (const q of items)
    if (q.case) groups.set(q.case.id, [...(groups.get(q.case.id) || []), q]);
  const done = new Set<string>();
  return items.flatMap((q) => {
    if (!q.case) return [q];
    if (done.has(q.case.id)) return [];
    done.add(q.case.id);
    return groups.get(q.case.id)!.sort((a, b) => at(a) - at(b));
  });
}
export function startRun(
  w: Workspace,
  c: QuestionCollection,
  mode: AssessmentRun["mode"],
  items: ChoiceItem[],
  timer = 0,
  time = Date.now(),
  extras: RunExtras = {},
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
  const blocked = items.find((q) => !runnable(q));
  if (blocked)
    throw new Error(
      "Draft, disputed and retired questions cannot be practiced or scored.",
    );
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
    ...extras,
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
        ? isClassification(q.format)
          ? (q.rows || []).map(row => row.text + ": " + row.rationale).join("\n")
          : q.options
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
// A definition is assistance. Reuse the existing feedback disclosure event so old
// backups remain readable and independent retrieval is not credited.
export function discloseDefinition(w: Workspace, runId: string, itemId: string, term: string): Workspace {
  const next = disclose(w, runId, itemId, "feedback");
  const r = runFor(next, runId);
  return replaceRun(next, { ...r, events: r.events.map((e, i) =>
    i === r.events.length - 1 ? { ...e, text: `Definition opened: ${term}` } : e) });
}
// Position, flags and similar quiz-runner state; never touches responses or grading.
export function setRunProgress(
  w: Workspace,
  runId: string,
  patch: { position?: number; flags?: string[] },
): Workspace {
  const r = runFor(w, runId);
  if (r.submitted !== undefined) return w;
  const flags = patch.flags ?? r.flags;
  if (flags && !flags.every((f) => r.items.some((q) => q.id === f)))
    throw new Error("Flag outside run.");
  const position = patch.position ?? r.position;
  if (
    position !== undefined &&
    (!Number.isInteger(position) || position < 0 || position >= r.items.length)
  )
    throw new Error("Position outside run.");
  return replaceRun(w, {
    ...r,
    ...(flags ? { flags: [...new Set(flags)] } : {}),
    ...(position === undefined ? {} : { position }),
  });
}
// Notes and highlights stay editable after submit so the answer review can use them.
// They never touch responses, items or grading.
export function setRunNote(
  w: Workspace,
  runId: string,
  itemId: string,
  patch: { note?: string; highlights?: string[] },
): Workspace {
  const r = runFor(w, runId);
  if (!r.items.some((q) => q.id === itemId))
    throw new Error("Note outside run.");
  const keep = <T>(
    m: Record<string, T> | undefined,
    v: T | undefined,
    empty: boolean,
  ) => {
    const next = { ...m };
    if (empty) delete next[itemId];
    else if (v !== undefined) next[itemId] = v;
    return Object.keys(next).length ? next : undefined;
  };
  const note = patch.note?.slice(0, NOTE_MAX);
  const marks = patch.highlights
    ?.map((t) => t.replace(/\s+/g, " ").trim().slice(0, HIGHLIGHT_MAX))
    .filter(Boolean);
  const next = { ...r };
  if (note !== undefined) {
    const notes = keep(r.notes, note, !note.trim());
    if (notes) next.notes = notes;
    else delete next.notes;
  }
  if (marks !== undefined) {
    const highlights = keep(r.highlights, [...new Set(marks)], !marks.length);
    if (highlights) next.highlights = highlights;
    else delete next.highlights;
  }
  return replaceRun(w, next);
}
// The learner promotes. Content, citation and key are untouched, so evidence stays.
export function setItemMeta(
  w: Workspace,
  itemId: string,
  patch: Partial<ItemMeta>,
  replace = false,
): Workspace {
  const c = (w.questionCollections || []).find((c) =>
    c.items.some((q) => q.id === itemId),
  );
  if (!c) throw new Error("Question unavailable.");
  const items = c.items.map((q) => {
    if (q.id !== itemId) return q;
    const meta = replace ? { ...patch } : { ...q.meta, ...patch };
    for (const k of Object.keys(meta) as (keyof ItemMeta)[])
      if (meta[k] === undefined) delete meta[k];
    validateMeta(meta);
    const next = { ...q, meta };
    // A runnable status must pass the same stale-review check as a save.
    if (meta.status === "reviewed" || meta.status === "verified") validateItem(next);
    return next;
  });
  return {
    ...w,
    questionCollections: (w.questionCollections || []).map((x) =>
      x.id === c.id ? { ...c, items, updated: Date.now() } : x,
    ),
  };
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
// Generated items are always drafts with an agent-written key. Anything the model
// says about status, authority or audit is dropped: only the learner promotes.
const GENERATED_HINTS = [
  "nremtDomain",
  "aaosChapter",
  "aaosPages",
  "mentalAction",
  "pediatric",
  "jurisdiction",
  "target",
];
export function generatedMeta(hint: unknown, batchId: string): ItemMeta {
  const meta: Record<string, unknown> = {
    status: "draft",
    keyOrigin: "agent",
    batchId,
  };
  if (obj(hint))
    for (const k of GENERATED_HINTS)
      if ((hint as any)[k] !== undefined) meta[k] = (hint as any)[k];
  try {
    return validateMeta(meta);
  } catch {
    return { status: "draft", keyOrigin: "agent", batchId } as ItemMeta;
  }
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
      "rows",
      "key",
      "rule",
      "explanation",
      "hints",
      "sourceId",
      "meta",
    ]);
    if (!["single-choice", "multiple-response", "category-sort", "options-table", "build-list", "exact-text"].includes(q.format))
      throw new Error("Unsupported generated question format.");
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
      ...(q.rows === undefined ? {} : { rows: q.rows }),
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
      meta: generatedMeta(q.meta, artifactId),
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
      fields(q, ITEM_FIELDS);
      if (q.meta !== undefined) fields(q.meta, META_KEYS);
      if (
        !nonempty(q.id) ||
        !Number.isInteger(q.revision) ||
        !str(q.prompt) ||
        !str(q.explanation) ||
        !strings(q.key) ||
        !CHOICE_FORMATS.includes(q.format) ||
        q.rule !== ruleFor(q.format) ||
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
    fields(r, RUN_FIELDS);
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
    if (
      (r.flags !== undefined &&
        (!strings(r.flags) ||
          r.flags.some((f) => !r.items.some((q) => q.id === f)))) ||
      (r.position !== undefined &&
        (!Number.isInteger(r.position) ||
          r.position < 0 ||
          r.position >= r.items.length)) ||
      (r.nav !== undefined && !["free", "forward"].includes(r.nav)) ||
      (r.origins !== undefined &&
        (!obj(r.origins) ||
          !Object.entries(r.origins).every(
            ([k, v]) => str(v) && r.items.some((q) => q.id === k),
          )))
    )
      throw new Error("Invalid quiz progress.");
    if (
      (r.notes !== undefined &&
        (!obj(r.notes) ||
          !Object.entries(r.notes).every(
            ([k, v]) =>
              str(v) && v.length <= NOTE_MAX && r.items.some((q) => q.id === k),
          ))) ||
      (r.highlights !== undefined &&
        (!obj(r.highlights) ||
          !Object.entries(r.highlights).every(
            ([k, v]) =>
              strings(v) &&
              v.every((t) => !!t.trim() && t.length <= HIGHLIGHT_MAX) &&
              r.items.some((q) => q.id === k),
          )))
    )
      throw new Error("Invalid notes or highlights.");
    if (r.profile !== undefined) {
      fields(r.profile, ["kind", "scored", "reviewedFallbacks", "note"]);
      if (
        !["domain", "weak", "due", "mock", "custom", "missed"].includes(
          r.profile.kind,
        ) ||
        typeof r.profile.scored !== "boolean" ||
        !Number.isInteger(r.profile.reviewedFallbacks) ||
        (r.profile.note !== undefined && !str(r.profile.note))
      )
        throw new Error("Invalid run profile.");
    }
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
