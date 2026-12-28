// Shared guide layer (docs/STUDY-GUIDES-AND-EXAM-REHEARSAL.md, GL1-GL5 and a
// minimal GL6 diff). A study guide is a study sheet kept with every revision it
// was imported as. Attempts pin the revision they were made on and name where
// their mark came from. Course policy keeps collected work unsolved and locks a
// course's guides during an exam window. Pure functions over the Workspace; the
// UI is StudyGuides.tsx.
import type { ChoiceFormat, ChoiceItem, ChoiceRule } from "./assessment";
import { FORMATS, sameText, typedNumber } from "./formats";
import { id, type Source, type Workspace } from "./model";
import { polynomialCoefficients } from "./polynomial";
import { profileWindows } from "./exam-profile";
import {
  checkTranslation,
  firstDifference,
  isSheetV2,
  outputHash,
  outputMatches,
  traceCellMatches,
  translationHash,
  validateStudySheet,
  type CheckSpec,
  type CodeListing,
  type FillTable,
  type LineDifference,
  type ModelAnswer,
  type PatternTable,
  type PredictOutput,
  type Reading,
  type SheetQuestion,
  type StudySheet,
  type TranslationBox,
  NOT_WRITTEN,
} from "./study-sheet";

export interface GuideRevision {
  /** Content hash of the sheet, so the same file imports once. */
  id: string;
  imported: number;
  sheet: StudySheet;
}
export interface StudyGuide {
  /** The sheet's own id. */
  id: string;
  title: string;
  courseId?: string;
  /** The original review kept as a local Lumen source (GL1). */
  sourceId?: string;
  revisions: GuideRevision[];
  current: string;
  created: number;
  updated: number;
}
/** Where a mark came from. An AI proposal is never a mark: its `correct` stays null. */
export type MarkSource = "computed-key" | "printed-key" | "self" | "ai-proposal";
export interface GuideAttempt {
  id: string;
  guideId: string;
  revisionId: string;
  itemId: string;
  surface: "guide" | "rehearsal";
  mode: "read" | "practice" | "timed";
  part: "check" | "table" | "self";
  /** The answer-format rule that graded it, for computed and printed keys. */
  rule?: ChoiceRule | "fill-table-v1" | "trace-table-v1" | "predict-output-v1";
  response: string[];
  correct: boolean | null;
  mark: MarkSource;
  /** Proposed AI feedback, shown as a proposal only. */
  proposal?: string;
  /** Reading chosen when the item was disputed and later resolved. */
  reading?: number;
  /** False while an item is disputed or collected: kept out of scheduling and scoring. */
  scored: boolean;
  /** The worked steps were showing before this attempt. */
  assisted: boolean;
  time: number;
}
/** Per-guide reader state. Keys are `${revisionId}/${itemId}`; it holds no score. */
export interface GuideProgress {
  id: string;
  tryFirst: boolean;
  revealed: Record<string, number>;
  resolved: Record<string, number>;
  widgets: Record<string, string[]>;
  updated: number;
}
export interface ExamWindow {
  id: string;
  label: string;
  start: number;
  end: number;
}
/** Set by the learner per course (or per guide without a course). */
export interface CoursePolicy {
  /** A course id, or `guide:<guide id>` for a guide with no course. */
  id: string;
  aiHelp: "unset" | "allowed" | "not-allowed";
  /** `${guideId}/${itemId}` of items the learner marked as collected or graded work. */
  collected: string[];
  examWindows: ExamWindow[];
  updated: number;
}

export const itemKey = (revisionId: string, itemId: string) => `${revisionId}/${itemId}`;
export const policyId = (g: Pick<StudyGuide, "id" | "courseId">) => g.courseId || "guide:" + g.id;
export const currentRevision = (g: StudyGuide) => g.revisions.find((r) => r.id === g.current)!;
export const policyFor = (w: Workspace, g: StudyGuide): CoursePolicy =>
  w.coursePolicies?.find((p) => p.id === policyId(g)) ?? { id: policyId(g), aiHelp: "unset", collected: [], examWindows: [], updated: 0 };
export const progressFor = (w: Workspace, g: StudyGuide): GuideProgress =>
  w.guideProgress?.find((p) => p.id === g.id) ?? { id: g.id, tryFirst: false, revealed: {}, resolved: {}, widgets: {}, updated: 0 };

// FNV-1a plus length, like the Itembank source hash: stable and synchronous.
export function contentHash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0") + "-" + text.length.toString(16);
}

// ---------- validation the studio core cannot do (it does not import the app) ----------
const allChecks = (q: SheetQuestion): CheckSpec[] => [q.check, ...(q.readings ?? []).map((r) => r.check)].filter((c): c is CheckSpec => !!c);
/** Sheet problems plus app-side key checks: every expression key must parse as a polynomial. */
export function guideSheetProblems(sheet: unknown): string[] {
  const errs = validateStudySheet(sheet);
  if (errs.length) return errs;
  for (const q of (sheet as StudySheet).questions)
    for (const c of allChecks(q))
      if (c.kind === "expression" && !polynomialCoefficients(c.answer)) errs.push(`${q.id}: expression key ${c.answer} is not a polynomial Lumen can check`);
  return errs;
}

