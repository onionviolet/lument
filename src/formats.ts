// One entry per question format: its grading rule, family, labels, blank shape,
// key validation, grading, completeness and how answers read back. Adding a
// format to ChoiceFormat is a compile error here until every part is supplied.
// Formats in one family share implementations; the entry picks them.
// This module imports only types from assessment.ts, so there is no load cycle.
import type { ChoiceFormat, ChoiceItem, ChoiceRule } from "./assessment";
import { id } from "./model";
import { markedBefore, plainMarks, sameUnits } from "./typed-text";
import { equivalentPolynomials, polynomialCoefficients, POLYNOMIAL_DEGREE } from "./polynomial";

export const str = (v: any) => typeof v === "string";
export const nonempty = (v: any) => str(v) && !!v.trim();
export const unique = (xs: any[]) => new Set(xs).size === xs.length;
export const strings = (v: any) => Array.isArray(v) && v.every(str);
const obj = (v: any) => !!v && typeof v === "object" && !Array.isArray(v);
export function fields(v: any, allowed: string[]) {
  if (!obj(v) || Object.keys(v).some((k) => !allowed.includes(k)))
    throw new Error("Unsupported fields in assessment object.");
}
// Case and whitespace folding only. Meaningful punctuation/operators are preserved.
export const optionText = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
/** Whether a typed answer says what the accepted one says. */
export const sameText = (accepted: string, typed: string) =>
  optionText(plainMarks(accepted)) === optionText(plainMarks(typed)) && sameUnits(accepted, typed);
// key = [value, tolerance], options = [unit]. Plain decimals only, no thousands marks.
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
export const parseNumber = (x: unknown) =>
  typeof x === "string" && NUMBER.test(x.trim()) ? Number(x.trim()) : undefined;
export const typedNumber = (x: string | undefined) => parseNumber(x === undefined ? x : plainMarks(x));
export function imagePercent(value: string | undefined): number | undefined {
  const number = parseNumber(value);
  return number !== undefined && number >= 0 && number <= 100 ? number : undefined;
}
export function hotspotRegion(key: readonly string[]) {
  const [left, top, right, bottom] = key.map(imagePercent);
  if (left === undefined || top === undefined || right === undefined || bottom === undefined ||
      left >= right || top >= bottom) return;
  return { left, top, right, bottom };
}
export const MAX_MATRIX_SIDE = 5;
export function matrixSize(key: readonly string[]) {
  const dimension = (value: string | undefined) => {
    const n = parseNumber(value);
    return n !== undefined && Number.isInteger(n) && n >= 1 && n <= MAX_MATRIX_SIDE ? n : undefined;
  };
  const rows = dimension(key[0]), columns = dimension(key[1]);
  return rows && columns ? { rows, columns } : undefined;
}
function matrixNumber(text: string | undefined) {
  const value = plainMarks(text?.trim() ?? "");
  if (value.length > 128 || !Number.isFinite(parseNumber(value))) return;
  const [mantissa, exponent = "0"] = value.toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.replace(/^[+-]/, "").split(".");
  const significant = (whole + fraction).replace(/^0+/, "");
  if (!significant) return "0";
  const digits = significant.replace(/0+$/, "");
  const power = BigInt(exponent) + BigInt(significant.length - digits.length - fraction.length);
  return `${mantissa.startsWith("-") ? "-" : ""}${digits}e${power}`;
}
export const MAX_PLOT_POINTS = 8;
export const PLOT_LIMIT = 5;
export function plotCoordinate(value: string | undefined) {
  const n = typedNumber(value);
  return n !== undefined && Number.isInteger(n) && Math.abs(n) <= PLOT_LIMIT ? n : undefined;
}
function plotPoints(entries: string[]) {
  return Array.from({ length: Math.ceil(entries.length / 2) }, (_, index) => {
    const x = plotCoordinate(entries[index * 2]), y = plotCoordinate(entries[index * 2 + 1]);
    return x === undefined || y === undefined ? undefined : `${x}, ${y}`;
  });
}
function plottedSet(entries: string[]) {
  const points = plotPoints(entries);
  return points.every((point) => point !== undefined) && unique(points)
    ? new Set(points) : undefined;
}

export const UNIT_CONVERSION = "convert-v1";
const UNIT_GROUPS: Record<string, number>[] = [
  { mm: 0.001, cm: 0.01, m: 1, km: 1000 },
  { mg: 0.001, g: 1, kg: 1000 },
  { mL: 0.001, L: 1 },
  { ms: 0.001, s: 1, min: 60, h: 3600 },
];
const unitsFor = (unit: string): Record<string, number> | undefined =>
  UNIT_GROUPS.find((group) => Object.hasOwn(group, unit));
export const compatibleUnits = (unit: string) => Object.keys(unitsFor(unit.trim()) ?? {});

function convertedAnswer(q: ChoiceItem, text: string) {
  const target = q.options[0].text.trim();
  const value = plainMarks(text.normalize("NFC").trim());
  const bare = parseNumber(value);
  if (bare !== undefined) return Number.isFinite(bare) ? bare : undefined;
  const group = unitsFor(target);
  const suffix = /[A-Za-z]+$/.exec(value)?.[0];
  if (!group || !suffix || !Object.hasOwn(group, suffix)) return;
  const number = parseNumber(value.slice(0, -suffix.length));
  if (number === undefined) return;
  const converted = number * (group[suffix] / group[target]);
  return Number.isFinite(converted) ? converted : undefined;
}
// A typed answer may repeat the unit ("12 mL"); the unit is stripped before parsing.
export function numericAnswer(q: ChoiceItem, text: string) {
  if (q.format === "numeric" && q.key[2] === UNIT_CONVERSION)
    return convertedAnswer(q, text);
  return parseNumber(numberTyped(q, text));
}
function numberTyped(q: ChoiceItem, text: string) {
  const named = q.options[0]?.text ?? "", unit = optionText(plainMarks(named));
  const t = plainMarks(text.normalize("NFC").trim());
  return unit && optionText(t).endsWith(unit) && sameUnits("1 " + named, "1 " + t.slice(t.length - unit.length))
    ? t.slice(0, t.length - unit.length).trim()
    : t;
}
/** Within the tolerance, give or take only what a computer loses in storing numbers of this size. */
const nearEnough = (x: number, v: number, t: number, ...sizes: number[]) =>
  Number.isFinite(x) && Math.abs(x - v) <= t + 4 * Number.EPSILON * Math.max(Math.abs(x), Math.abs(v), ...sizes.filter(Number.isFinite).map(Math.abs));
