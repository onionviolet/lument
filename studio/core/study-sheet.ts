// Illustrated study sheets: questions grouped by style, each style opens with a
// lesson card, each question is a card (steps, Teach line, optional picture and
// "possible readings"). Pure functions, no DOM and no storage: the sheet is a
// portable JSON document and the output is a self-contained HTML string that
// studio/cli.mjs prints to PDF with headless Chrome.
// Teaching structure follows docs/TEACHING-GUIDANCE.md (question first, worked
// steps, a plain Teach line). A sheet is study material, not learning evidence.

export const STUDY_SHEET_SCHEMA = "lumen-study-sheet-1";
// v2 makes the sheet an interactive study guide: items keep the source's own
// numbering and location, carry checks with a named key source, may hold one
// fillable table, and may be tagged as collected work that is never solved or
// keyed. v1 sheets stay valid and print exactly as before.
export const STUDY_SHEET_SCHEMA_V2 = "lumen-study-sheet-2";
export const isSheetV2 = (s: { schema?: unknown }) => s?.schema === STUDY_SHEET_SCHEMA_V2;

/** Stands where a guide made from plain text has no lesson line, step or Teach line. The format wants one; a page leaves it out. */
export const NOT_WRITTEN = "Not written yet.";
/** Where an answer key came from: worked and checked by the author, or printed in the source. */
export type KeySource = "computed" | "printed";
/**
 * Checks reuse Lumen's existing answer formats: numeric is `numeric-tolerance-v1`,
 * expression is `integer-polynomial-v1` (a polynomial in x with integer
 * coefficients), text is `accepted-text-v1` (case and extra spaces ignored).
 */
export type CheckSpec =
  | { kind: "numeric"; answer: number; tolerance?: number; unit?: string; key: KeySource }
  | { kind: "expression"; answer: string; key: KeySource }
  | { kind: "text"; accepted: string[]; key: KeySource };
/** A fillable table: `{ ask }` cells are blanks the learner fills; the rest are given. */
export type FillCell = string | number | { ask: string | number };
export interface FillTable {
  head: string[];
  rows: FillCell[][];
  caption?: string;
  key: KeySource;
  /**
   * A trace table: rows are steps, columns are variables, and the first column names the step
   * (given, never a blank). Up to 12 columns and 30 rows. Blanks are typed text and are compared
   * exactly after `normalizeOutput` (case matters, "3.0" is not "3"), against the author's key.
   * The code is never run. Needs a `code` listing. v2 only.
   */
  trace?: true;
}
/**
 * A read-only code listing shown with a question. It is only displayed, never run or parsed:
 * `language` is a label for the learner. v2 only.
 */
export interface CodeListing {
  language: string;
  text: string;
}
/**
 * Predict the output: the learner types what the `code` prints and Lumen compares it with
 * `expected`, the output the guide's author worked out (or the source prints). The code is never
 * run; the key is the guide's. Compared after `normalizeOutput`. Needs `code`. v2 only.
 */
export interface PredictOutput {
  expected: string;
  key: KeySource;
}
/**
 * A pattern table (for example a grammar pattern with Pattern, Example, Pinyin and Meaning
 * columns). The learner hides a column and recalls it, revealing cells one at a time. It has
 * no key and is never scored: the cells are the answer. v2 only.
 */
export interface PatternTable {
  head: string[];
  rows: string[][];
  caption?: string;
}
/**
 * A short-answer model answer with the parts a good answer must cover. The learner writes an
 * answer, reveals this, ticks the parts they covered and marks themselves. It is never graded:
 * the self-mark is the only mark. v2 only.
 */
export interface ModelAnswer {
  text: string;
  checklist: string[];
}
/**
 * A translation box: the learner translates `source` and Lumen checks that each required
 * pattern appears in what they wrote. A pattern is an ordered list of literal tokens that must
 * appear in that order with anything between ("把", "了" means 把 ... 了). It is never raw regex.
 * The check only suggests; meaning is never scored and the learner's self-mark is the only mark.
 * `from` and `to` are short language tags (for example zh, en) used to mark the text's language.
 * v2 only.
 */
export interface TranslationPattern {
  label: string;
  pattern: string[];
}
export interface TranslationBox {
  source: string;
  from?: string;
  to?: string;
  required: TranslationPattern[];
  model?: string;
}
/** The source's own number for an item and where it sits in the source. */
export interface ItemRef {
  label: string;
  page?: number;
  locator?: string;
}

export type Cell = string | number | { t: string; hl?: boolean };
type Caption = { caption?: string };
export type Visual = (
  | { kind: "pascal"; rows: number; hl?: [number, number][]; res?: [number, number][]; label?: boolean }
  | {
      kind: "lattice";
      a: number;
      b: number;
      nums?: boolean;
      avoid?: [number, number];
      mark?: [number, number];
      path?: [number, number][];
      boxes?: [number, number, number, number, string][];
    }
  | { kind: "venn2"; nA: number; nB: number; both: number; total?: number; labels?: [string, string] }
  | { kind: "venn3" }
  | { kind: "sticks"; pattern: string }
  | { kind: "slots"; items: [string, number | null][]; join?: "times" | "plus" }
  | { kind: "bits"; pattern: string }
  | { kind: "bars"; values: number[]; highlight?: number[]; title?: string }
  | { kind: "table"; head?: string[]; rows: Cell[][]; size?: "sm" | "grid"; rowHeads?: boolean }
  | { kind: "circle"; n: number }
  | { kind: "chips"; items: (string | { t: string; bg?: string })[] }
  | { kind: "split"; a: { n: number; text: string }; b: { n: number; text: string } }
  | { kind: "nested"; outer: string; mid: string; inner: string }
  | { kind: "caption"; text?: string }
) &
  Caption;

export interface Reading {
  reading: string;
  steps: string;
  answer: string;
  /** v2: the check that applies once the learner picks this reading. */
  check?: CheckSpec;
}
export interface SheetQuestion {
  id: string;
  style: string;
  prompt: string;
  /** Worked steps. A v2 collected item has none. */
  steps: string[];
  teach: string;
  /** v2 fields. */
  ref?: ItemRef;
  check?: CheckSpec;
  table?: FillTable;
  patternTable?: PatternTable;
  modelAnswer?: ModelAnswer;
  translation?: TranslationBox;
  code?: CodeListing;
  predict?: PredictOutput;
  /** Collected or graded work: shown for its location only, never solved or keyed. */
  collected?: boolean;
  /** Selected source or note this question is grounded in (AI-drafted sheets). */
  sourceId?: string;
  noteId?: string;
  flag?: string;
  readings?: Reading[];
  visual?: Visual | Visual[];
}
export interface SheetStyle {
  id: string;
  name: string;
  /** Number shown in the heading; defaults to the position in `styles`. */
  number?: number;
  lesson: { idea: string; spot: string; move: string; why: string; trap: string };
}
export interface SheetSource {
  label: string;
  note?: string;
  /** v2 provenance of the original review. Dates are YYYY-MM-DD. */
  file?: string;
  author?: string;
  posted?: string;
  retrieved?: string;
}
export interface StudySheet {
  schema: typeof STUDY_SHEET_SCHEMA | typeof STUDY_SHEET_SCHEMA_V2;
  id: string;
  title: string;
  subtitle?: string;
  source: SheetSource;
  readFirst?: { title: string; rows: { questions: string; issue: string; action: string }[] };
  styles: SheetStyle[];
  questions: SheetQuestion[];
}

const VISUAL_KINDS = new Set([
  "pascal", "lattice", "venn2", "venn3", "sticks", "slots", "bits", "bars", "table", "circle", "chips", "split", "nested", "caption",
]);

const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= (hi as number);
const isStr = (x: unknown, max = 2000): x is string => typeof x === "string" && x.length <= max;
const isColor = (x: unknown) => typeof x === "string" && /^#[0-9a-fA-F]{3,8}$/.test(x);
const isPt = (x: unknown, w: number, h: number) => Array.isArray(x) && x.length === 2 && isInt(x[0], 0, w) && isInt(x[1], 0, h);