// ---------- GL1, GL2: import ----------
export interface ItemDiff {
  added: string[];
  changed: string[];
  removed: string[];
}
export function diffSheets(before: StudySheet, after: StudySheet): ItemDiff {
  const a = new Map(before.questions.map((q) => [q.id, JSON.stringify(q)]));
  const b = new Map(after.questions.map((q) => [q.id, JSON.stringify(q)]));
  return {
    added: [...b.keys()].filter((k) => !a.has(k)),
    changed: [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k)),
    removed: [...a.keys()].filter((k) => !b.has(k)),
  };
}
export type RevisionMark = "new" | "changed";
export interface RevisionMarks {
  marks: Map<string, RevisionMark>;
  removed: { id: string; title: string }[];
}
/** A short readable title for a block: its id and the start of its prompt, markup stripped. */
export function blockTitle(q: SheetQuestion): string {
  const text = q.prompt.replace(/<[^>]*>/g, "").replace(/[*_`$\\]/g, "").replace(/\s+/g, " ").trim();
  return text ? `${q.id}: ${text.length > 60 ? text.slice(0, 57).trimEnd() + "..." : text}` : q.id;
}
/** New and changed marks for the current revision, and removed blocks by title. Empty on a first revision. */
export function revisionMarks(previous: StudySheet | undefined, current: StudySheet): RevisionMarks {
  const marks = new Map<string, RevisionMark>();
  if (!previous) return { marks, removed: [] };
  const d = diffSheets(previous, current);
  d.added.forEach((id) => marks.set(id, "new"));
  d.changed.forEach((id) => marks.set(id, "changed"));
  const before = new Map(previous.questions.map((q) => [q.id, q]));
  return { marks, removed: d.removed.map((id) => ({ id, title: blockTitle(before.get(id)!) })) };
}
export interface GuideImport {
  workspace: Workspace;
  status: "added" | "revised" | "unchanged";
  guideId: string;
  diff?: ItemDiff;
}
/**
 * Adds a guide, or a new revision of one with the same sheet id. The same sheet
 * twice changes nothing. An original review file, when given, is kept as a local
 * source whose revisions follow the same rule.
 */
export function importGuide(
  w: Workspace,
  sheet: StudySheet,
  { now = Date.now(), courseId, review, readingId }: { now?: number; courseId?: string; review?: { name: string; text: string }; /** The reading in the library it was made from. */ readingId?: string } = {},
): GuideImport {
  const errs = guideSheetProblems(sheet);
  if (errs.length) throw new Error("Not a valid study guide: " + errs.slice(0, 4).join("; "));
  const hash = contentHash(JSON.stringify(sheet));
  const guides = w.guides || [];
  const old = guides.find((g) => g.id === sheet.id);
  let sources = w.sources;
  let sourceId = old?.sourceId ?? (w.sources.some((s) => s.id === readingId) ? readingId : undefined);
  if (review) {
    sourceId = "guide-review:" + sheet.id;
    const rid = contentHash(review.text);
    const have = sources.find((s) => s.id === sourceId);
    const revision = { id: rid, text: review.text, original: review.text, name: review.name, modified: now, created: now };
    if (!have) {
      const src: Source = {
        id: sourceId,
        title: sheet.source.label,
        location: review.name,
        author: sheet.source.author ?? "",
        kind: "Review",
        revisions: [revision],
        current: rid,
        missing: false,
      };
      sources = [...sources, src];
    } else if (!have.revisions.some((r) => r.id === rid))
      sources = sources.map((s) => (s === have ? { ...s, revisions: [...s.revisions, revision], current: rid } : s));
  }
  const withSources = (x: Workspace) => (sources === w.sources ? x : { ...x, sources });
  if (old?.revisions.some((r) => r.id === hash)) {
    const g = old.sourceId === sourceId ? old : { ...old, sourceId };
    return { workspace: withSources(g === old ? w : { ...w, guides: guides.map((x) => (x === old ? g : x)) }), status: "unchanged", guideId: old.id };
  }
  const revision: GuideRevision = { id: hash, imported: now, sheet };
  if (old) {
    const diff = diffSheets(currentRevision(old).sheet, sheet);
    const g: StudyGuide = { ...old, title: sheet.title, revisions: [...old.revisions, revision], current: hash, updated: now, ...(sourceId ? { sourceId } : {}) };
    return { workspace: withSources({ ...w, guides: guides.map((x) => (x === old ? g : x)) }), status: "revised", guideId: g.id, diff };
  }
  const g: StudyGuide = {
    id: sheet.id,
    title: sheet.title,
    ...(courseId ? { courseId } : {}),
    ...(sourceId ? { sourceId } : {}),
    revisions: [revision],
    current: hash,
    created: now,
    updated: now,
  };
  return { workspace: withSources({ ...w, guides: [...guides, g] }), status: "added", guideId: g.id };
}

/** Finish a file import against the library at commit time, after any intervening Undo. */
export function finishGuideImport(
  changeLatest: (apply: (current: Workspace) => Workspace) => number | undefined,
  seen: Workspace,
  sheet: StudySheet,
  options: NonNullable<Parameters<typeof importGuide>[2]>,
): { guideId: string; text: string } {
  let outcome: { guideId: string; text: string; changed: boolean } | undefined;
  const step = changeLatest((current) => {
    if (options.courseId && !current.courses.some((course) => course.id === options.courseId)) {
      throw new Error("Guide not imported. The selected course is gone. Choose a course, then pick the file again.");
    }
    const result = importGuide(current, sheet, options);
    const guideIn = (w: Workspace) => w.guides?.find((guide) => guide.id === sheet.id);
    const reviewIn = (w: Workspace) => w.sources.find((source) => source.id === "guide-review:" + sheet.id);
    // Going back to a version that was already there, as Undo does, is no reason to refuse. A version nobody had seen is.
    const unseen = (now: string | undefined, then?: { revisions: { id: string }[] }) => !!now && !then?.revisions.some((r) => r.id === now);
    const review = options.review && reviewIn(current)?.current;
    if ((result.status === "revised" && unseen(guideIn(current)?.current, guideIn(seen))) ||
        (review && review !== reviewIn(result.workspace)?.current && unseen(review, reviewIn(seen)))) {
      throw new Error("Guide not imported. The guide or its original review changed while the file was being read. Check the guide, then pick the file again.");
    }
    const changed = result.workspace !== current;
    const text = guideImportMessage(current, result, sheet.title, options.courseId);
    outcome = { guideId: result.guideId, text, changed };
    return result.workspace;
  });
  if (!outcome || (outcome.changed && step === undefined)) {
    throw new Error("Guide not imported. The library couldn't take it. Check that it says Saved, then pick the file again.");
  }
  return outcome;
}

/**
 * Moves a guide to another course, or to none. Only `courseId` changes: attempts and progress
 * are keyed by the guide, so they stay. The guide's collected-work marks live in its course's
 * policy, so they travel with it; a move never makes graded work solvable. Exam windows and AI
 * rules belong to the course and are not copied. Moving a locked guide, or to a course that is
 * not in the workspace, changes nothing.
 */
export function moveGuideToCourse(w: Workspace, guideId: string, courseId: string | undefined, now = Date.now()): Workspace {
  const g = w.guides?.find((x) => x.id === guideId);
  if (!g || (g.courseId || "") === (courseId || "")) return w;
  if (courseId && !w.courses.some((c) => c.id === courseId)) return w;
  if (guideLock(w, g, now)) return w;
  const moved: StudyGuide = { ...g, updated: now };
  if (courseId) moved.courseId = courseId;
  else delete moved.courseId;
  let next: Workspace = { ...w, guides: w.guides!.map((x) => (x === g ? moved : x)) };
  const from = policyId(g), to = policyId(moved);
  const mine = (policyFor(w, g).collected || []).filter((k) => k.startsWith(g.id + "/"));
  if (mine.length && from !== to) {
    const old = policyFor(w, g);
    next = savePolicy(next, { ...old, collected: old.collected.filter((k) => !mine.includes(k)) }, now);
    const dest = policyFor(next, moved);
    next = savePolicy(next, { ...dest, collected: [...new Set([...dest.collected, ...mine])] }, now);
  }
  return next;
}

/** What the learner is told after importing: honest when the sheet is already here in another course. */
export function guideImportMessage(w: Workspace, result: GuideImport, title: string, requestedCourseId?: string): string {
  const g = result.workspace.guides?.find((x) => x.id === result.guideId);
  const have = g?.courseId && w.courses.some((c) => c.id === g.courseId) ? g.courseId : undefined;
  const where = (id?: string) => (id ? `"${w.courses.find((c) => c.id === id)?.title ?? "its course"}"` : "no course");
  const elsewhere = result.status !== "added" && (requestedCourseId || "") !== (have || "");
  const pointer = elsewhere ? ` It stays in ${where(have)}; importing does not move it. Use the Course control on the guide page to move it to ${where(requestedCourseId)}.` : "";
  if (result.status === "added") return `Imported "${title}".`;
  if (result.status === "unchanged" && result.workspace !== w)
    return `Updated the original review for "${title}". The guide content is unchanged.${pointer}`;
  if (result.status === "unchanged")
    return elsewhere ? `"${title}" is already imported with this exact content.${pointer}` : `"${title}" is already here with this exact content. Nothing was added.`;
  const d = result.diff!;
  return `New revision of "${title}": ${d.added.length} added, ${d.changed.length} changed, ${d.removed.length} removed. Earlier attempts stay with their revision.${pointer}`;
}

// ---------- GL4, GL5: what an item may show ----------
export type ItemStatus = "collected" | "disputed" | "draft" | "ready";
export interface ItemView {
  item: SheetQuestion;
  key: string;
  status: ItemStatus;
  collected: boolean;
  disputed: boolean;
  /** Present only when the learner may check an answer. */
  check?: CheckSpec;
  table?: FillTable;
  patternTable?: PatternTable;
  modelAnswer?: ModelAnswer;
  translation?: TranslationBox;
  code?: CodeListing;
  predict?: PredictOutput;
  steps: string[];
  teach: string;
  readings: Reading[];
  reading?: number;
}
export function itemView(g: StudyGuide, revisionId: string, item: SheetQuestion, policy: CoursePolicy, progress: GuideProgress): ItemView {
  const key = itemKey(revisionId, item.id);
  const collected = item.collected === true || policy.collected.includes(`${g.id}/${item.id}`);
  if (collected)
    // Never solved, keyed or checked, whatever the sheet carries.
    return { item, key, status: "collected", collected, disputed: false, steps: [], teach: "", readings: [] };
  const readings = item.readings ?? [];
  const reading = progress.resolved[key];
  const multi = readings.length >= 2;
  const disputed = multi && (reading === undefined || !readings[reading]);
  const check = multi ? (disputed ? undefined : readings[reading].check) : item.check;
  const v2 = isSheetV2(currentOrAny(g, revisionId).sheet);
  return {
    item,
    key,
    status: disputed ? "disputed" : v2 && item.ref ? "ready" : "draft",
    collected,
    disputed,
    check,
    table: item.table,
    patternTable: item.patternTable,
    modelAnswer: item.modelAnswer,
    translation: item.translation,
    code: item.code,
    predict: item.predict,
    // A guide made from plain text can have questions nobody wrote steps for.
    steps: item.steps.filter((s) => s !== NOT_WRITTEN),
    teach: item.teach === NOT_WRITTEN ? "" : item.teach,
    readings,
    ...(disputed ? {} : multi ? { reading } : {}),
  };
}
const currentOrAny = (g: StudyGuide, revisionId: string) => g.revisions.find((r) => r.id === revisionId) ?? currentRevision(g);

/** The exam window that locks the course now, if any. Windows are [start, end). */
export const examLock = (policy: CoursePolicy, now: number) => policy.examWindows.find((x) => x.start <= now && now < x.end);
/** The window that locks this guide now: the course policy's own windows, then any saved exam
 *  profile for the course (XR6). */
export const guideLock = (w: Workspace, g: StudyGuide, now: number): ExamWindow | undefined =>
  examLock(policyFor(w, g), now) ?? profileWindows(w, g.courseId).find((x) => x.start <= now && now < x.end);

// ---------- SG3: checks through the existing answer formats ----------
const item = (format: ChoiceFormat, key: string[], options: string[]): ChoiceItem =>
  ({ format, key, rule: FORMATS[format].rule, options: options.map((text, i) => ({ id: "o" + i, text, rationale: "" })) }) as unknown as ChoiceItem;
export function gradeCheck(c: CheckSpec, text: string): { correct: boolean; rule: ChoiceRule } {
  if (c.kind === "numeric") {
    const q = item("numeric", [String(c.answer), String(c.tolerance ?? 0)], [c.unit ?? ""]);
    return { correct: FORMATS.numeric.grade(q, [text]), rule: q.rule };
  }
  if (c.kind === "expression") {
    const q = item("polynomial", [], [c.answer]);
    return { correct: !!text.trim() && FORMATS.polynomial.grade(q, [text]), rule: q.rule };
  }
  const q = item("fill-blank", [], c.accepted);
  return { correct: FORMATS["fill-blank"].grade(q, [text]), rule: q.rule };
}
export const checkHint = (c: CheckSpec) =>
  c.kind === "numeric"
    ? `A number${c.unit ? " in " + c.unit : ""}. Plain digits, no thousands commas.`
    : c.kind === "expression"
      ? "A polynomial in x with integer coefficients. Use ^ for powers, like x^2 - 3x + 1."
      : "A short answer. Case and extra spaces are ignored.";

/** Asked cells in reading order. */
export const askedCells = (t: FillTable) => t.rows.flatMap((r) => r.filter((c): c is { ask: string | number } => !!c && typeof c === "object"));
export function gradeTable(t: FillTable, entries: string[]) {
  const cells = askedCells(t).map((c, i) => {
    const e = entries[i] ?? "";
    // A trace table compares typed text exactly (case matters, 3.0 is not 3); a plain table folds case and reads numbers as numbers.
    if (t.trace) return !!e.trim() && traceCellMatches(c.ask, e);
    return typeof c.ask === "number" ? typedNumber(e) === c.ask : !!e.trim() && sameText(c.ask, e);
  });
  return { cells, correct: cells.every(Boolean) };
}
/** The rule that graded a table, so a trace table is told apart from a plain one. */
export const tableRule = (t: FillTable) => (t.trace ? ("trace-table-v1" as const) : ("fill-table-v1" as const));
/** A trace table's attempt response: one entry per row (at most 30, each under the 2000-character limit), blanks joined with " | ". */
export const traceResponse = (t: FillTable, entries: string[]): string[] => {
  let n = 0;
  return t.rows.flatMap((r) => {
    const vals = r.filter((c) => c && typeof c === "object").map(() => (entries[n++] ?? "").slice(0, 80));
    return vals.length ? [`${String(r[0]).slice(0, 80)}: ${vals.join(" | ")}`] : [];
  });
};
/** Most response entries one attempt keeps. Builds before December 5, 2026 refuse more than 40,
 * so a plain table with more than 40 blanks records one entry per row instead (at most 20 rows),
 * which every build can restore. */
export const ATTEMPT_RESPONSES = 40;
/** The most a stored attempt may hold when read back. Older builds recorded one entry per blank
 * (up to 20 rows of 14 cells), so restore accepts those instead of refusing the whole backup. */
export const ATTEMPT_RESPONSES_READ = 280;
export const tableResponse = (t: FillTable, entries: string[]): string[] => {
  if (entries.length <= ATTEMPT_RESPONSES) return entries;
  let n = 0;
  return t.rows.flatMap((r, ri) => {
    const vals = r.filter((c) => c && typeof c === "object").map(() => (entries[n++] ?? "").slice(0, 120));
    return vals.length ? [`Row ${ri + 1}: ${vals.join(" | ")}`.slice(0, 2000)] : [];
  });
};
/** A trace cell's label: "Value of i at Step 3, Q1". */
export function traceLabel(t: FillTable, ri: number, ci: number, itemId: string): string {
  const step = String(t.rows[ri][0]).trim();
  const head = t.head[0].trim();
  const at = step.toLowerCase().startsWith(head.toLowerCase()) ? step : `${head} ${step}`;
  return `Value of ${t.head[ci].trim()} at ${at}, ${itemId}`;
}

// ---------- SG5: predict the output ----------
/** The typed prediction: at most PREDICT_MAX characters in widget entries, with a visible counter. */
export const predictKey = (viewKey: string) => viewKey + "#predict";
/** Last check and reveal flag: `c:<hash of the checked text>` and `shown`. */
export const predictStateKey = (viewKey: string) => viewKey + "#pstate";
export interface PredictState {
  /** Fingerprint of the output that was last checked, or null. */
  checked: string | null;
  shown: boolean;
}
export function readPredictState(saved: string[] = []): PredictState {
  let checked: string | null = null;
  for (const e of saved) {
    const c = /^c:([0-9a-f]{8})$/.exec(e);
    if (c) checked = c[1];
  }
  return { checked, shown: saved.includes("shown") };
}
const encodePredict = (st: PredictState) => [...(st.checked ? ["c:" + st.checked] : []), ...(st.shown ? ["shown"] : [])];
export const checkPredictState = (saved: string[] | undefined, text: string): string[] => encodePredict({ ...readPredictState(saved), checked: outputHash(text) });
export const revealPredict = (saved: string[] | undefined): string[] => encodePredict({ ...readPredictState(saved), shown: true });
/** What the last check says about the text now typed: null when no check was made or the text changed since. */
export const currentPredictCheck = (p: PredictOutput, st: PredictState, text: string): boolean | null =>
  st.checked && st.checked === outputHash(text) ? outputMatches(p.expected, text) : null;
/** The learner's output against the guide's key. The code is never run. */
export const gradePredict = (p: PredictOutput, text: string): { correct: boolean; rule: "predict-output-v1" } => ({ correct: !!text.trim() && outputMatches(p.expected, text), rule: "predict-output-v1" });
/** The first differing line, for after the learner asks to see the answer. */
export const predictDifference = (p: PredictOutput, text: string): LineDifference | null => firstDifference(p.expected, text);

// ---------- GL3: one attempt history ----------
export function recordAttempt(
  w: Workspace,
  g: StudyGuide,
  revisionId: string,
  view: ItemView,
  a: { part: GuideAttempt["part"]; response: string[]; correct: boolean | null; rule?: GuideAttempt["rule"]; mark: MarkSource; proposal?: string; now?: number; assisted?: boolean },
): Workspace {
  if (view.collected) throw new Error("Collected work is not checked or marked in Lumen.");
  if (a.mark === "ai-proposal" && a.correct !== null) throw new Error("AI feedback is a proposal, never a mark.");
  const progress = progressFor(w, g);
  const attempt: GuideAttempt = {
    id: id(),
    guideId: g.id,
    revisionId,
    itemId: view.item.id,
    surface: "guide",
    mode: "practice",
    part: a.part,
    ...(a.rule ? { rule: a.rule } : {}),
    response: a.response,
    correct: a.correct,
    mark: a.mark,
    ...(a.proposal ? { proposal: a.proposal } : {}),
    ...(view.reading !== undefined ? { reading: view.reading } : {}),
    scored: !view.disputed && a.mark !== "ai-proposal",
    assisted: (progress.revealed[view.key] ?? 0) > 0 || a.assisted === true,
    time: a.now ?? Date.now(),
  };
  return { ...w, guideAttempts: [...(w.guideAttempts || []), attempt] };
}
export const keyMark = (key: "computed" | "printed"): MarkSource => (key === "printed" ? "printed-key" : "computed-key");
/** Attempts that may feed scheduling and rehearsal scoring later. */
export const scoredAttempts = (w: Workspace) => (w.guideAttempts || []).filter((a) => a.scored && a.correct !== null);

export function saveProgress(w: Workspace, g: StudyGuide, change: (p: GuideProgress) => Partial<GuideProgress>, now = Date.now()): Workspace {
  const old = progressFor(w, g);
  const next = { ...old, ...change(old), updated: now };
  const list = w.guideProgress || [];
  return { ...w, guideProgress: list.some((p) => p.id === g.id) ? list.map((p) => (p.id === g.id ? next : p)) : [...list, next] };
}
export function savePolicy(w: Workspace, policy: CoursePolicy, now = Date.now()): Workspace {
  const next = { ...policy, updated: now };
  const list = w.coursePolicies || [];
  return { ...w, coursePolicies: list.some((p) => p.id === policy.id) ? list.map((p) => (p.id === policy.id ? next : p)) : [...list, next] };
}

// ---------- SG5: pattern tables with hideable columns ----------
/** Where a pattern table keeps its state in `GuideProgress.widgets`. Distinct from the fill table's key. */
export const patternKey = (viewKey: string) => viewKey + "#pattern";
export interface PatternState {
  /** Hidden column indexes. */
  hidden: number[];
  /** Revealed cells in hidden columns, as `row:col`. */
  revealed: string[];
}
/** Entries are `h:<col>` for a hidden column and `r:<row>:<col>` for a revealed cell. Anything
 *  that does not fit the table (a stale or edited entry) is ignored rather than trusted. */
export function readPatternState(t: PatternTable, saved: string[] = []): PatternState {
  const hidden = new Set<number>();
  for (const e of saved) {
    const m = /^h:(\d{1,2})$/.exec(e);
    if (m && +m[1] < t.head.length) hidden.add(+m[1]);
  }
  const revealed = new Set<string>();
  for (const e of saved) {
    const m = /^r:(\d{1,2}):(\d{1,2})$/.exec(e);
    if (m && +m[1] < t.rows.length && hidden.has(+m[2])) revealed.add(`${+m[1]}:${+m[2]}`);
  }
  return { hidden: [...hidden].sort((a, b) => a - b), revealed: [...revealed] };
}
const encodePattern = (st: PatternState) => [...st.hidden.map((c) => "h:" + c), ...st.revealed.map((k) => "r:" + k)];
export const patternCellShown = (st: PatternState, row: number, col: number) => !st.hidden.includes(col) || st.revealed.includes(`${row}:${col}`);
/** Hide a shown column, or show a hidden one. Either way its revealed cells start over. */
export function togglePatternColumn(t: PatternTable, saved: string[] | undefined, col: number): string[] {
  const st = readPatternState(t, saved);
  const hidden = st.hidden.includes(col) ? st.hidden.filter((c) => c !== col) : [...st.hidden, col].sort((a, b) => a - b);
  return encodePattern({ hidden, revealed: st.revealed.filter((k) => +k.split(":")[1] !== col) });
}
export function revealPatternCell(t: PatternTable, saved: string[] | undefined, row: number, col: number): string[] {
  const st = readPatternState(t, saved);
  if (!st.hidden.includes(col) || row < 0 || row >= t.rows.length || st.revealed.includes(`${row}:${col}`)) return encodePattern(st);
  return encodePattern({ ...st, revealed: [...st.revealed, `${row}:${col}`] });
}
/** Show all: every column visible again. */
export const showAllPattern = (): string[] => [];

// ---------- backup validation ----------
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 400) => typeof v === "string" && v.length <= max;
const nonempty = (v: unknown) => str(v) && !!(v as string).trim();
const fin = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const intMap = (m: unknown) => isObj(m) && Object.values(m).every((v) => Number.isSafeInteger(v) && (v as number) >= 0);
const unique = (xs: string[]) => new Set(xs).size === xs.length;
const MARKS = ["computed-key", "printed-key", "self", "ai-proposal"];

/** Throws on any guide record a backup must not restore. */
export function validateGuideWorkspace(w: Workspace) {
  const fail = (m: string) => {
    throw new Error("Invalid study guide records: " + m);
  };
  for (const k of ["guides", "guideAttempts", "guideProgress", "coursePolicies"] as const) {
    const list = w[k] as { id: string }[] | undefined;
    if (list !== undefined && (!Array.isArray(list) || !list.every((x) => isObj(x) && nonempty(x.id)) || !unique(list.map((x) => x.id)))) fail(k);
  }
  const guides = new Map((w.guides || []).map((g) => [g.id, g]));
  for (const g of w.guides || []) {
    if (!only(g, ["id", "title", "courseId", "sourceId", "revisions", "current", "created", "updated"]) || !str(g.title, 300) || !fin(g.created) || !fin(g.updated)) fail("guide " + g.id);
    if ((g.courseId !== undefined && !nonempty(g.courseId)) || (g.sourceId !== undefined && !nonempty(g.sourceId))) fail("guide links");
    if (!Array.isArray(g.revisions) || !g.revisions.length || !unique(g.revisions.map((r) => r?.id)) || !g.revisions.some((r) => r.id === g.current)) fail("guide revisions");
    for (const r of g.revisions) {
      if (!isObj(r) || !only(r, ["id", "imported", "sheet"]) || !nonempty(r.id) || !fin(r.imported)) fail("guide revision");
      if (guideSheetProblems(r.sheet).length || r.sheet.id !== g.id) fail("guide sheet");
    }
  }
  for (const a of w.guideAttempts || []) {
    if (!only(a, ["id", "guideId", "revisionId", "itemId", "surface", "mode", "part", "rule", "response", "correct", "mark", "proposal", "reading", "scored", "assisted", "time"])) fail("attempt fields");
    const g = guides.get(a.guideId);
    const q = g?.revisions.find((r) => r.id === a.revisionId)?.sheet.questions.find((x) => x.id === a.itemId);
    if (!q) fail("attempt points to a missing item");
    if (q!.collected) fail("collected items carry no attempts");
    if (!["guide", "rehearsal"].includes(a.surface) || !["read", "practice", "timed"].includes(a.mode) || !["check", "table", "self"].includes(a.part)) fail("attempt kind");
    if (!MARKS.includes(a.mark)) fail("attempt mark");
    if (!(a.correct === null || typeof a.correct === "boolean")) fail("attempt result");
    // GL3: proposed AI feedback is never stored as a mark.
    if (a.mark === "ai-proposal" && (a.correct !== null || a.scored)) fail("AI feedback stored as a mark");
    if ((a.mark === "self") !== (a.part === "self")) fail("self-marks must be labeled");
    if (a.proposal !== undefined && !str(a.proposal, 8000)) fail("attempt proposal");
    if (a.rule !== undefined && !nonempty(a.rule)) fail("attempt rule");
    if (!Array.isArray(a.response) || a.response.length > ATTEMPT_RESPONSES_READ || !a.response.every((t) => str(t, 2000))) fail("attempt response");
    if (a.reading !== undefined && !(Number.isSafeInteger(a.reading) && q!.readings?.[a.reading])) fail("attempt reading");
    if (typeof a.scored !== "boolean" || typeof a.assisted !== "boolean" || !fin(a.time)) fail("attempt flags");
  }
  for (const p of w.guideProgress || []) {
    if (!guides.has(p.id) || !only(p, ["id", "tryFirst", "revealed", "resolved", "widgets", "updated"])) fail("progress");
    if (typeof p.tryFirst !== "boolean" || !intMap(p.revealed) || !intMap(p.resolved) || !fin(p.updated)) fail("progress state");
    if (!isObj(p.widgets) || !Object.values(p.widgets).every((v) => Array.isArray(v) && v.length <= 200 && v.every((t) => str(t, 200)))) fail("widget state");
  }
  for (const p of w.coursePolicies || []) {
    if (!only(p, ["id", "aiHelp", "collected", "examWindows", "updated"]) || !["unset", "allowed", "not-allowed"].includes(p.aiHelp) || !fin(p.updated)) fail("policy");
    if (!Array.isArray(p.collected) || !p.collected.every((k) => nonempty(k))) fail("policy collected list");
    if (!Array.isArray(p.examWindows) || !unique(p.examWindows.map((x) => x?.id)) || !p.examWindows.every((x) => isObj(x) && only(x, ["id", "label", "start", "end"]) && nonempty(x.id) && str(x.label, 200) && fin(x.start) && fin(x.end) && x.start < x.end))
      fail("exam windows");
  }
}
// ---------- SG5: short answer with a model answer and a checklist ----------
/** The typed answer is kept in widget entries (200 characters each, 200 entries per key at most).
 *  It is capped at 2000 characters, ten entries, with a visible counter, so it can never reach the
 *  stored limit and the workspace stays small. */
export const MODEL_ANSWER_MAX = 2000;
const CHUNK = 200;
export const answerKey = (viewKey: string) => viewKey + "#answer";
/** What is typed under "Your answer" and not checked yet. */
export const checkKey = (viewKey: string) => viewKey + "#check";
/** Reveal flag and ticked parts: `shown`, then `t:<index>` for each part the learner says they covered. */
export const modelKey = (viewKey: string) => viewKey + "#model";
export const readAnswer = (saved: string[] = [], max = MODEL_ANSWER_MAX) => saved.join("").slice(0, max);
export function writeAnswer(text: string, max = MODEL_ANSWER_MAX): string[] {
  const chars = [...text.slice(0, max)];
  const out: string[] = [];
  for (let i = 0, cur = ""; i < chars.length; i++) {
    if (cur.length + chars[i].length > CHUNK) { out.push(cur); cur = ""; }
    cur += chars[i];
    if (i === chars.length - 1) out.push(cur);
  }
  return out;
}
export interface ModelState {
  shown: boolean;
  ticked: number[];
}
/** Entries that do not fit the checklist (stale or edited) are ignored rather than trusted. */
export function readModelState(m: ModelAnswer, saved: string[] = []): ModelState {
  const ticked = new Set<number>();
  for (const e of saved) {
    const t = /^t:(\d{1,2})$/.exec(e);
    if (t && +t[1] < m.checklist.length) ticked.add(+t[1]);
  }
  return { shown: saved.includes("shown"), ticked: [...ticked].sort((a, b) => a - b) };
}
const encodeModel = (st: ModelState) => [...(st.shown ? ["shown"] : []), ...[...st.ticked].sort((a, b) => a - b).map((i) => "t:" + i)];
export const revealModelAnswer = (m: ModelAnswer, saved: string[] | undefined): string[] => encodeModel({ ...readModelState(m, saved), shown: true });
export function toggleModelPart(m: ModelAnswer, saved: string[] | undefined, index: number): string[] {
  const st = readModelState(m, saved);
  if (!st.shown || index < 0 || index >= m.checklist.length) return encodeModel(st);
  return encodeModel({ ...st, ticked: st.ticked.includes(index) ? st.ticked.filter((i) => i !== index) : [...st.ticked, index] });
}
/** Only a suggestion for the self-mark: every part ticked suggests "I had it", otherwise "I missed it". */
export const suggestedMark = (m: ModelAnswer, st: ModelState): boolean => st.ticked.length === m.checklist.length;
/** Attempt response for a self-mark made with a model answer: the parts the learner ticked. */
export const modelResponse = (m: ModelAnswer, st: ModelState): string[] => st.ticked.map((i) => m.checklist[i].slice(0, 200));

// ---------- SG5: translation box ----------
/** The typed translation: at most 1000 characters in widget entries, with a visible counter. */
export const TRANSLATION_MAX = 1000;
export const translationKey = (viewKey: string) => viewKey + "#translation";
/** Last check and reveal flag: `c:<hash of the checked text>`, `f:<index>` for each pattern found, and `shown`. */
export const translationStateKey = (viewKey: string) => viewKey + "#tcheck";
export interface TranslationState {
  /** The fingerprint of the text that was checked, or null when no check was made. */
  checked: string | null;
  /** Indexes of the patterns the last check found. */
  found: number[];
  shown: boolean;
}
/** Entries that do not fit the box (stale or edited) are ignored rather than trusted. */
export function readTranslationState(t: TranslationBox, saved: string[] = []): TranslationState {
  const found = new Set<number>();
  let checked: string | null = null;
  for (const e of saved) {
    const c = /^c:([0-9a-f]{8})$/.exec(e);
    if (c) checked = c[1];
    const f = /^f:(\d{1,2})$/.exec(e);
    if (f && +f[1] < t.required.length) found.add(+f[1]);
  }
  return { checked, found: checked ? [...found].sort((a, b) => a - b) : [], shown: saved.includes("shown") };
}
const encodeTranslation = (st: TranslationState) => [...(st.checked ? ["c:" + st.checked, ...st.found.map((i) => "f:" + i)] : []), ...(st.shown ? ["shown"] : [])];
/** Check the typed text against every required pattern and keep the result with the text it describes. */
export const checkTranslationState = (t: TranslationBox, saved: string[] | undefined, text: string): string[] =>
  encodeTranslation({ ...readTranslationState(t, saved), checked: translationHash(text), found: checkTranslation(t, text).flatMap((ok, i) => (ok ? [i] : [])) });
export const revealTranslation = (t: TranslationBox, saved: string[] | undefined): string[] => encodeTranslation({ ...readTranslationState(t, saved), shown: true });
/** What the saved check says about the text now typed: null when no check was made or the text has changed since. */
export const currentCheck = (t: TranslationBox, st: TranslationState, text: string): boolean[] | null =>
  st.checked && st.checked === translationHash(text) ? t.required.map((_, i) => st.found.includes(i)) : null;
/** Only a suggestion for the self-mark: every pattern found suggests "I had it". */
export const suggestedTranslationMark = (check: boolean[] | null): boolean | null => (check ? check.every(Boolean) : null);
/** Attempt response for a self-mark made in a translation box: what the last check found, by label. */
export const translationResponse = (t: TranslationBox, check: boolean[] | null): string[] =>
  check ? t.required.map((r, i) => `${check[i] ? "Found" : "Not found"}: ${r.label}`.slice(0, 200)) : [];

// Study-sheet fields added after envelope 10 (pattern tables, model answers, translation boxes, code listings, predict blocks, trace tables) exist only from
// backup envelope 11: builds that read 8 to 10 would accept the field and drop its widget, so
// they must refuse the backup instead. Detected from the stored sheets' structure (every
// revision, and sheet-kind study files), never from text.
const sheetUsesField = (field: string) => (s: unknown) => isObj(s) && Array.isArray(s.questions) && s.questions.some((q: unknown) => isObj(q) && q[field] !== undefined);
const bodyUsesField = (field: string) => (c: unknown) => {
  if (!isObj(c) || c.kind !== "sheet" || typeof c.body !== "string") return false;
  try { return sheetUsesField(field)(JSON.parse(c.body.replace(/^\uFEFF/, ""))); } catch { return false; }
};
const usesSheetField = (field: string) => (w: Pick<Workspace, "guides" | "studyFiles" | "studyFileProposals">) =>
  (w.guides || []).some((g) => Array.isArray(g?.revisions) && g.revisions.some((r) => sheetUsesField(field)(r?.sheet))) ||
  (w.studyFiles || []).some((f) => (Array.isArray(f?.revisions) ? f.revisions : []).some(bodyUsesField(field))) ||
  (w.studyFileProposals || []).some((p) => p?.status === "pending" && bodyUsesField(field)(p.content));
export const usesPatternTable = usesSheetField("patternTable");
export const usesModelAnswer = usesSheetField("modelAnswer");
export const usesTranslation = usesSheetField("translation");
/** Code listings (and so predict blocks, which need one) and trace tables (a `trace` flag inside a question's table). */
export const usesCode = (w: Pick<Workspace, "guides" | "studyFiles" | "studyFileProposals">) => usesSheetField("code")(w) || usesSheetField("predict")(w);
const sheetUsesTrace = (s: unknown) => isObj(s) && Array.isArray(s.questions) && s.questions.some((q: unknown) => isObj(q) && isObj(q.table) && q.table.trace !== undefined);
const bodyUsesTrace = (c: unknown) => {
  if (!isObj(c) || c.kind !== "sheet" || typeof c.body !== "string") return false;
  try { return sheetUsesTrace(JSON.parse(c.body.replace(/^\uFEFF/, ""))); } catch { return false; }
};
export const usesTrace = (w: Pick<Workspace, "guides" | "studyFiles" | "studyFileProposals">) =>
  (w.guides || []).some((g) => Array.isArray(g?.revisions) && g.revisions.some((r) => sheetUsesTrace(r?.sheet))) ||
  (w.studyFiles || []).some((f) => (Array.isArray(f?.revisions) ? f.revisions : []).some(bodyUsesTrace)) ||
  (w.studyFileProposals || []).some((p) => p?.status === "pending" && bodyUsesTrace(p.content));
/** Any study-sheet field that needs envelope 11. */
export const usesLateSheetFields = (w: Pick<Workspace, "guides" | "studyFiles" | "studyFileProposals">) => usesPatternTable(w) || usesModelAnswer(w) || usesTranslation(w) || usesCode(w) || usesTrace(w);
export const GUIDE_FIELDS = ["guides", "guideAttempts", "guideProgress", "coursePolicies"] as const;
export const hasGuideRecords = (w: Workspace) => GUIDE_FIELDS.some((k) => (w[k]?.length ?? 0) > 0);

// ---------- SG6: weak spots and settled sections ----------
/** Where one item stands on one revision, from its attempts alone. Nothing here is stored. */
export type ItemStanding = "missed" | "correct" | "open" | "excluded";
/** Collected and disputed items are never misses (or hits): they stay out of the count. An item
 *  with no scored, marked attempt on this revision is open. Otherwise the latest such attempt decides. */
export function itemStanding(view: ItemView, attempts: GuideAttempt[], revisionId: string): ItemStanding {
  if (view.collected || view.disputed) return "excluded";
  let latest: GuideAttempt | undefined;
  for (const a of attempts) {
    if (a.revisionId !== revisionId || a.itemId !== view.item.id || !a.scored || a.correct === null) continue;
    if (!latest || a.time >= latest.time) latest = a;
  }
  return !latest ? "open" : latest.correct ? "correct" : "missed";
}
/** A guide's attempts that count for its current revision: the ones made on it, and earlier ones on
 *  an item whose content matches again or never changed. Those are returned under the current revision; the saved record
 *  keeps the revision that was answered. An answer given under one reading of a disputed item counts
 *  only while that reading is the chosen one. */
export function currentAttempts(w: Workspace, g: StudyGuide): GuideAttempt[] {
  const rev = currentRevision(g);
  if (!rev) return [];
  const resolved = progressFor(w, g).resolved;
  const mine = (w.guideAttempts || []).filter((a) => a.guideId === g.id && a.reading === resolved[itemKey(rev.id, a.itemId)]);
  if (mine.every((a) => a.revisionId === rev.id)) return mine;
  const text = (r: GuideRevision) => new Map(r.sheet.questions.map((q) => [q.id, JSON.stringify(q)]));
  const now = text(rev);
  const then = new Map(g.revisions.filter((r) => mine.some((a) => a.revisionId === r.id)).map((r) => [r.id, text(r)]));
  return mine.flatMap((a) => {
    if (a.revisionId === rev.id) return [a];
    const item = now.get(a.itemId);
    const same = item !== undefined && then.get(a.revisionId)?.get(a.itemId) === item;
    return same ? [{ ...a, revisionId: rev.id }] : [];
  });
}
export interface SectionStanding {
  missed: number;
  correct: number;
  open: number;
  /** Items that count: everything except collected and disputed. */
  counted: number;
  /** Every counted item's latest scored attempt is correct (a later return after any miss, or right throughout). */
  settled: boolean;
}
export function sectionStanding(standings: ItemStanding[]): SectionStanding {
  const n = (s: ItemStanding) => standings.filter((x) => x === s).length;
  const missed = n("missed"), correct = n("correct"), open = n("open");
  const counted = missed + correct + open;
  return { missed, correct, open, counted, settled: counted > 0 && correct === counted };
}