/** Whether a saved mark is one an earlier Lumen gave. Until December 23, 2026 a curly quote or a long minus was wrong, a unit's
 * capitals didn't count, and before that a number also passed when off by a billionth, or by one in a billion. Such a mark stands as history. */
export const gaveBefore = (q: ChoiceItem, response: string[], mark: boolean) =>
  markedBefore(() => FORMATS[q.format].grade(q, response) === mark || (mark && passedBefore(q, response)));
function passedBefore(q: ChoiceItem, response: string[]) {
  if (q.format !== "numeric" && q.format !== "number-line") return false;
  const x = q.format === "numeric" ? numericAnswer(q, response[0] ?? "") : parseNumber(response[0]), [v, t] = q.key.map(Number);
  return x !== undefined && Math.abs(x - v) <= t + 1e-9 * Math.max(1, Math.abs(v));
}

const HIDDEN = "\u200B";
/**
 * The answer as it is stored: in a spelling that the version before December 23, 2026 marks the same way. That version
 * checks every saved mark against its own rules, and one it disagrees with would keep it from restoring any backup.
 * Right answers get plain quotes and minus signs, or the key's own; wrong ones get a mark at the end that isn't shown.
 * What was typed stays in the run, and `asTyped` gives it back. Read an attempt's answer through that.
 */
export function keptAnswer(q: ChoiceItem, response: string[], right: boolean): string[] {
  const agree = (r: string[]) => { try { return FORMATS[q.format].grade(q, r) === right && gradedBefore(q, r) === right; } catch { return false; } };
  if (agree(response)) return response;
  const micro = (s: string) => s.replace(/\u03BC/g, "\u00B5"), plain = response.map(plainMarks);
  const theirs = (typed: string) => q.options.find((o) => sameText(o.text, typed))?.text ?? typed;
  const cell = (s: string) => {
    const i = s.indexOf("="), row = s.slice(0, i + 1), typed = s.slice(i + 1);
    return i < 0 ? s : row + (q.options.find((o) => q.key.includes(row + o.id) && sameText(o.text, typed))?.text ?? typed);
  };
  const tries = right
    ? [plain, plain.map(micro), response.map(theirs), response.map(cell), ...(q.format === "numeric" ? [[numberTyped(q, response[0] ?? "")]] : [])]
    : [...response.map((_, i) => response.map((s, j) => (i === j ? s + HIDDEN : s))), response.map((s) => s + HIDDEN)];
  return tries.find(agree) ?? response;
}
/** The mark that version gives. */
const gradedBefore = (q: ChoiceItem, response: string[]) => markedBefore(() => {
  if (q.format !== "numeric" && q.format !== "number-line") return FORMATS[q.format].grade(q, response);
  const x = oneNumber(q, response), [v, t] = q.key.map(Number);
  return x !== undefined && Math.abs(x - v) <= t + 1e-9 * Math.max(1, Math.abs(v));
});

export type FormatFamily = "choice" | "classification" | "sequence" | "typed";
export interface FormatSpec {
  rule: ChoiceRule;
  family: FormatFamily;
  label: string;
  // The learner's own training mix (not the real exam mix).
  mix: number;
  // Checked against the official EMT specifications.
  nremt: boolean;
  // Accepted from a generated (AI) assessment draft.
  draftable: boolean;
  optionsError: string;
  // Fills a fresh item (already carrying two empty options) with this format's shape.
  blank: (q: ChoiceItem) => ChoiceItem;
  validateKey: (q: ChoiceItem) => void;
  // Called only after the item itself validated.
  grade: (q: ChoiceItem, response: string[]) => boolean;
  // Completion is about response shape, never correctness.
  complete: (q: ChoiceItem, response: string[]) => boolean;
  // Runner instruction above the answer area.
  wanted: (q: ChoiceItem) => string;
  // What the learner picked (or the key), as readable lines.
  lines: (q: ChoiceItem, response: string[]) => string[];
  // Number-key choice in the runner: the next response, or undefined when keys do nothing.
  pick: (q: ChoiceItem, response: string[], index: number) => string[] | undefined;
  // Keyboard hint under the runner.
  keys: string;
  // Which key editor the question form shows.
  editor: FormatEditor;
  editorHint: string;
  // Shown above the accepted-answer list.
  acceptedHint?: string;
  maxOptions: number;
  // The key a question starts with when the editor switches to this format.
  emptyKey: (options: ChoiceItem["options"]) => string[];
  // Editor wording for table formats.
  nouns?: TableNouns;
  // Label in the draft-request selects when it differs from `label`.
  draftLabel?: string;
  // Two options may carry the same text (accepted answers of different blanks).
  repeatOptionText?: boolean;
  // Positional keys carry different meaning if their entries are reordered.
  orderedKey?: boolean;
  // Part-by-part marks for the review, when option-level marks do not fit.
  review?: (q: ChoiceItem, response: string[]) => ReviewPart[];
}
export interface ReviewPart {
  ok: boolean;
  text: string;
}
// "custom" formats bring their own editor (FormatEditors.tsx) and start from `blank`.
export type FormatEditor = "options" | "table" | "accepted" | "numeric" | "custom";
export interface TableNouns {
  row: string;
  rowText: string;
  rowKey: string;
  rowWhy: string;
  addRow: string;
  option: string;
}