/** Shape and size limits for one picture, so a generated sheet cannot ask for a huge or malformed render. */
export function visualProblem(v: Visual): string | null {
  const o = v as Record<string, any>;
  if (!o || typeof o !== "object" || !VISUAL_KINDS.has(o.kind)) return `unknown visual kind ${String(o?.kind)}`;
  if (o.caption !== undefined && !isStr(o.caption)) return "caption must be short text";
  const bad = (m: string) => `${o.kind}: ${m}`;
  switch (o.kind) {
    case "pascal":
      if (!isInt(o.rows, 1, 16)) return bad("rows must be 1 to 16");
      for (const list of [o.hl, o.res]) if (list !== undefined && !(Array.isArray(list) && list.length <= 64 && list.every((p: unknown) => isPt(p, 15, 15)))) return bad("highlights must be [row, k] pairs");
      return null;
    case "lattice":
      if (!isInt(o.a, 1, 10) || !isInt(o.b, 1, 10)) return bad("a and b must be 1 to 10");
      for (const k of ["avoid", "mark"]) if (o[k] !== undefined && !isPt(o[k], o.a, o.b)) return bad(`${k} must be a grid point`);
      if (o.path !== undefined && !(Array.isArray(o.path) && o.path.length <= 21 && o.path.every((p: unknown) => isPt(p, o.a, o.b)))) return bad("path must be grid points");
      if (o.boxes !== undefined && !(Array.isArray(o.boxes) && o.boxes.length <= 4 && o.boxes.every((b: unknown) => Array.isArray(b) && b.length === 5 && isInt(b[0], 0, o.a) && isInt(b[1], 0, o.b) && isInt(b[2], 0, o.a) && isInt(b[3], 0, o.b) && isColor(b[4])))) return bad("boxes must be [x0, y0, x1, y1, #color]");
      return null;
    case "venn2":
      if (![o.nA, o.nB, o.both].every((n) => isInt(n, 0, 1e6)) || o.both > Math.min(o.nA, o.nB)) return bad("counts must be whole numbers with both <= each set");
      if (o.total !== undefined && !(isInt(o.total, 0, 1e6) && o.total >= o.nA + o.nB - o.both)) return bad("total must cover the union");
      if (o.labels !== undefined && !(Array.isArray(o.labels) && o.labels.length === 2 && o.labels.every((l: unknown) => isStr(l, 40)))) return bad("labels must be two short strings");
      return null;
    case "sticks":
    case "bits":
      return isStr(o.pattern, 40) && o.pattern ? null : bad("pattern must be 1 to 40 characters");
    case "slots":
      return Array.isArray(o.items) && o.items.length >= 1 && o.items.length <= 12 && o.items.every((i: unknown) => Array.isArray(i) && isStr(i[0], 40) && (i[1] === null || (typeof i[1] === "number" && Number.isFinite(i[1])))) ? null : bad("items must be [label, number] pairs (at most 12)");
    case "bars":
      if (!(Array.isArray(o.values) && o.values.length >= 1 && o.values.length <= 20 && o.values.every((n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0))) return bad("values must be 1 to 20 non-negative numbers");
      return o.highlight === undefined || (Array.isArray(o.highlight) && o.highlight.every((i: unknown) => isInt(i, 0, o.values.length - 1))) ? null : bad("highlight must be bar indexes");
    case "table": {
      const rows = o.rows;
      if (!Array.isArray(rows) || rows.length > 20 || !rows.every((r: unknown) => Array.isArray(r) && r.length <= 14 && r.every((c: any) => typeof c === "number" || isStr(c, 200) || (c && typeof c === "object" && isStr(c.t, 200))))) return bad("rows must be up to 20 rows of up to 14 cells");
      return o.head === undefined || (Array.isArray(o.head) && o.head.length <= 14 && o.head.every((h: unknown) => isStr(h, 200))) ? null : bad("head must be short strings");
    }
    case "circle":
      return isInt(o.n, 2, 16) ? null : bad("n must be 2 to 16");
    case "chips":
      return Array.isArray(o.items) && o.items.length <= 40 && o.items.every((c: any) => isStr(c, 40) || (c && typeof c === "object" && isStr(c.t, 40) && (c.bg === undefined || isColor(c.bg)))) ? null : bad("items must be at most 40 short chips");
    case "split":
      return [o.a, o.b].every((x) => x && isInt(x.n, 1, 1e6) && isStr(x.text, 80)) ? null : bad("a and b need a count and short text");
    case "nested":
      return [o.outer, o.mid, o.inner].every((x) => isStr(x, 80)) ? null : bad("outer, mid and inner must be short text");
    default:
      return null;
  }
}

const KEY_SOURCES = new Set(["computed", "printed"]);
const isDate = (x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const onlyKeys = (o: object, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));

function sourceProblems(src: SheetSource | undefined): string[] {
  if (!src || typeof src !== "object") return [];
  const errs: string[] = [];
  for (const k of ["file", "author"] as const) if (src[k] !== undefined && !isStr(src[k], 200)) errs.push(`source.${k} must be short text`);
  for (const k of ["posted", "retrieved"] as const) if (src[k] !== undefined && !isDate(src[k])) errs.push(`source.${k} must be a YYYY-MM-DD date`);
  return errs;
}

/** Shape of one check. Whether an expression parses is checked by the app's grader. */
export function checkProblem(c: unknown): string | null {
  const o = c as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o)) return "check must be an object";
  if (!KEY_SOURCES.has(o.key)) return "check.key must be computed or printed";
  switch (o.kind) {
    case "numeric":
      if (!onlyKeys(o, ["kind", "answer", "tolerance", "unit", "key"])) return "numeric check has unknown fields";
      if (typeof o.answer !== "number" || !Number.isFinite(o.answer)) return "numeric check needs a finite answer";
      if (o.tolerance !== undefined && !(typeof o.tolerance === "number" && Number.isFinite(o.tolerance) && o.tolerance >= 0)) return "tolerance must be 0 or more";
      if (o.unit !== undefined && !isStr(o.unit, 20)) return "unit must be short text";
      return null;
    case "expression":
      if (!onlyKeys(o, ["kind", "answer", "key"])) return "expression check has unknown fields";
      return isStr(o.answer, 128) && /^[0-9x+\-^*() ]+$/.test(o.answer) && /x/.test(o.answer) ? null : "expression check needs a polynomial in x";
    case "text":
      if (!onlyKeys(o, ["kind", "accepted", "key"])) return "text check has unknown fields";
      return Array.isArray(o.accepted) && o.accepted.length >= 1 && o.accepted.length <= 30 && o.accepted.every((t: unknown) => isStr(t, 200) && (t as string).trim())
        ? null
        : "text check needs 1 to 30 accepted answers";
    default:
      return `unknown check kind ${String(o.kind)}`;
  }
}

function tableProblem(t: unknown): string | null {
  const o = t as Record<string, any>;
  if (!o || typeof o !== "object" || !onlyKeys(o, ["head", "rows", "caption", "key", "trace"])) return "table must have head, rows, key and an optional caption";
  if (!KEY_SOURCES.has(o.key)) return "table.key must be computed or printed";
  if (o.trace !== undefined && o.trace !== true) return "table.trace must be true";
  const trace = o.trace === true;
  const cols = trace ? TRACE_COLS : 8;
  const maxRows = trace ? TRACE_ROWS : 20;
  if (!(Array.isArray(o.head) && o.head.length >= (trace ? 2 : 1) && o.head.length <= cols && o.head.every((h: unknown) => isStr(h, 80) && (!trace || (h as string).trim()))))
    return trace ? `a trace table's head must be 2 to ${TRACE_COLS} short headings: the step, then each variable` : "table.head must be 1 to 8 short headings";
  if (o.caption !== undefined && !isStr(o.caption, 200)) return "table.caption must be short text";
  const cell = (c: any) =>
    (typeof c === "number" && Number.isFinite(c)) ||
    isStr(c, 200) ||
    (c && typeof c === "object" && onlyKeys(c, ["ask"]) && ((typeof c.ask === "number" && Number.isFinite(c.ask)) || (isStr(c.ask, 200) && c.ask.trim())));
  if (!(Array.isArray(o.rows) && o.rows.length >= 1 && o.rows.length <= maxRows && o.rows.every((r: unknown) => Array.isArray(r) && r.length === o.head.length && r.every(cell))))
    return trace ? `a trace table's rows must be 1 to ${TRACE_ROWS} rows, one cell per heading` : "table.rows must be 1 to 20 rows, one cell per heading";
  const blanks = o.rows.reduce((n: number, r: any[]) => n + r.filter((c) => c && typeof c === "object").length, 0);
  if (!blanks) return "table needs at least one { ask } cell";
  if (trace) {
    if (blanks > TRACE_BLANKS) return `a trace table takes at most ${TRACE_BLANKS} blank cells`;
    if (o.rows.some((r: any[]) => (r[0] && typeof r[0] === "object") || (typeof r[0] === "string" && !r[0].trim()))) return "a trace table's first column names the step and is always given";
    if (o.rows.some((r: any[]) => r.some((c) => c && typeof c === "object" && !traceCellText(String(c.ask))))) return "a trace table's blank cells need a non-empty key";
  }
  return null;
}