const bad = (m: string): never => {
  throw new Error(m);
};
const empty = () => ({ id: id(), text: "", rationale: "" });
const optionLabel = (q: ChoiceItem, oid: string) =>
  q.options.find((o) => o.id === oid)?.text ?? oid;

// Rows exist only on classification formats.
const noRows = (q: ChoiceItem) => {
  if (q.rows !== undefined) bad("Only classification formats have rows.");
};

// Choice and sequence formats key option IDs.
function keyOptionIds(q: ChoiceItem) {
  noRows(q);
  if (
    !strings(q.key) ||
    !q.key.length ||
    !unique(q.key) ||
    q.key.some((k) => !q.options.some((o) => o.id === k))
  )
    bad("Choose a valid key: one option for single choice, one or more otherwise.");
}
function optionResponse(q: ChoiceItem, response: string[]) {
  if (
    !strings(response) ||
    !unique(response) ||
    response.some((k) => !q.options.some((o) => o.id === k))
  )
    throw new Error("Response contains invalid or repeated option IDs.");
}
const exactSet = (q: ChoiceItem, response: string[]) => {
  optionResponse(q, response);
  return response.length === q.key.length && response.every((k) => q.key.includes(k));
};
const exactSequence = (q: ChoiceItem, response: string[]) => {
  optionResponse(q, response);
  return response.length === q.key.length && response.every((k, i) => k === q.key[i]);
};
const anyAnswer = (_q: ChoiceItem, response: string[]) =>
  response.length > 0 && response.some((x) => x.trim().length > 0);
const optionLines = (q: ChoiceItem, response: string[]) =>
  response.map((oid) => optionLabel(q, oid));
const noPick = () => undefined;
const noKey = () => [] as string[];
const KEYS = "Keys: 1–9 choose";
const CHOICE_HINT =
  "Choose the deliberate key below. Multiple response requires the exact selected set, with no partial credit. Option IDs follow their text when reordered.";
const choice = {
  family: "choice" as const,
  rule: "exact-set-v1" as const,
  optionsError: "Use 2–30 distinct options.",
  blank: (q: ChoiceItem) => q,
  grade: exactSet,
  lines: optionLines,
  keys: KEYS,
  editor: "options" as const,
  editorHint: CHOICE_HINT,
  maxOptions: 30,
  emptyKey: noKey,
};

// Sequence and matching items must not show their options in key order. A fixed hash of the
// item and option ids gives a stable shuffle, so resume and review match.
const hash = (t: string) => {
  let h = 2166136261;
  for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
export const displayOptions = (q: ChoiceItem) =>
  FORMATS[q.format].family === "sequence" || q.format === "matching"
    ? [...q.options].sort((a, b) => hash(q.id + a.id) - hash(q.id + b.id))
    : q.options;

function validateTable(q: ChoiceItem) {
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
    const hit = (q.key || []).filter((k) => str(k) && k.startsWith(r.id + "="));
    return hit.length === 1 && q.options.some((o) => r.id + "=" + o.id === hit[0])
      ? hit[0]
      : "";
  });
  if (!strings(q.key) || pairs.some((p) => !p) || q.key.length !== rows.length)
    bad("Choose exactly one column for every row of the options table.");
}
function gradeTable(q: ChoiceItem, response: string[]) {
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
  return response.length === q.key.length && response.every((k) => q.key.includes(k));
}
const table = {
  family: "classification" as const,
  rule: "exact-table-v1" as const,
  optionsError: "Use 2–30 distinct options.",
  blank: (q: ChoiceItem) => ({ ...q, rows: [empty(), empty()] }),
  validateKey: validateTable,
  grade: gradeTable,
  complete: (q: ChoiceItem, response: string[]) =>
    q.rows!.every((row) => response.some((x) => x.startsWith(row.id + "="))),
  lines: (q: ChoiceItem, response: string[]) =>
    response.map((r) => {
      const [row, col] = r.split("=");
      return `${blankLabel(q.rows?.find((x) => x.id === row)?.text ?? "")}: ${optionLabel(q, col)}`;
    }),
  pick: noPick,
  editor: "table" as const,
  emptyKey: noKey,
};

const sequence = {
  family: "sequence" as const,
  rule: "exact-sequence-v1" as const,
  optionsError: "Use 2–30 distinct options.",
  blank: (q: ChoiceItem) => ({ ...q, options: [...q.options, empty()] }),
  grade: exactSequence,
  lines: optionLines,
  pick: (q: ChoiceItem, response: string[], index: number) => {
    const free = displayOptions(q).filter((o) => !response.includes(o.id));
    return free[index] ? [...response, free[index].id] : undefined;
  },
  keys: KEYS,
  editor: "options" as const,
  maxOptions: 30,
  emptyKey: noKey,
};

// One typed response; the key lists every accepted answer option.
function validateAccepted(q: ChoiceItem) {
  noRows(q);
  if (
    !strings(q.key) ||
    q.key.length !== q.options.length ||
    !unique(q.key) ||
    q.key.some((k) => !q.options.some((o) => o.id === k))
  )
    bad("A fill-in-the-blank key lists every accepted answer.");
}
const oneText = (response: string[]) => {
  if (!strings(response) || response.length > 1)
    throw new Error("A fill-in-the-blank response is one piece of text.");
};
// The key itself (not a copy) asks for the accepted answers by ID.
const textLines = (q: ChoiceItem, response: string[]) =>
  response !== q.key ? response : optionLines(q, response);
const accepted = {
  family: "typed" as const,
  optionsError: "Give 1–30 distinct accepted answers.",
  blank: (q: ChoiceItem) => ({ ...q, options: [empty()] }),
  validateKey: validateAccepted,
  lines: textLines,
  pick: noPick,
  keys: KEYS,
  editor: "accepted" as const,
  editorHint: CHOICE_HINT,
  maxOptions: 30,
  emptyKey: (options: ChoiceItem["options"]) => options.map((x) => x.id),
};

// ---- formats with their own shapes ----
const cut = (x: string): [string, string] => {
  const i = x.indexOf("=");
  return i < 0 ? [x, ""] : [x.slice(0, i), x.slice(i + 1)];
};
const validRows = (q: ChoiceItem, min: number, max: number, what: string) => {
  if (
    !Array.isArray(q.rows) ||
    q.rows.length < min ||
    q.rows.length > max ||
    q.rows.some((r) => {
      fields(r, ["id", "text", "rationale"]);
      return !nonempty(r.id) || r.id.includes("=") || !nonempty(r.text) || !str(r.rationale);
    }) ||
    !unique(q.rows.map((r) => r.id))
  )
    bad(what);
  return q.rows!;
};
// Several blanks: rows are the blanks, options the accepted answers, key = "blank=option".
const acceptedFor = (q: ChoiceItem, rowId: string) =>
  q.key
    .map(cut)
    .filter(([r]) => r === rowId)
    .map(([, o]) => q.options.find((x) => x.id === o)?.text ?? "");
const sameAnswer = (accepted: string, typed: string) => {
  const [a, b] = [typedNumber(accepted), typedNumber(typed)];
  return a !== undefined && b !== undefined ? a === b : sameText(accepted, typed);
};
const clozeTyped = (q: ChoiceItem, response: string[]) => {
  if (!strings(response)) throw new Error("A response is a list of filled blanks.");
  const typed = new Map(response.map(cut));
  if (typed.size !== response.length || [...typed.keys()].some((r) => !q.rows!.some((x) => x.id === r)))
    throw new Error("Response names an unknown or repeated blank.");
  return typed;
};
export function blankLabel(text: string) {
  return text.replace(/_{3,}/, "(blank)");
}
const clozeParts = (q: ChoiceItem, response: string[]): ReviewPart[] => {
  const typed = clozeTyped(q, response);
  return q.rows!.map((r) => {
    const mine = (typed.get(r.id) ?? "").trim();
    const accepted = acceptedFor(q, r.id);
    const ok = !!mine && accepted.some((a) => sameAnswer(a, mine));
    return {
      ok,
      text: `${blankLabel(r.text)}: ${mine || "no answer"}${ok ? "" : ` (accepted: ${accepted.join(" or ")})`}${r.rationale ? `. ${r.rationale}` : ""}`,
    };
  });
};
// Ordering with ties: key = "option=step"; options sharing a step go in either order.
const steps = (q: ChoiceItem) => new Map(q.key.map(cut).map(([o, n]) => [o, Number(n)]));
const tieParts = (q: ChoiceItem, response: string[]): ReviewPart[] => {
  optionResponse(q, response);
  const rank = steps(q);
  const sorted = [...rank.values()].sort((a, b) => a - b);
  return response.map((oid, i) => ({
    ok: rank.get(oid) === sorted[i],
    text: optionLabel(q, oid),
  }));
};
// Answer, then reason: options are answers, rows are reasons, key = [answer, "why=reason"].
const WHY = "why=";
const stagedResponse = (q: ChoiceItem, response: string[]) => {
  if (
    !strings(response) ||
    response.length > 2 ||
    (response.length > 0 && !q.options.some((o) => o.id === response[0])) ||
    (response.length === 2 &&
      response[1] !== WHY &&
      !q.rows!.some((r) => WHY + r.id === response[1]))
  )
    throw new Error("Response is not an answer followed by a reason.");
};
const stagedParts = (q: ChoiceItem, response: string[]): ReviewPart[] => {
  stagedResponse(q, response);
  const reason = (k?: string) => q.rows!.find((r) => WHY + r.id === k)?.text;
  return [
    {
      ok: response[0] === q.key[0],
      text: `Answer: ${response[0] ? optionLabel(q, response[0]) : "no answer"}${response[0] === q.key[0] ? "" : ` (correct: ${optionLabel(q, q.key[0])})`}`,
    },
    {
      ok: response[1] === q.key[1],
      text: `Reason: ${reason(response[1]) ?? "no answer"}${response[1] === q.key[1] ? "" : ` (correct: ${reason(q.key[1])})`}`,
    },
  ];
};
// Short answer: the learner marks their own text against rubric points (the options).
// response = [text] while writing, then [text, "#marked", ...met point IDs].
export const MARKED = "#marked";
const metPoints = (q: ChoiceItem, response: string[]) => {
  if (!strings(response)) throw new Error("A short answer is text and its marked points.");
  const met = response.slice(2);
  if (
    (response.length > 1 && response[1] !== MARKED) ||
    !unique(met) ||
    met.some((k) => !q.options.some((o) => o.id === k))
  )
    throw new Error("Response contains invalid or repeated rubric points.");
  return met;
};
const numbers = (q: ChoiceItem) => (q.key || []).map(parseNumber);
const oneNumber = (q: ChoiceItem, response: string[]) => {
  if (!strings(response) || response.length > 1)
    throw new Error("A numeric response is one piece of text.");
  return response.length ? numericAnswer(q, response[0]) : undefined;
};