/** Shape of a pattern table. Checked wherever it appears, so a restored backup cannot carry a malformed one. */
export function patternTableProblem(t: unknown): string | null {
  const o = t as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o) || !onlyKeys(o, ["head", "rows", "caption"])) return "patternTable must have head, rows and an optional caption";
  if (!(Array.isArray(o.head) && o.head.length >= 2 && o.head.length <= 8 && o.head.every((h: unknown) => isStr(h, 80) && (h as string).trim())))
    return "patternTable.head must be 2 to 8 short headings";
  if (o.caption !== undefined && !isStr(o.caption, 200)) return "patternTable.caption must be short text";
  if (!(Array.isArray(o.rows) && o.rows.length >= 1 && o.rows.length <= 20 && o.rows.every((r: unknown) => Array.isArray(r) && r.length === o.head.length && r.every((c) => isStr(c, 200) && (c as string).trim()))))
    return "patternTable.rows must be 1 to 20 rows of non-empty text, one cell per heading";
  return null;
}

/** Shape of a model answer. Checked wherever it appears, so a restored backup cannot carry a malformed one. */
export function modelAnswerProblem(m: unknown): string | null {
  const o = m as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o) || !onlyKeys(o, ["text", "checklist"])) return "modelAnswer must have text and checklist";
  if (!isStr(o.text, 4000) || !o.text.trim()) return "modelAnswer.text must be non-empty text of at most 4000 characters";
  if (!(Array.isArray(o.checklist) && o.checklist.length >= 1 && o.checklist.length <= 8 && o.checklist.every((c: unknown) => isStr(c, 200) && (c as string).trim())))
    return "modelAnswer.checklist must be 1 to 8 short, non-empty required parts";
  return null;
}

// ---------- Code reading: output normalisation and shape ----------
export const CODE_MAX = 4000;
export const CODE_LINES = 100;
export const EXPECTED_MAX = 1000;
export const EXPECTED_LINES = 40;
/** The typed prediction is kept up to this many characters (never below EXPECTED_MAX, never above one stored entry set). */
export const PREDICT_MAX = 2000;
export const TRACE_COLS = 12;
export const TRACE_ROWS = 30;
export const TRACE_BLANKS = 200;
/**
 * Output as compared: CRLF and CR become LF, trailing whitespace on each line goes, and trailing
 * blank lines (the final newline) go. Nothing else: case, leading spaces, inner blank lines and
 * punctuation all count, because they are part of what a program prints. Nothing is run.
 */
export function normalizeOutput(text: string): string {
  const lines = text.normalize("NFC").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/u, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}
export const outputMatches = (expected: string, got: string) => normalizeOutput(expected) === normalizeOutput(got);
/** A trace cell is one typed line, so it is compared with outer spaces ignored as well. */
export const traceCellText = (text: string) => normalizeOutput(text).trim();
export const traceCellMatches = (key: string | number, got: string) => traceCellText(String(key)) === traceCellText(got);
export interface LineDifference {
  /** 1-based line of the first difference. */
  line: number;
  /** Null when the expected output has no such line. */
  expected: string | null;
  /** Null when the typed output has no such line. */
  got: string | null;
}
/** First differing line of two outputs after normalisation, or null when they match. */
export function firstDifference(expected: string, got: string): LineDifference | null {
  const a = normalizeOutput(expected).split("\n");
  const b = normalizeOutput(got).split("\n");
  const ea = a.length === 1 && a[0] === "" ? [] : a;
  const eb = b.length === 1 && b[0] === "" ? [] : b;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) if (ea[i] !== eb[i]) return { line: i + 1, expected: ea[i] ?? null, got: eb[i] ?? null };
  return null;
}
/** Short fingerprint of the output as compared, to tell whether a saved check still describes what is typed. */
export function outputHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of normalizeOutput(text)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const lineCount = (t: string) => t.split(/\r\n|\r|\n/).length;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LANGUAGE = /^[A-Za-z][A-Za-z0-9+#._-]{0,19}$/;
/** Shape of a code listing. Checked wherever it appears, so a restored backup cannot carry a malformed one. */
export function codeProblem(c: unknown): string | null {
  const o = c as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o) || !onlyKeys(o, ["language", "text"])) return "code must have language and text";
  if (!isStr(o.language, 20) || !LANGUAGE.test(o.language)) return "code.language must be a short name such as python";
  if (!isStr(o.text, CODE_MAX) || !o.text.trim()) return `code.text must be non-empty text of at most ${CODE_MAX} characters`;
  if (lineCount(o.text) > CODE_LINES) return `code.text must be at most ${CODE_LINES} lines`;
  if (CONTROL.test(o.text)) return "code.text must not hold control characters";
  return null;
}
/** Shape of a predict-the-output block. Shape only: it never runs anything. */
export function predictProblem(p: unknown): string | null {
  const o = p as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o) || !onlyKeys(o, ["expected", "key"])) return "predict must have expected and key";
  if (!KEY_SOURCES.has(o.key)) return "predict.key must be computed or printed";
  if (!isStr(o.expected, EXPECTED_MAX) || !normalizeOutput(o.expected).trim()) return `predict.expected must be non-empty text of at most ${EXPECTED_MAX} characters`;
  if (lineCount(normalizeOutput(o.expected)) > EXPECTED_LINES) return `predict.expected must be at most ${EXPECTED_LINES} lines`;
  if (CONTROL.test(o.expected)) return "predict.expected must not hold control characters";
  return null;
}

// ---------- Translation box: the pattern matcher ----------
// Why literal tokens and not regex: sheet text is untrusted (AI drafts, imports, restored
// backups), so nothing in it may become a regular expression. Matching scans with indexOf, so
// its cost is bounded by the typed text times the token count and a pattern cannot hang the page.
const SEP = "\u0001";
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORDCH = /[\p{L}\p{N}\p{M}]/u;
/**
 * Text as the matcher sees it: full-width forms become half-width (NFKC), case is ignored,
 * apostrophes drop out, every run of punctuation or symbols becomes one separator no token may
 * span, and whitespace collapses to one space or disappears next to a CJK character (so
 * "把 书 放 了" and "把书放了" match alike).
 */
export function normalizeTranslation(text: string): string {
  const t = text.normalize("NFKC").toLowerCase().replace(/['\u2019\u2018`]/g, "");
  let out = "";
  let prev = "";
  let gap = "";
  for (const ch of t) {
    if (/\s/u.test(ch)) {
      if (!gap) gap = " ";
    } else if (WORDCH.test(ch)) {
      if (out) {
        if (gap === SEP) out += SEP;
        else if (gap === " " && !CJK.test(ch) && !CJK.test(prev)) out += " ";
      }
      out += ch;
      prev = ch;
      gap = "";
    } else gap = SEP;
  }
  return out;
}
/** A letter, digit or mark outside CJK text: the characters that make a word, so a token must not start or end inside one. */
const insideWord = (ch: string | undefined) => !!ch && WORDCH.test(ch) && !CJK.test(ch);
function findToken(hay: string, tok: string, from: number): number {
  const first = [...tok][0];
  const last = [...tok].at(-1);
  for (let i = hay.indexOf(tok, from); i >= 0; i = hay.indexOf(tok, i + 1)) {
    const before = [...hay.slice(Math.max(0, i - 2), i)].at(-1);
    const after = [...hay.slice(i + tok.length, i + tok.length + 2)][0];
    if (insideWord(first) && insideWord(before)) continue;
    if (insideWord(last) && insideWord(after)) continue;
    return i;
  }
  return -1;
}
/** True when every token appears in the text, in order, with anything between. */
export function matchesPattern(text: string, pattern: string[]): boolean {
  const hay = normalizeTranslation(text);
  let from = 0;
  for (const raw of pattern) {
    const tok = normalizeTranslation(raw);
    if (!tok) return false;
    const at = findToken(hay, tok, from);
    if (at < 0) return false;
    from = at + tok.length;
  }
  return true;
}
/** Found or not found for each required pattern, in the sheet's order. */
export const checkTranslation = (box: TranslationBox, text: string): boolean[] => box.required.map((r) => matchesPattern(text, r.pattern));
/** Short stable fingerprint of the text as matched, to tell whether a saved check still describes what is typed. */
export function translationHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of normalizeTranslation(text)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;
/** Shape of a translation box. Shape only: it never runs the matcher, so a later matcher change cannot make an old backup unrestorable. */
export function translationProblem(t: unknown): string | null {
  const o = t as Record<string, any>;
  if (!o || typeof o !== "object" || Array.isArray(o) || !onlyKeys(o, ["source", "from", "to", "required", "model"])) return "translation must have source and required, and optional from, to and model";
  if (!isStr(o.source, 400) || !o.source.trim()) return "translation.source must be non-empty text of at most 400 characters";
  for (const k of ["from", "to"])
    if (o[k] !== undefined && !(typeof o[k] === "string" && o[k].length <= 20 && LANG_TAG.test(o[k]))) return `translation.${k} must be a short language tag such as zh or en`;
  if (o.model !== undefined && (!isStr(o.model, 1000) || !o.model.trim())) return "translation.model must be non-empty text of at most 1000 characters";
  if (!(Array.isArray(o.required) && o.required.length >= 1 && o.required.length <= 8)) return "translation.required must list 1 to 8 required patterns";
  const labels = new Set<string>();
  for (const r of o.required) {
    if (!r || typeof r !== "object" || Array.isArray(r) || !onlyKeys(r, ["label", "pattern"])) return "each required pattern needs a label and a pattern";
    if (!isStr(r.label, 80) || !r.label.trim()) return "each pattern label must be non-empty text of at most 80 characters";
    if (labels.has(r.label.trim())) return `pattern label "${r.label}" is used twice`;
    labels.add(r.label.trim());
    if (!(Array.isArray(r.pattern) && r.pattern.length >= 1 && r.pattern.length <= 6)) return `pattern "${r.label}" must be a list of 1 to 6 literal tokens, not a regular expression`;
    for (const tok of r.pattern) {
      if (!isStr(tok, 40)) return `pattern "${r.label}": each token must be text of at most 40 characters`;
      // Words only: a token with punctuation or symbols (a regular expression, an ellipsis) is refused rather than silently trimmed.
      if ([...tok.normalize("NFKC")].some((ch) => !(/\s/u.test(ch) || /['\u2019\u2018`]/.test(ch) || WORDCH.test(ch)))) return `pattern "${r.label}": tokens are plain words, so "${tok}" cannot be a token; punctuation is ignored when matching`;
      const n = normalizeTranslation(tok);
      if (!n) return `pattern "${r.label}": a token needs at least one letter or digit`;
      if (n.includes(SEP)) return `pattern "${r.label}": tokens are plain words; punctuation is ignored when matching, so split "${tok}" into separate tokens`;
    }
  }
  return null;
}
/** Authoring warnings (not validation): a model translation that fails its own patterns. */
export const translationModelProblems = (t: TranslationBox): string[] =>
  t.model === undefined ? [] : t.required.filter((r) => !matchesPattern(t.model!, r.pattern)).map((r) => `The model translation does not satisfy the pattern "${r.label}".`);

function questionV2Problems(q: SheetQuestion): string[] {
  const errs: string[] = [];
  const at = (m: string) => errs.push(`${q.id}: ${m}`);
  if (q.ref !== undefined) {
    const r = q.ref as Record<string, any>;
    if (!r || typeof r !== "object" || !onlyKeys(r, ["label", "page", "locator"]) || !isStr(r.label, 40) || !r.label)
      at("ref needs the source's own label (short text)");
    else {
      if (r.page !== undefined && !isInt(r.page, 1, 100000)) at("ref.page must be a page number");
      if (r.locator !== undefined && !isStr(r.locator, 200)) at("ref.locator must be short text");
    }
  }
  if (q.collected !== undefined && typeof q.collected !== "boolean") at("collected must be true or false");
  if (q.collected === true) {
    if (!q.ref) at("a collected item needs ref, its place in the source");
    if (Array.isArray(q.steps) && q.steps.length) at("collected work is never solved: remove its steps");
    if (q.teach) at("collected work is never solved: remove its Teach line");
    if (q.check || q.table || q.patternTable || q.modelAnswer || q.translation || q.code || q.predict || q.readings?.length) at("collected work is never keyed: remove its check, table, patternTable, modelAnswer, translation, code, predict and readings");
    return errs;
  }
  if (q.check !== undefined) {
    const p = checkProblem(q.check);
    if (p) at(p);
  }
  if (q.table !== undefined) {
    const p = tableProblem(q.table);
    if (p) at(p);
  }
  if (q.code !== undefined) {
    const p = codeProblem(q.code);
    if (p) at(p);
  }
  if (q.table?.trace === true && q.code === undefined) at("a trace table needs the code listing it traces: add code");
  if (q.predict !== undefined) {
    const p = predictProblem(q.predict);
    if (p) at(p);
    else if (q.code === undefined) at("predict needs the code listing: add code");
    else if (q.check || q.table || q.readings?.length || q.modelAnswer || q.translation) at("a predict block is keyed on its own: remove its check, table, readings, modelAnswer and translation");
  }
  if (q.modelAnswer !== undefined) {
    const p = modelAnswerProblem(q.modelAnswer);
    if (p) at(p);
    else if (q.check || q.table || q.readings?.length) at("a model answer is self-marked: remove its check, table and readings");
  }
  if (q.translation !== undefined) {
    const p = translationProblem(q.translation);
    if (p) at(p);
    else if (q.check || q.table || q.readings?.length || q.modelAnswer) at("a translation box is self-marked: remove its check, table, readings and modelAnswer");
  }
  if (Array.isArray(q.readings) && q.readings.length) {
    if (q.readings.length < 2) at("readings list two or more interpretations");
    if (q.check) at("a question with readings takes its check per reading");
    q.readings.forEach((r, i) => {
      if (r?.check === undefined) return;
      const p = checkProblem(r.check);
      if (p) at(`reading ${i + 1}: ${p}`);
    });
  }
  return errs;
}

/** Returns a list of problems; empty means the sheet can be rendered. */
export function validateStudySheet(sheet: unknown): string[] {
  const errs: string[] = [];
  const s = sheet as StudySheet;
  if (!s || typeof s !== "object") return ["sheet is not an object"];
  const v2 = isSheetV2(s);
  if (s.schema !== STUDY_SHEET_SCHEMA && !v2) errs.push(`schema must be ${STUDY_SHEET_SCHEMA} or ${STUDY_SHEET_SCHEMA_V2}`);
  if (v2) errs.push(...sourceProblems(s.source));
  for (const k of ["id", "title"] as const) if (typeof s[k] !== "string" || !s[k]) errs.push(`${k} is required`);
  if (!s.source || typeof s.source.label !== "string" || !s.source.label) errs.push("source.label is required (provenance)");
  if (!Array.isArray(s.styles) || !s.styles.length) errs.push("styles must be a non-empty array");
  if (!Array.isArray(s.questions) || !s.questions.length) errs.push("questions must be a non-empty array");
  if (s.subtitle !== undefined && !isStr(s.subtitle, 4000)) errs.push("subtitle must be text");
  if (s.readFirst !== undefined) {
    const rf = s.readFirst;
    if (!rf || !isStr(rf.title, 200) || !Array.isArray(rf.rows) || rf.rows.length > 40 || !rf.rows.every((r) => [r?.questions, r?.issue, r?.action].every((t) => isStr(t, 1000))))
      errs.push("readFirst needs a title and rows of questions, issue and action text");
  }
  if (typeof s.title !== "string" || s.title.length > 300) errs.push("title must be short text");
  if (errs.length) return errs;
  const styleIds = new Set<string>();
  for (const st of s.styles) {
    if (styleIds.has(st.id)) errs.push(`duplicate style ${st.id}`);
    styleIds.add(st.id);
    if (!isStr(st.name, 200) || !st.name) errs.push(`style ${String(st.id)}: name is required`);
    for (const f of ["idea", "spot", "move", "why", "trap"] as const)
      if (!isStr(st.lesson?.[f], 4000) || !st.lesson?.[f]) errs.push(`style ${st.id}: lesson.${f} is required`);
  }
  const ids = new Set<string>();
  for (const q of s.questions) {
    if (ids.has(q.id)) errs.push(`duplicate question ${q.id}`);
    ids.add(q.id);
    if (!styleIds.has(q.style)) errs.push(`${q.id}: unknown style ${q.style}`);
    if (!isStr(q.prompt, 4000) || !q.prompt) errs.push(`${q.id}: prompt is required text`);
    if (typeof q.id !== "string" || !q.id) errs.push("every question needs an id");
    if (q.flag !== undefined && !isStr(q.flag, 200)) errs.push(`${q.id}: flag must be short text`);
    // A v2 collected item is shown for its location only: no steps, Teach line or key.
    const collected = v2 && q.collected === true;
    if (v2) errs.push(...questionV2Problems(q));
    if (q.patternTable !== undefined) {
      const p = patternTableProblem(q.patternTable);
      if (p) errs.push(`${q.id}: ${p}`);
      if (!v2) errs.push(`${q.id}: patternTable needs schema ${STUDY_SHEET_SCHEMA_V2}`);
    }
    if (q.modelAnswer !== undefined && !v2) errs.push(`${q.id}: modelAnswer needs schema ${STUDY_SHEET_SCHEMA_V2}`);
    if (q.translation !== undefined && !v2) errs.push(`${q.id}: translation needs schema ${STUDY_SHEET_SCHEMA_V2}`);
    for (const f of ["code", "predict"] as const) if (q[f] !== undefined && !v2) errs.push(`${q.id}: ${f} needs schema ${STUDY_SHEET_SCHEMA_V2}`);
    if ((q.table as FillTable | undefined)?.trace !== undefined && !v2) errs.push(`${q.id}: a trace table needs schema ${STUDY_SHEET_SCHEMA_V2}`);
    if (!collected && (!Array.isArray(q.steps) || !q.steps.length)) errs.push(`${q.id}: at least one step is required`);
    if (!collected && (!isStr(q.teach, 4000) || !q.teach)) errs.push(`${q.id}: a Teach line is required`);
    if (Array.isArray(q.steps) && !q.steps.every((t) => isStr(t, 8000))) errs.push(`${q.id}: steps must be text`);
    if (q.readings !== undefined && !Array.isArray(q.readings)) errs.push(`${q.id}: readings must be a list`);
    for (const r of Array.isArray(q.readings) ? q.readings : []) if (![r?.reading, r?.steps, r?.answer].every((t) => isStr(t, 2000) && t)) errs.push(`${q.id}: every reading needs reading, steps and answer`);
    for (const v of q.visual === undefined ? [] : Array.isArray(q.visual) ? q.visual : [q.visual]) {
      const p = visualProblem(v);
      if (p) errs.push(`${q.id}: ${p}`);
    }
  }
  return errs;
}

// ---------- text ----------
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** What was written about a kind of question, each part with its name. */
export const lessonParts = (L: SheetStyle["lesson"]) =>
  ([["The idea.", L.idea], ["Spot it.", L.spot], ["The move.", L.move], ["Why it works.", L.why], ["Trap.", L.trap]] as const).filter(([, text]) => text !== NOT_WRITTEN);
const lessonLines = (L: SheetStyle["lesson"]) => lessonParts(L).map(([name, text]) => `<p><b>${name}</b> ${inline(text)}</p>`).join("");
/** Escape, then allow **bold** and *italic* only. */
export const inline = (t: string) =>
  esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<i>$2</i>");
const capt = (t?: string) => (t ? `<div class="cap">${esc(t)}</div>` : "");
const comb = (n: number, k: number) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};
const fmt = (n: number) => n.toLocaleString("en-US");
const hasPair = (list: [number, number][] | undefined, r: number, k: number) => !!list?.some(([a, b]) => a === r && b === k);

// ---------- visuals ----------
function latticeCounts(a: number, b: number, avoid?: [number, number]) {
  const dp = new Map<string, number>();
  const get = (x: number, y: number) => dp.get(`${x},${y}`) ?? 0;
  for (let x = 0; x <= a; x++)
    for (let y = 0; y <= b; y++)
      dp.set(`${x},${y}`, avoid && avoid[0] === x && avoid[1] === y ? 0 : x === 0 && y === 0 ? 1 : get(x - 1, y) + get(x, y - 1));
  return get;
}

export function renderVisual(v: Visual): string {
  switch (v.kind) {
    case "pascal": {
      let h = '<div class="pt">';
      for (let r = 0; r < v.rows; r++) {
        h += '<div class="prow">' + (v.label ? `<i>row ${r}</i>` : "");
        for (let k = 0; k <= r; k++)
          h += `<span class="c${hasPair(v.hl, r, k) ? " hl" : ""}${hasPair(v.res, r, k) ? " res" : ""}">${comb(r, k)}</span>`;
        h += "</div>";
      }
      return h + "</div>" + capt(v.caption);
    }
    case "lattice": {
      const { a, b } = v;
      const cell = Math.max(a, b) <= 7 ? 40 : 34;
      const pad = 24;
      const W = a * cell + 2 * pad;
      const H = b * cell + 2 * pad;
      const X = (x: number) => pad + x * cell;
      const Y = (y: number) => pad + (b - y) * cell;
      const get = latticeCounts(a, b, v.avoid);
      let s = `<svg viewBox="0 0 ${W} ${H}" width="${Math.min(W, 330)}" class="lat">`;
      for (const [x0, y0, x1, y1, col] of v.boxes ?? [])
        s += `<rect x="${X(x0)}" y="${Y(y1)}" width="${(x1 - x0) * cell}" height="${(y1 - y0) * cell}" fill="${esc(col)}" opacity=".35"/>`;
      for (let x = 0; x <= a; x++) s += `<line x1="${X(x)}" y1="${Y(0)}" x2="${X(x)}" y2="${Y(b)}" stroke="#bbb"/>`;
      for (let y = 0; y <= b; y++) s += `<line x1="${X(0)}" y1="${Y(y)}" x2="${X(a)}" y2="${Y(y)}" stroke="#bbb"/>`;
      if (v.path) s += `<polyline fill="none" stroke="#d9480f" stroke-width="3.5" points="${v.path.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}"/>`;
      for (let x = 0; x <= a; x++)
        for (let y = 0; y <= b; y++) {
          if (v.nums) {
            const bad = !!v.avoid && v.avoid[0] === x && v.avoid[1] === y;
            const n = get(x, y);
            s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.round(cell * 0.36)}" fill="${bad ? "#ffc9c9" : "#e7f0fb"}" stroke="#4a6fa5"/><text x="${X(x)}" y="${Y(y) + 3.5}" text-anchor="middle" font-size="${n > 999 ? 8 : 9.5}">${bad ? "X" : n}</text>`;
          } else s += `<circle cx="${X(x)}" cy="${Y(y)}" r="3.2" fill="#4a6fa5"/>`;
        }
      if (v.mark) s += `<circle cx="${X(v.mark[0])}" cy="${Y(v.mark[1])}" r="9" fill="none" stroke="#d9480f" stroke-width="3"/>`;
      s += `<text x="${X(0) - 4}" y="${Y(0) + 18}" font-size="10" text-anchor="end">(0,0)</text><text x="${X(a) + 4}" y="${Math.round(Y(b) - (v.nums ? cell * 0.4 + 4 : 8))}" font-size="10">(${a},${b})</text></svg>`;
      return s + capt(v.caption);
    }
    case "venn2": {
      const [la, lb] = v.labels ?? ["A", "B"];
      let s =
        '<svg viewBox="0 0 300 150" width="260" class="venn"><rect x="2" y="2" width="296" height="146" fill="none" stroke="#888"/>' +
        '<circle cx="115" cy="75" r="55" fill="#5b8def" opacity=".35" stroke="#2b5bd7"/><circle cx="185" cy="75" r="55" fill="#f08c00" opacity=".35" stroke="#b36b00"/>';
      s += `<text x="85" y="78" text-anchor="middle" font-size="13">${v.nA - v.both}</text><text x="150" y="78" text-anchor="middle" font-size="13" font-weight="700">${v.both}</text><text x="215" y="78" text-anchor="middle" font-size="13">${v.nB - v.both}</text>`;
      s += `<text x="70" y="26" font-size="11">${esc(la)}</text><text x="218" y="26" font-size="11">${esc(lb)}</text>`;
      if (v.total !== undefined)
        s += `<text x="270" y="140" text-anchor="end" font-size="13">${v.total - (v.nA + v.nB - v.both)}</text><text x="270" y="126" text-anchor="end" font-size="9" fill="#555">neither</text>`;
      return s + "</svg>" + capt(v.caption);
    }
    case "venn3": {
      let s = '<svg viewBox="0 0 300 220" width="250" class="venn"><rect x="2" y="2" width="296" height="216" fill="none" stroke="#888"/>';
      for (const [cx, cy, c] of [[120, 85, "#5b8def"], [180, 85, "#f08c00"], [150, 135, "#2f9e44"]] as const)
        s += `<circle cx="${cx}" cy="${cy}" r="58" fill="${c}" opacity=".3" stroke="${c}"/>`;
      const T = (x: number, y: number, t: string, bold = false) =>
        `<text x="${x}" y="${y}" text-anchor="middle" font-size="10"${bold ? ' font-weight="700"' : ""}>${t}</text>`;
      s += T(92, 70, "A only") + T(208, 70, "B only") + T(150, 172, "C only") + T(150, 66, "A∩B") + T(112, 118, "A∩C") + T(188, 118, "B∩C") + T(150, 98, "A∩B∩C", true);
      s += '<text x="20" y="22" font-size="11">A</text><text x="278" y="22" font-size="11">B</text><text x="20" y="206" font-size="11">C</text>';
      return s + "</svg>" + capt(v.caption);
    }
    case "sticks": {
      let h = '<div class="stk">';
      for (const ch of v.pattern) h += ch === "*" ? '<span class="stone"></span>' : ch === "|" ? '<span class="stick"></span>' : "";
      return h + "</div>" + capt(v.caption);
    }
    case "slots": {
      const sep = v.join === "plus" ? "+" : "×";
      let h = '<div class="slots">';
      v.items.forEach(([lab, n], i) => {
        if (n === null) h += `<span class="x">${esc(lab)}</span>`;
        else if (lab === "-") h += '<span class="x">-</span>';
        else h += (i && v.join !== "plus" ? `<span class="x">${sep}</span>` : "") + `<span class="sl"><b>${fmt(n)}</b><i>${esc(lab)}</i></span>`;
      });
      return h + "</div>" + capt(v.caption);
    }
    case "bits": {
      let h = '<div class="bits">';
      for (const ch of v.pattern) h += `<span class="${ch === "0" || ch === "1" ? "fx" : "fr"}">${esc(ch)}</span>`;
      return h + "</div>" + capt(v.caption);
    }
    case "bars": {
      const n = v.values.length;
      const m = Math.max(...v.values, 1);
      const W = 300;
      const H = 120;
      const bw = W / n;
      let s = `<svg viewBox="0 0 ${W} ${H + 24}" width="280" class="bar">`;
      v.values.forEach((val, i) => {
        const hh = ((H - 18) * val) / m;
        const col = v.highlight?.includes(i) ? "#2b8a3e" : "#adb5bd";
        s += `<rect x="${i * bw + 3}" y="${H - hh}" width="${bw - 6}" height="${hh}" fill="${col}"/><text x="${i * bw + bw / 2}" y="${H - hh - 3}" font-size="${n > 9 ? 8 : 9}" text-anchor="middle">${val}</text><text x="${i * bw + bw / 2}" y="${H + 11}" font-size="9" text-anchor="middle">${i}</text>`;
      });
      s += `<text x="${W / 2}" y="${H + 23}" font-size="9" text-anchor="middle" fill="#555">${esc(v.title ?? "")}</text></svg>`;
      return s + capt(v.caption);
    }
    case "table": {
      const td = (c: Cell, head = false) => {
        const tag = head ? "th" : "td";
        if (typeof c === "object") return `<${tag}${c.hl ? ' class="hl"' : ""}>${esc(c.t)}</${tag}>`;
        return `<${tag}>${esc(String(c))}</${tag}>`;
      };
      let h = `<table class="vt${v.size ? " " + (v.size === "grid" ? "dice" : v.size) : ""}">`;
      if (v.head) h += "<tr>" + v.head.map((x) => `<th>${esc(x)}</th>`).join("") + "</tr>";
      for (const r of v.rows) h += "<tr>" + r.map((c, i) => td(c, !!v.rowHeads && i === 0)).join("") + "</tr>";
      return h + "</table>" + capt(v.caption);
    }
    case "circle": {
      let s = '<svg viewBox="0 0 200 200" width="190" class="circ"><circle cx="100" cy="100" r="42" fill="#f1e4cf" stroke="#a67c52"/>';
      for (let i = 0; i < v.n; i++) {
        const ang = (2 * Math.PI * i) / v.n - Math.PI / 2;
        const x = Math.round(100 + 68 * Math.cos(ang));
        const y = Math.round(100 + 68 * Math.sin(ang));
        s += `<circle cx="${x}" cy="${y}" r="13" fill="${i === 0 ? "#d9480f" : "#e7f0fb"}" stroke="#4a6fa5"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" fill="${i === 0 ? "#fff" : "#000"}">${i ? i + 1 : "P"}</text>`;
      }
      return s + '<text x="100" y="104" text-anchor="middle" font-size="10">table</text></svg>' + capt(v.caption);
    }
    case "chips": {
      let h = '<div class="chips">';
      for (const c of v.items) {
        const o = typeof c === "string" ? { t: c } : c;
        h += `<span${o.bg ? ` style="background:${esc(o.bg)}"` : ""}>${esc(o.t)}</span>`;
      }
      return h + "</div>" + capt(v.caption);
    }
    case "split":
      return (
        `<div class="deck"><div class="dm"><b>${v.a.n}</b> ${esc(v.a.text)}</div><div class="dn"><b>${v.b.n}</b> ${esc(v.b.text)}</div></div>` + capt(v.caption)
      );
    case "nested":
      return (
        `<div class="nest o">${esc(v.outer)}<div class="nest m">${esc(v.mid)}<div class="nest n">${esc(v.inner)}</div></div></div>` + capt(v.caption)
      );
    case "caption":
      return capt(v.text);
  }
}
const renderVisuals = (v: Visual | Visual[]) => (Array.isArray(v) ? v : [v]).map(renderVisual).join("");

// ---------- cards ----------
export function renderReadings(rs: Reading[]): string {
  return (
    '<p class="rh">Possible readings</p><table class="rd"><tr><th>Reading</th><th>Steps</th><th>Answer</th></tr>' +
    rs.map((r) => `<tr><td>${inline(r.reading)}</td><td>${inline(r.steps)}</td><td><b>${inline(r.answer)}</b></td></tr>`).join("") +
    "</table>"
  );
}

export function renderQuestion(q: SheetQuestion): string {
  const steps = q.steps.filter((s) => s !== NOT_WRITTEN).map((s) => `<p>${inline(s)}</p>`).join("");
  const readings = q.readings?.length ? renderReadings(q.readings) : "";
  const teach = q.teach === NOT_WRITTEN ? "" : `<p class="teach"><b>Teach:</b> ${inline(q.teach)}</p>`;
  const wide = !!q.readings?.length;
  const vis = q.visual ? `<div class="vis"${wide ? ' style="flex:0 0 30%"' : ""}>${renderVisuals(q.visual)}</div>` : "";
  const flag = q.flag ? `<span class="fg">⚠ ${esc(q.flag)}</span>` : "";
  return (
    `<div class="q${q.flag ? " fl" : ""}" id="${esc(q.id)}"><div class="qh"><span class="id">${esc(q.id)}</span>${inline(q.prompt)}${flag}</div>` +
    `<div class="body"><div class="txt"${wide ? ' style="flex:1 1 100%"' : ""}>${steps}${readings}${teach}</div>${vis}</div></div>`
  );
}

const CSS = `@media screen{body{max-width:8.4in;margin:0 auto;padding:.4in .5in;background:#fff}}
@page{size:letter;margin:.55in .6in}*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:10pt/1.38 -apple-system,Helvetica,Arial,sans-serif;color:#1c1c1c}
h1{font-size:20pt;margin:0 0 4pt}h2{font-size:14pt;margin:16pt 0 6pt;padding:4pt 8pt;background:#e3ecf8;border-left:5pt solid #2b5bd7;break-after:avoid}
.sub{color:#555;font-size:9pt;margin-bottom:8pt}.prov{color:#555;font-size:8pt;margin:0 0 8pt}
.lesson{border:1.2pt solid #2b5bd7;background:#f4f8fe;border-radius:6pt;padding:7pt 10pt;margin:6pt 0 10pt;break-inside:avoid;font-size:9.5pt}
.lesson p{margin:2pt 0}.lesson b{color:#1b3f9e}
.q{border:.8pt solid #c9c9c9;border-radius:6pt;padding:6pt 9pt;margin:7pt 0;break-inside:avoid}
.q.fl{border-color:#e8590c;background:#fff8f2}
.qh{font-weight:600}.qh .id{background:#2b5bd7;color:#fff;border-radius:4pt;padding:0 5pt;margin-right:5pt}
.fg{display:inline-block;background:#ffe3d1;color:#a63c06;border-radius:4pt;padding:0 5pt;margin-left:5pt;font-size:8pt;font-weight:600}
.body{display:flex;flex-wrap:wrap;gap:12pt;align-items:center}.txt{flex:1 1 55%}.vis{flex:0 0 42%;text-align:center}
.txt p{margin:2pt 0}.txt p.teach{color:#0b3b5c;background:#eef6fb;border-radius:4pt;padding:2pt 6pt;margin-top:4pt}
.cap{font-size:8pt;color:#555;margin-top:2pt}
.pt{display:inline-block}.prow{display:flex;justify-content:center;position:relative;margin:1pt 0}.prow i{position:absolute;left:-30pt;font-size:7pt;color:#888;top:4pt;font-style:normal}
.c{min-width:22pt;height:20pt;line-height:20pt;text-align:center;font-size:8.5pt;margin:0 1pt;border-radius:10pt;background:#eef1f5}.c.hl{background:#ffd43b;font-weight:700}.c.res{background:#69db7c;font-weight:700}
.stk{display:flex;flex-wrap:wrap;gap:3pt;justify-content:center;align-items:center}.stone{width:14pt;height:14pt;border-radius:7pt;background:#2b5bd7}.stick{width:4pt;height:20pt;background:#d9480f;border-radius:2pt}
.slots{display:flex;flex-wrap:wrap;gap:3pt;align-items:center;justify-content:center}.sl{border:1pt solid #4a6fa5;background:#e7f0fb;border-radius:4pt;min-width:26pt;text-align:center;padding:1pt 3pt}.sl b{display:block;font-size:11pt}.sl i{display:block;font-size:6.5pt;color:#555;font-style:normal}.x{color:#888}
.bits{display:flex;justify-content:center;gap:2pt}.bits span{width:15pt;height:19pt;line-height:19pt;text-align:center;border-radius:3pt;font-family:Menlo,monospace;font-size:10pt}.fx{background:#2b5bd7;color:#fff}.fr{background:#e9ecef;color:#868e96}
table.vt{border-collapse:collapse;margin:0 auto;font-size:8.5pt}.vt td,.vt th{border:.6pt solid #aaa;padding:1.5pt 5pt}.vt th{background:#eef1f5}.vt td.hl{background:#ffd43b;font-weight:700}.vt.sm{font-size:7.5pt}.vt.dice td,.vt.dice th{width:17pt;text-align:center}
.chips{display:flex;flex-wrap:wrap;gap:4pt;justify-content:center;margin-bottom:3pt}.chips span{background:#e7f0fb;border:.6pt solid #4a6fa5;border-radius:10pt;padding:0 6pt;font-family:Menlo,monospace;font-size:8.5pt}
.deck{display:flex;gap:6pt}.dm,.dn{padding:5pt;border-radius:5pt;font-size:9pt}.dm{background:#ffd8d8;flex:13}.dn{background:#e9ecef;flex:39}
.nest{border:1.2pt solid;border-radius:8pt;padding:6pt;font-size:8.5pt}.nest.o{border-color:#4a6fa5;background:#eef3fb}.nest.m{border-color:#d9480f;background:#fff1e8;margin:4pt}.nest.n{border-color:#2b8a3e;background:#e6f6ea;padding:4pt;margin:3pt}
table.rd{border-collapse:collapse;width:100%;font-size:8.8pt;margin:3pt 0}.rd td,.rd th{border:.6pt solid #bbb;padding:2pt 5pt;vertical-align:top;text-align:left}.rd th{background:#e3ecf8}.rd td:last-child{white-space:nowrap}.rh{font-weight:700;color:#a63c06;margin-top:4pt!important}
table.fl{border-collapse:collapse;font-size:9pt;width:100%}.fl td,.fl th{border:.6pt solid #bbb;padding:2pt 5pt;text-align:left}.fl th{background:#ffe8d6}
`;

// ---------- v2 print: questions first, answers in their own section ----------
const CSS_V2 = `.ref{display:inline-block;background:#eef1f5;color:#333;border-radius:4pt;padding:0 5pt;margin-right:5pt;font-size:8pt;font-weight:400}
.ansline{margin:4pt 0 0;color:#555}.ansline span{display:inline-block;min-width:1.6in;border-bottom:.8pt solid #888}
.coll{color:#a63c06;font-size:8.5pt;margin:3pt 0 0}.vt td.ask{min-width:28pt}.vt td.ask.key{background:#d3f9d8;font-weight:700}
.ans{border-left:3pt solid #2b5bd7;padding:2pt 8pt;margin:6pt 0;break-inside:avoid}.ans .key{font-weight:700}.ans p{margin:2pt 0}
.cd{margin:4pt 0}.cd .cl{font-size:8pt;color:#555}.cd pre{white-space:pre-wrap;overflow-wrap:anywhere;font:8.5pt/1.35 ui-monospace,Menlo,monospace;border:.8pt solid #888;padding:3pt 6pt;margin:2pt 0}
.outbox{border:.8pt solid #888;min-height:.8in;margin:3pt 0}.ans pre{white-space:pre-wrap;overflow-wrap:anywhere;font:8.5pt/1.35 ui-monospace,Menlo,monospace;margin:2pt 0}
.ans p.teach{color:#0b3b5c;background:#eef6fb;border-radius:4pt;padding:2pt 6pt}.rdlist{margin:2pt 0 0 14pt;padding:0}`;

/** The source's own label and page, e.g. "Review 3 · p. 2". */
export const refText = (r?: ItemRef) => (r ? [r.label, r.page !== undefined ? `p. ${r.page}` : "", r.locator ?? ""].filter(Boolean).join(" · ") : "");

/** A key in words, for print and for the guide's reveal. */
export function checkKeyText(c: CheckSpec): string {
  const src = c.key === "printed" ? "printed key" : "computed key";
  if (c.kind === "numeric") return `${c.answer}${c.unit ? " " + c.unit : ""}${c.tolerance ? ` (± ${c.tolerance})` : ""} · ${src}`;
  if (c.kind === "expression") return `${c.answer} · ${src}`;
  return `${c.accepted[0]}${c.accepted.length > 1 ? ` (also: ${c.accepted.slice(1).join(", ")})` : ""} · ${src}`;
}

/** Print shows every cell: hiding is a screen-only recall aid. */
export function renderPatternTable(t: PatternTable): string {
  return (
    '<table class="vt"><tr>' + t.head.map((x) => `<th>${esc(x)}</th>`).join("") + "</tr>" +
    t.rows.map((r) => "<tr>" + r.map((c) => `<td>${esc(c)}</td>`).join("") + "</tr>").join("") + "</table>" + capt(t.caption)
  );
}

/** Print shows the listing as plain escaped text in a wrapping monospace box. */
export const renderCode = (c: CodeListing) => `<div class="cd"><span class="cl">${esc(c.language)}</span><pre>${esc(c.text)}</pre></div>`;

export function renderFillTable(t: FillTable, withKey: boolean): string {
  const cell = (c: FillCell) =>
    typeof c === "object"
      ? `<td class="ask${withKey ? " key" : ""}">${withKey ? esc(String(c.ask)) : ""}</td>`
      : `<td>${esc(String(c))}</td>`;
  return (
    '<table class="vt"><tr>' + t.head.map((x) => `<th>${esc(x)}</th>`).join("") + "</tr>" +
    t.rows.map((r) => "<tr>" + r.map(cell).join("") + "</tr>").join("") + "</table>" + capt(t.caption)
  );
}

function renderQuestionV2(q: SheetQuestion): string {
  const ref = q.ref ? `<span class="ref">${esc(refText(q.ref))}</span>` : "";
  const flag = q.flag ? `<span class="fg">⚠ ${esc(q.flag)}</span>` : "";
  const vis = q.visual ? `<div class="vis">${renderVisuals(q.visual)}</div>` : "";
  let body = "";
  if (q.collected) body = '<p class="coll">Collected work. This guide does not solve or key it.</p>';
  else {
    if (q.code) body += renderCode(q.code);
    if (q.predict) body += '<p class="ansline">Output:</p><div class="outbox"></div>';
    if (q.table) body += renderFillTable(q.table, false);
    if (q.patternTable) body += renderPatternTable(q.patternTable);
    if (q.modelAnswer) body += '<p class="ansline">Your answer: <span>&nbsp;</span></p>';
    if (q.translation) {
      const t = q.translation;
      body += `<p><b>Translate${t.from ? ` (${esc(t.from)}` + (t.to ? ` to ${esc(t.to)}` : "") + ")" : ""}.</b> <span${t.from ? ` lang="${esc(t.from)}"` : ""}>${esc(t.source)}</span></p>`;
      body += '<p class="ansline">Your translation: <span>&nbsp;</span></p>';
    }
    if (q.readings?.length)
      body += `<p class="rh">Possible readings</p><ol class="rdlist">${q.readings.map((r) => `<li>${inline(r.reading)}</li>`).join("")}</ol>`;
    if (q.check || q.readings?.some((r) => r.check)) body += '<p class="ansline">Answer: <span>&nbsp;</span></p>';
  }
  return (
    `<div class="q${q.flag ? " fl" : ""}" id="${esc(q.id)}"><div class="qh"><span class="id">${esc(q.id)}</span>${ref}${inline(q.prompt)}${flag}</div>` +
    `<div class="body"><div class="txt">${body}</div>${vis}</div></div>`
  );
}

function renderAnswerV2(q: SheetQuestion): string {
  if (q.collected) return "";
  let h = `<div class="ans"><p><b>${esc(q.id)}</b>${q.ref ? ` (${esc(refText(q.ref))})` : ""}</p>`;
  h += q.steps.map((s) => `<p>${inline(s)}</p>`).join("");
  if (q.table) h += renderFillTable(q.table, true);
  if (q.predict) h += `<p><b>Expected output</b> (${q.predict.key === "printed" ? "printed key" : "computed key"}, code not run):</p><pre>${esc(normalizeOutput(q.predict.expected))}</pre>`;
  if (q.readings?.length) h += renderReadings(q.readings);
  if (q.modelAnswer)
    h += `<p><b>Model answer.</b> ${inline(q.modelAnswer.text)}</p><p><b>Required parts.</b></p><ul>${q.modelAnswer.checklist.map((c) => `<li>${inline(c)}</li>`).join("")}</ul>`;
  if (q.translation) {
    const t = q.translation;
    h += `<p><b>Required patterns.</b></p><ul>${t.required.map((r) => `<li>${esc(r.label)}: <span${t.to ? ` lang="${esc(t.to)}"` : ""}>${esc(r.pattern.join(" … "))}</span></li>`).join("")}</ul>`;
    if (t.model) h += `<p><b>Model translation.</b> <span${t.to ? ` lang="${esc(t.to)}"` : ""}>${esc(t.model)}</span></p>`;
  }
  if (q.check) h += `<p class="key">Key: ${esc(checkKeyText(q.check))}</p>`;
  return h + (q.teach === NOT_WRITTEN ? "" : `<p class="teach"><b>Teach:</b> ${inline(q.teach)}</p>`) + "</div>";
}

function renderStudySheetV2(sheet: StudySheet): string {
  const src = sheet.source;
  const prov = [src.author, src.file, src.posted ? `posted ${src.posted}` : "", src.retrieved ? `retrieved ${src.retrieved}` : ""].filter(Boolean).map((t) => esc(t!)).join(" · ");
  let h = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sheet.title)}</title><style>${CSS}${CSS_V2}</style></head><body>`;
  h += `<h1>${esc(sheet.title)}</h1>`;
  if (sheet.subtitle) h += `<div class="sub">${esc(sheet.subtitle)}</div>`;
  h += `<div class="prov">Source: ${esc(src.label)}${src.note ? ". " + esc(src.note) : ""}${prov ? `<br>${prov}` : ""}</div>`;
  if (sheet.readFirst?.rows.length) {
    h += `<h2>${esc(sheet.readFirst.title)}</h2><table class="fl"><tr><th>Q</th><th>Issue</th><th>What to do</th></tr>`;
    for (const r of sheet.readFirst.rows) h += `<tr><td>${esc(r.questions)}</td><td>${inline(r.issue)}</td><td>${inline(r.action)}</td></tr>`;
    h += "</table>";
  }
  const grouped = sheet.styles.map((st, i) => ({ st, i, qs: sheet.questions.filter((q) => q.style === st.id) })).filter((g) => g.qs.length);
  for (const { st, i, qs } of grouped) {
    const L = st.lesson;
    h += `<h2>Style ${st.number ?? i + 1}: ${esc(st.name)} <span style="font-weight:400;font-size:9pt">(${qs.map((q) => esc(q.id)).join(", ")})</span></h2>`;
    if (lessonParts(L).length) h += `<div class="lesson">${lessonLines(L)}</div>`;
    for (const q of qs) h += renderQuestionV2(q);
  }
  h += '<h2 style="break-before:page">Answers and worked steps</h2>';
  for (const { qs } of grouped) for (const q of qs) h += renderAnswerV2(q);
  return h + "</body></html>";
}

/** One question's picture as a standalone document, for an interactive guide's sandboxed frame. */
export const visualDocument = (v: Visual | Visual[]) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}body{max-width:none;margin:0;padding:4px}</style></head><body><div class="vis">${renderVisuals(v)}</div></body></html>`;

export function renderStudySheetHtml(sheet: StudySheet): string {
  const errs = validateStudySheet(sheet);
  if (errs.length) throw new Error("Invalid study sheet:\n- " + errs.join("\n- "));
  if (isSheetV2(sheet)) return renderStudySheetV2(sheet);
  let h = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sheet.title)}</title><style>${CSS}</style></head><body>`;
  h += `<h1>${esc(sheet.title)}</h1>`;
  if (sheet.subtitle) h += `<div class="sub">${esc(sheet.subtitle)}</div>`;
  h += `<div class="prov">Source: ${esc(sheet.source.label)}${sheet.source.note ? ". " + esc(sheet.source.note) : ""}</div>`;
  if (sheet.readFirst?.rows.length) {
    h += `<h2>${esc(sheet.readFirst.title)}</h2><table class="fl"><tr><th>Q</th><th>Issue</th><th>What to do</th></tr>`;
    for (const r of sheet.readFirst.rows) h += `<tr><td>${esc(r.questions)}</td><td>${inline(r.issue)}</td><td>${inline(r.action)}</td></tr>`;
    h += "</table>";
  }
  sheet.styles.forEach((st, i) => {
    const qs = sheet.questions.filter((q) => q.style === st.id);
    if (!qs.length) return;
    const L = st.lesson;
    h += `<h2>Style ${st.number ?? i + 1}: ${esc(st.name)} <span style="font-weight:400;font-size:9pt">(${qs.map((q) => esc(q.id)).join(", ")})</span></h2>`;
    if (lessonParts(L).length) h += `<div class="lesson">${lessonLines(L)}</div>`;
    for (const q of qs) h += renderQuestion(q);
  });
  return h + "</body></html>";
}

/**
 * Parse a model-drafted sheet. The model supplies only title, styles, questions
 * (and optional subtitle/readFirst); identity and provenance are set here, and
 * every question must cite a selected source or note.
 */
export function parseStudySheetDraft(
  value: unknown,
  ctx: { id: string; label: string; sourceIds: string[]; noteIds: string[] },
): StudySheet {
  const o = value as Record<string, unknown>;
  const allowed = ["title", "subtitle", "readFirst", "styles", "questions"];
  if (!o || typeof o !== "object" || Array.isArray(o) || Object.keys(o).some((k) => !allowed.includes(k)))
    throw new Error("Unknown or executable fields in generated study sheet.");
  const qAllowed = ["id", "style", "prompt", "steps", "teach", "flag", "readings", "visual", "sourceId", "noteId"];
  const qs = o.questions;
  if (!Array.isArray(qs) || !qs.length || qs.length > 30) throw new Error("A study sheet needs 1 to 30 questions.");
  if (!Array.isArray(o.styles) || !o.styles.length || o.styles.length > 12) throw new Error("A study sheet needs 1 to 12 question styles.");
  for (const q of qs as Record<string, unknown>[]) {
    if (!q || typeof q !== "object" || Object.keys(q).some((k) => !qAllowed.includes(k))) throw new Error("Unknown or executable fields in a generated question.");
    const sid = typeof q.sourceId === "string" ? q.sourceId : "";
    const nid = typeof q.noteId === "string" ? q.noteId : "";
    if (!(sid && ctx.sourceIds.includes(sid)) && !(nid && ctx.noteIds.includes(nid)))
      throw new Error(`Question ${String(q.id)} needs a selected source or note reference.`);
  }
  const sheet = {
    ...(o as object),
    schema: STUDY_SHEET_SCHEMA,
    id: ctx.id,
    source: { label: ctx.label, note: "AI draft from the selected material. Unverified until you review it; not an instructor or publisher key." },
  } as StudySheet;
  const errs = validateStudySheet(sheet);
  if (errs.length) throw new Error("Generated study sheet is invalid: " + errs.slice(0, 5).join("; "));
  return sheet;
}