export const FORMATS: Record<ChoiceFormat, FormatSpec> = {
  "single-choice": {
    ...choice,
    label: "Multiple choice",
    draftLabel: "Single choice",
    mix: 45,
    nremt: true,
    draftable: true,
    validateKey: (q) => {
      keyOptionIds(q);
      if (q.key.length !== 1) bad("Single choice needs exactly one keyed option.");
    },
    complete: anyAnswer,
    wanted: () => "Choose one",
    pick: (q, _response, index) => (q.options[index] ? [q.options[index].id] : undefined),
  },
  "multiple-response": {
    ...choice,
    label: "Multiple response",
    mix: 25,
    nremt: true,
    draftable: true,
    validateKey: keyOptionIds,
    // The key's size is shown to the learner ("Select 2"), so it may gate completion.
    complete: (q, response) => response.length === q.key.length,
    wanted: (q) => `Select ${q.key.length}`,
    pick: (q, response, index) => {
      const o = q.options[index];
      if (!o) return undefined;
      return response.includes(o.id) ? response.filter((r) => r !== o.id) : [...response, o.id];
    },
  },
  "category-sort": {
    ...table,
    label: "Drag-and-drop categories",
    mix: 7,
    nremt: true,
    draftable: true,
    wanted: () => "Place every token into one category. Order within categories does not matter",
    keys: "Keys: Tab to tokens and destinations · Space selects · Escape cancels",
    editorHint:
      "Options are categories; rows are movable tokens. Place every token once. Explain every alternative category in each token rationale. All placements must be right.",
    maxOptions: 8,
    nouns: {
      row: "Token",
      rowText: "Token text",
      rowKey: "Correct category for token",
      rowWhy: "Placement rationale",
      addRow: "Add token",
      option: "Category text",
    },
  },
  "options-table": {
    ...table,
    label: "Options table",
    mix: 15,
    nremt: true,
    draftable: true,
    wanted: (q) =>
      q.rows?.every((r) => /_{3,}/.test(r.text))
        ? "Choose the option that completes each sentence"
        : "Choose one column for each row",
    keys: KEYS,
    editorHint:
      "Options are the columns. Pick one correct column for every row. All rows must be right.",
    maxOptions: 30,
    nouns: {
      row: "Row",
      rowText: "Row text",
      rowKey: "Correct column for row",
      rowWhy: "Row rationale",
      addRow: "Add row",
      option: "Column text",
    },
  },
  matching: {
    ...table,
    label: "Matching",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "Use 2–12 distinct answers.",
    validateKey: (q) => {
      validateTable(q);
      if (q.options.length > 12 || !unique(q.key.map((k) => k.split("=")[1])))
        bad("Matching pairs every prompt with a different answer, from at most 12 answers.");
    },
    wanted: () => "Match every prompt to one answer. Each answer is used once",
    keys: "Keys: Tab moves between prompts · arrow keys choose",
    editorHint:
      "Options are the answers; rows are the prompts. Give every prompt its own answer. Extra answers act as distractors. All pairs must be right.",
    maxOptions: 12,
    nouns: {
      row: "Prompt",
      rowText: "Prompt text",
      rowKey: "Matching answer for prompt",
      rowWhy: "Pair rationale",
      addRow: "Add prompt",
      option: "Answer text",
    },
  },
  "build-list": {
    ...sequence,
    label: "Build list",
    mix: 8,
    nremt: true,
    draftable: true,
    validateKey: (q) => {
      keyOptionIds(q);
      if (q.key.length < 2 || q.key.length >= q.options.length)
        bad("A build list keys an ordered subset and leaves at least one distractor.");
    },
    // Never gate on the key's length: that would reveal how many steps belong.
    complete: anyAnswer,
    wanted: () => "Build the list in order. Leave out what does not belong",
    editorHint:
      "Number only the options that belong in the list, in order. Leave distractors blank.",
  },
  ordering: {
    ...sequence,
    label: "Ordering (all steps)",
    mix: 0,
    nremt: false,
    draftable: false,
    validateKey: (q) => {
      keyOptionIds(q);
      if (q.key.length !== q.options.length)
        bad("An ordering key places every option exactly once.");
    },
    complete: (q, response) => response.length === q.options.length,
    wanted: () => "Put every step in order",
    editorHint: "Number every option for the correct order.",
  },
  "fill-blank": {
    ...accepted,
    rule: "accepted-text-v1",
    label: "Fill in the blank",
    mix: 5,
    nremt: false,
    draftable: false,
    grade: (q, response) => {
      oneText(response);
      return (
        response.length === 1 &&
        !!response[0].trim() &&
        q.options.some((o) => sameText(o.text, response[0]))
      );
    },
    complete: anyAnswer,
    wanted: () => "Type the answer",
    acceptedHint:
      "List accepted wording. Case and extra spaces are ignored; punctuation counts.",
  },
  "exact-text": {
    ...accepted,
    rule: "exact-text-v1",
    label: "Exact output / text",
    mix: 5,
    nremt: false,
    draftable: true,
    grade: (q, response) => {
      oneText(response);
      const lf = (s: string) => s.replace(/\r\n/g, "\n");
      return (
        response.length === 1 &&
        !!response[0].trim() &&
        q.options.some((o) => lf(o.text) === lf(response[0]))
      );
    },
    // Exact output may legitimately be blank-looking, so any one entry counts.
    complete: (_q, response) => response.length === 1,
    wanted: () =>
      "Type exact output. Case, spaces and newlines count; omit the final print newline.",
    acceptedHint:
      "List exact accepted output. Case, spaces and newlines count. Only CRLF and LF are treated alike. Omit the final print newline.",
  },
  cloze: {
    family: "typed",
    rule: "cloze-text-v1",
    label: "Fill in several blanks",
    mix: 0,
    nremt: false,
    draftable: false,
    repeatOptionText: true,
    optionsError: "Give every blank at least one accepted answer.",
    blank: (q) => {
      const [row, option] = [empty(), empty()];
      return { ...q, rows: [row], options: [option], key: [row.id + "=" + option.id] };
    },
    validateKey: (q) => {
      const rows = validRows(q, 1, 8, "Use 1–8 blanks, each with text.");
      const pairs = (strings(q.key) ? q.key : []).map(cut);
      if (
        pairs.length !== q.options.length ||
        !unique(pairs.map(([, o]) => o)) ||
        pairs.some(([r, o]) => !rows.some((x) => x.id === r) || !q.options.some((x) => x.id === o)) ||
        rows.some((r) => !pairs.some(([x]) => x === r.id)) ||
        rows.some((r) => !unique(acceptedFor(q, r.id).map(optionText)))
      )
        bad("Every blank needs its own distinct accepted answers.");
    },
    grade: (q, response) => clozeParts(q, response).every((p) => p.ok),
    complete: (q, response) => {
      const typed = new Map(response.map(cut));
      return q.rows!.every((r) => !!typed.get(r.id)?.trim());
    },
    wanted: (q) => (q.rows!.length === 1 ? "Fill in the blank" : `Fill in all ${q.rows!.length} blanks`),
    lines: (q, response) =>
      response === q.key
        ? q.rows!.map((r) => `${blankLabel(r.text)}: ${acceptedFor(q, r.id).join(" or ")}`)
        : q.rows!.map((r) => `${blankLabel(r.text)}: ${new Map(response.map(cut)).get(r.id) || "no answer"}`),
    review: clozeParts,
    pick: noPick,
    keys: "Keys: Tab moves between blanks",
    editor: "custom",
    editorHint:
      "Each blank is one line. Write ___ where the blank sits in a sentence, or use a short label. Case and extra spaces are ignored, and numbers match by value. All blanks must be right.",
    maxOptions: 30,
    emptyKey: noKey,
  },
  "tiered-order": {
    ...sequence,
    rule: "tiered-sequence-v1",
    label: "Ordering with ties",
    mix: 0,
    nremt: false,
    draftable: false,
    blank: (q) => {
      const options = [...q.options, empty()];
      return { ...q, options, key: options.map((o, i) => `${o.id}=${i + 1}`) };
    },
    validateKey: (q) => {
      noRows(q);
      const pairs = (strings(q.key) ? q.key : []).map(cut);
      const ranks = pairs.map(([, n]) => Number(n));
      if (
        pairs.length !== q.options.length ||
        !unique(pairs.map(([o]) => o)) ||
        pairs.some(([o]) => !q.options.some((x) => x.id === o)) ||
        ranks.some((n) => !Number.isInteger(n) || n < 1) ||
        new Set(ranks).size < 2
      )
        bad("Give every step a whole step number, with at least two different numbers.");
    },
    grade: (q, response) => {
      const parts = tieParts(q, response);
      return response.length === q.options.length && parts.every((p) => p.ok);
    },
    complete: (q, response) => response.length === q.options.length,
    wanted: () => "Put every step in order. Some steps may go in either order",
    lines: (q, response) => {
      if (response !== q.key) return optionLines(q, response);
      const rank = steps(q);
      return [...new Set(rank.values())]
        .sort((a, b) => a - b)
        .map((n) => {
          const group = q.options.filter((o) => rank.get(o.id) === n).map((o) => o.text);
          return group.join(" / ") + (group.length > 1 ? " (either order)" : "");
        });
    },
    review: tieParts,
    editor: "custom",
    editorHint:
      "Number every step. Steps that share a number may be done in either order.",
    emptyKey: noKey,
  },
  "answer-reason": {
    family: "choice",
    rule: "answer-reason-v1",
    label: "Answer, then reason",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "Use 2–8 distinct answers.",
    blank: (q) => ({ ...q, rows: [empty(), empty()], key: [] }),
    validateKey: (q) => {
      const rows = validRows(q, 2, 6, "Use 2–6 reasons, each with text.");
      if (
        q.options.length > 8 ||
        !strings(q.key) ||
        q.key.length !== 2 ||
        !q.options.some((o) => o.id === q.key[0]) ||
        !rows.some((r) => WHY + r.id === q.key[1]) ||
        !unique(rows.map((r) => optionText(r.text)))
      )
        bad("Choose one correct answer and one correct reason, from distinct reasons.");
    },
    grade: (q, response) => stagedParts(q, response).every((p) => p.ok),
    complete: (_q, response) => response.length === 2 && response[1] !== WHY,
    wanted: () => "Choose an answer, lock it in, then choose the reason. Both must be right",
    lines: (q, response) =>
      [
        response[0] && optionLabel(q, response[0]),
        q.rows!.find((r) => WHY + r.id === response[1])?.text,
      ]
        .filter((x): x is string => !!x)
        .map((x, i) => (i ? "Reason: " + x : x)),
    review: stagedParts,
    pick: (q, response, index) =>
      response.length < 2
        ? q.options[index] && [q.options[index].id]
        : q.rows![index] && [response[0], WHY + q.rows![index].id],
    keys: KEYS,
    editor: "custom",
    editorHint:
      "The learner commits an answer first, then picks the reason for it. A right answer with the wrong reason is marked wrong.",
    maxOptions: 8,
    emptyKey: noKey,
  },
  "short-answer": {
    family: "typed",
    rule: "self-marked-rubric-v1",
    label: "Short answer (self-marked)",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "Give 1–8 distinct rubric points.",
    blank: (q) => {
      const option = empty();
      return { ...q, options: [option], key: [option.id] };
    },
    validateKey: (q) => {
      validateAccepted(q);
      if (q.options.length > 8 || !nonempty(q.explanation))
        bad("A short answer needs 1–8 rubric points and a model answer in the explanation.");
    },
    grade: (q, response) => {
      const met = metPoints(q, response);
      return response[1] === MARKED && met.length === q.key.length;
    },
    complete: (_q, response) => response[1] === MARKED,
    wanted: () => "Write your answer, then mark it against the rubric. Every point must be met",
    lines: (q, response) =>
      response === q.key
        ? optionLines(q, response)
        : response.length
          ? [
              response[0],
              ...(response[1] === MARKED
                ? [`Rubric points met: ${response.length - 2} of ${q.key.length}`]
                : []),
            ]
          : [],
    review: (q, response) => {
      const met = metPoints(q, response);
      return q.options.map((o) => ({ ok: met.includes(o.id), text: o.text }));
    },
    pick: noPick,
    keys: "Keys: Tab moves to the rubric · Space ticks a point",
    editor: "custom",
    editorHint:
      "The learner types an answer, then sees the model answer and ticks the rubric points their own text states. A point that is only implied does not count. The Explanation below is the model answer.",
    maxOptions: 8,
    emptyKey: noKey,
  },
  "number-line": {
    family: "typed",
    rule: "number-line-v1",
    label: "Number line",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "A number line has one option: its unit.",
    blank: (q) => ({ ...q, options: [q.options[0]], key: ["", "0", "0", "10", "1"] }),
    validateKey: (q) => {
      noRows(q);
      // key = [value, tolerance, low end, high end, step]; the one option names the unit.
      const [v, t, lo, hi, step] = numbers(q);
      if (
        !strings(q.key) ||
        q.key.length !== 5 ||
        [v, t, lo, hi, step].some((n) => n === undefined) ||
        t! < 0 ||
        lo! >= hi! ||
        step! <= 0 ||
        v! < lo! ||
        v! > hi! ||
        q.options.length !== 1
      )
        bad("A number line needs a value inside its ends, a tolerance of 0 or more, a step above 0 and one unit.");
    },
    grade: (q, response) => {
      const x = oneNumber(q, response);
      const [v, t] = q.key.map(Number);
      return x !== undefined && nearEnough(x, v, t, Number(q.key[3]));
    },
    complete: anyAnswer,
    wanted: (q) => `Place the marker, in ${q.options[0]?.text}`,
    lines: (q, response) => {
      const unit = q.options[0].text;
      return response === q.key
        ? [`${q.key[0]} ± ${q.key[1]} ${unit}`]
        : response.map((r) => `${r} ${unit}`);
    },
    pick: noPick,
    keys: "Keys: arrow keys move the marker",
    editor: "custom",
    editorHint:
      "The learner drags a marker along a line between the two ends. An answer is right when it is within the tolerance of the value.",
    maxOptions: 1,
    emptyKey: noKey,
  },
  numeric: {
    family: "typed",
    rule: "numeric-tolerance-v1",
    orderedKey: true,
    label: "Calculation with units",
    mix: 3,
    nremt: false,
    draftable: false,
    optionsError: "A numeric question has one option: its unit.",
    blank: (q) => q,
    validateKey: (q) => {
      noRows(q);
      // key = [value, tolerance (absolute, 0 or more)]; the one option names the unit.
      const [v, t] = [parseNumber(q.key?.[0]), parseNumber(q.key?.[1])];
      const conversionKey = q.key?.length === 3 && q.key[2] === UNIT_CONVERSION;
      if (
        !strings(q.key) ||
        (q.key.length !== 2 && !conversionKey) ||
        v === undefined ||
        t === undefined ||
        t < 0 ||
        q.options.length !== 1
      )
        bad("A numeric key is a value and a tolerance of 0 or more, with one unit option.");
      if (conversionKey && (!Number.isFinite(v) || !Number.isFinite(t) ||
          !compatibleUnits(q.options[0].text).length))
        bad("Unit conversion needs a finite answer and tolerance and a supported unit.");
    },
    grade: (q, response) => {
      if (!strings(response) || response.length > 1)
        throw new Error("A numeric response is one piece of text.");
      // Partial typing like "-" or "1." is simply not correct yet.
      const x = response.length ? numericAnswer(q, response[0]) : undefined;
      const [v, t] = q.key.map(Number);
      if (x === undefined) return false;
      // With no tolerance and nothing converted, only the same number will do, digit for digit. A key that fills a computer's 16 digits was
      // worked out by one, as 0.30000000000000004 is, and gets the same room for rounding as a converted answer.
      const worked = q.key[0].includes(".") && q.key[0].replace(/e.*$/i, "").replace(/\D/g, "").replace(/^0+/, "").length > 15;
      const same = t === 0 && !worked && q.key[2] !== UNIT_CONVERSION ? [matrixNumber(q.key[0]), matrixNumber(numberTyped(q, response[0]))] : [];
      return same[0] !== undefined && same[1] !== undefined ? same[0] === same[1] : nearEnough(x, v, t);
    },
    complete: anyAnswer,
    wanted: (q) => q.key[2] === UNIT_CONVERSION
      ? `Enter a number in ${q.options[0].text}, or include another accepted unit`
      : `Enter a number in ${q.options[0]?.text}`,
    lines: (q, response) => {
      const unit = q.options[0].text;
      return response === q.key
        ? [`${q.key[0]} ± ${q.key[1]} ${unit}`]
        : response.map((r) => q.key[2] === UNIT_CONVERSION
          ? (typedNumber(r) === undefined ? r : `${r} ${unit}`)
          : (r.toLowerCase().endsWith(unit.toLowerCase()) ? r : `${r} ${unit}`));
    },
    pick: noPick,
    keys: KEYS,
    editor: "numeric",
    editorHint: CHOICE_HINT,
    maxOptions: 1,
    emptyKey: () => ["", "0"],
  },
  hotspot: {
    family: "typed",
    rule: "image-region-v1",
    orderedKey: true,
    label: "Image hotspot",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "An image hotspot needs one target region description.",
    blank: (q) => ({
      ...q,
      options: [{ ...empty(), text: "Target region" }],
      key: ["", "", "", ""],
    }),
    validateKey: (q) => {
      noRows(q);
      if (!q.image || q.options.length !== 1 || !strings(q.key) || q.key.length !== 4)
        return bad("A hotspot needs an image and one rectangular target.");
      if (!hotspotRegion(q.key))
        bad("Set a target rectangle with increasing bounds from 0 to 100 percent.");
    },
    grade: (q, response) => {
      if (!strings(response) || response.length > 2)
        throw new Error("A hotspot response is one pair of coordinates.");
      const [x, y] = response.map(imagePercent);
      const [left, top, right, bottom] = q.key.map(Number);
      return x !== undefined && y !== undefined && x >= left && x <= right && y >= top && y <= bottom;
    },
    complete: (_q, response) => response.length === 2 &&
      response.every((coordinate) => imagePercent(coordinate) !== undefined),
    wanted: () => "Select a point on the image",
    lines: (q, response) => response === q.key
      ? [q.options[0].text]
      : response.length === 2 && response.every((coordinate) => imagePercent(coordinate) !== undefined)
        ? [`${response[0]}% from left, ${response[1]}% from top`]
        : [],
    pick: noPick,
    keys: "Enter coordinates using the labeled fields",
    editor: "custom",
    editorHint: "Add an image and describe its layout in the alt text. Set the target rectangle with two corners.",
    maxOptions: 1,
    emptyKey: noKey,
  },
  matrix: {
    family: "typed",
    rule: "matrix-number-v1",
    orderedKey: true,
    label: "Numeric matrix",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "A matrix needs one label.",
    blank: (q) => ({ ...q, options: [{ ...empty(), text: "Matrix" }], key: ["2", "2", "", "", "", ""] }),
    validateKey: (q) => {
      noRows(q);
      const size = matrixSize(q.key);
      if (!size || q.options.length !== 1 || !strings(q.key) ||
          q.key.length !== 2 + size.rows * size.columns || !q.key.slice(2).every((x) => parseNumber(x) !== undefined && matrixNumber(x)))
        bad("Set matrix dimensions from 1 to 5 and a finite numeric answer for every cell.");
    },
    grade: (q, response) => {
      const cells = q.key.slice(2);
      if (!strings(response) || response.length > cells.length)
        throw new Error("A matrix response has one entry per cell.");
      return response.length === cells.length &&
        response.every((value, index) => matrixNumber(value) === matrixNumber(cells[index]));
    },
    complete: (q, response) => response.length === q.key.length - 2 && response.every(matrixNumber),
    wanted: () => "Enter a number in each matrix cell",
    lines: (q, response) => {
      const size = matrixSize(q.key)!;
      const entries = response === q.key ? response.slice(2) : response;
      return entries.length ? Array.from({ length: size.rows }, (_, row) =>
        Array.from({ length: size.columns }, (_, column) =>
          entries[row * size.columns + column]?.trim() || "·",
        ).join(", "),
      ) : [];
    },
    review: (q, response) => {
      const { columns } = matrixSize(q.key)!;
      return q.key.slice(2).map((answer, index) => {
        const ok = matrixNumber(response[index]) === matrixNumber(answer);
        return { ok, text: `Row ${Math.floor(index / columns) + 1}, column ${index % columns + 1}: ${response[index]?.trim() || "no answer"}${ok ? "" : ` (correct: ${answer})`}` };
      });
    },
    pick: noPick,
    keys: "Tab moves between matrix cells",
    editor: "custom",
    editorHint: "Choose the dimensions and enter a numeric answer for each cell.",
    maxOptions: 1,
    emptyKey: noKey,
  },
  "plot-points": {
    family: "typed",
    rule: "cartesian-points-v1",
    orderedKey: true,
    label: "Plot points on a graph",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "A graph needs one label.",
    blank: (q) => ({ ...q, options: [{ ...empty(), text: "Coordinate grid" }], key: ["", ""] }),
    validateKey: (q) => {
      noRows(q);
      if (q.options.length !== 1 || !strings(q.key) || !q.key.length ||
          q.key.length > MAX_PLOT_POINTS * 2 || q.key.some((x) => parseNumber(x) === undefined) || !plottedSet(q.key))
        bad("Enter 1 to 8 distinct points with whole-number coordinates from −5 to 5.");
    },
    grade: (q, response) => {
      if (!strings(response) || response.length > q.key.length)
        throw new Error("A graph response has one coordinate pair per requested point.");
      const points = plottedSet(response);
      return response.length === q.key.length && !!points &&
        plotPoints(q.key).every((point) => point !== undefined && points.has(point));
    },
    complete: (q, response) => response.length === q.key.length && !!plottedSet(response),
    wanted: (q) => `Plot ${q.key.length / 2} ${q.key.length === 2 ? "point" : "points"}`,
    lines: (_q, response) => plotPoints(response).flatMap((point) => point === undefined ? [] : [`(${point})`]),
    pick: noPick,
    keys: "Tab to the X and Y coordinate fields",
    editor: "custom",
    editorHint: "Enter the correct points. They can be plotted in any order.",
    maxOptions: 1,
    emptyKey: noKey,
  },
  polynomial: {
    family: "typed",
    rule: "integer-polynomial-v1",
    label: "Polynomial expression",
    mix: 0,
    nremt: false,
    draftable: false,
    optionsError: "Enter one polynomial answer.",
    blank: (q) => {
      const option = empty();
      return { ...q, options: [option], key: [option.id] };
    },
    validateKey: (q) => {
      validateAccepted(q);
      if (q.options.length !== 1 || !polynomialCoefficients(q.options[0].text))
        bad(`Enter a polynomial in x with integer coefficients and degree up to ${POLYNOMIAL_DEGREE}.`);
    },
    grade: (q, response) => {
      if (!strings(response) || response.length > 1)
        throw new Error("A polynomial response is one expression.");
      return !!response[0] && equivalentPolynomials(q.options[0].text, response[0]);
    },
    complete: (_q, response) => response.length === 1 && !!polynomialCoefficients(response[0]),
    wanted: () => `Enter a polynomial in x. Use integer coefficients and ^ for powers up to ${POLYNOMIAL_DEGREE}`,
    lines: (q, response) => response === q.key ? optionLines(q, response) : response,
    pick: noPick,
    keys: KEYS,
    editor: "custom",
    editorHint: "Equivalent expanded and factored forms receive the same mark.",
    maxOptions: 1,
    emptyKey: noKey,
  },
};

export const formatsWhere = (test: (s: FormatSpec) => boolean) =>
  (Object.keys(FORMATS) as ChoiceFormat[]).filter((f) => test(FORMATS[f]));

// The formats a draft request may ask for, in registry order.
export const draftFormats = () =>
  formatsWhere((f) => f.draftable).map((f) => ({
    value: f,
    label: FORMATS[f].draftLabel ?? FORMATS[f].label,
    nremt: FORMATS[f].nremt,
  }));
