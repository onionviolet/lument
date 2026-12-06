// Recognition drill: the learner reads a question stem and names its question type and
// method before solving it. A deck is portable authored data: units hold question types,
// each type holds the cue phrases that should tip the learner off, the method, its steps
// and example stems with answers, plus an optional built-in number generator.
// Pure functions, no DOM and no storage. Attempts are raw history; standing and the next
// pick are derived from them on every read, so nothing else is written.

export const RECOGNITION_DRILL_SCHEMA = "lumen-recognition-drill-1";

export const GENERATOR_KINDS = [
  "isbn10-check", "isbn13-check", "upc-check", "luhn-check", "mod-inverse", "gcd",
  "binomial", "stars-bars", "arithmetic-term", "geometric-term",
] as const;
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];
/** A named built-in generator. Decks never carry code; unknown kinds are refused. */
export type GeneratorSpec =
  | { kind: "isbn10-check" | "isbn13-check" | "upc-check" | "arithmetic-term" | "geometric-term" }
  | { kind: "luhn-check"; digits?: number }
  | { kind: "mod-inverse"; maxModulus?: number }
  | { kind: "gcd"; max?: number }
  | { kind: "binomial"; maxN?: number }
  | { kind: "stars-bars"; maxTotal?: number; maxParts?: number; atLeastOne?: boolean };

export interface DrillExample { id: string; stem: string; answer: string }
export interface DrillType {
  id: string;
  name: string;
  /** Phrases in a stem that should tip the learner off. */
  cues: string[];
  /** One line naming the method. */
  method: string;
  steps: string[];
  examples: DrillExample[];
  generator?: GeneratorSpec;
}
export interface DrillUnit { id: string; title: string; types: DrillType[] }
export interface RecognitionDeck {
  schema: typeof RECOGNITION_DRILL_SCHEMA;
  id: string;
  title: string;
  subject?: string;
  source?: { label: string; note?: string };
  units: DrillUnit[];
}

/** Where a drilled stem came from: an authored example or a generator seed, so it can be rebuilt. */
export type DrillItemRef = { example: string } | { generator: GeneratorKind; seed: number };
export interface DrillAttempt {
  id: string;
  fileId: string;
  revisionId: string;
  typeId: string;
  chosenTypeId: string;
  correct: boolean;
  time: number;
  item: DrillItemRef;
}

// ---------- validation ----------

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const rec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number): x is string => typeof x === "string" && !!x.trim() && x.length <= max;
const intIn = (x: unknown, lo: number, hi: number) => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const extraKeys = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).filter((k) => !allowed.includes(k));

const GENERATOR_PARAMS: Record<GeneratorKind, Record<string, [number, number] | "boolean">> = {
  "isbn10-check": {}, "isbn13-check": {}, "upc-check": {}, "arithmetic-term": {}, "geometric-term": {},
  "luhn-check": { digits: [6, 18] },
  "mod-inverse": { maxModulus: [7, 500] },
  gcd: { max: [20, 10000] },
  binomial: { maxN: [5, 30] },
  "stars-bars": { maxTotal: [4, 40], maxParts: [2, 8], atLeastOne: "boolean" },
};

export function generatorProblem(g: unknown): string | null {
  if (!rec(g) || !GENERATOR_KINDS.includes(g.kind as GeneratorKind)) return `unknown generator ${rec(g) ? String(g.kind) : ""}`.trim();
  const params = GENERATOR_PARAMS[g.kind as GeneratorKind];
  for (const key of Object.keys(g)) {
    if (key === "kind") continue;
    const range = params[key];
    if (!range) return `${g.kind}: unknown setting ${key}`;
    if (range === "boolean" ? typeof g[key] !== "boolean" : !intIn(g[key], range[0], range[1]))
      return `${g.kind}: ${key} must be ${range === "boolean" ? "true or false" : `a whole number from ${range[0]} to ${range[1]}`}`;
  }
  if (g.kind === "stars-bars" && (g.maxTotal ?? 20) < (g.maxParts ?? 5)) return "stars-bars: maxTotal must be at least maxParts";
  return null;
}

/** Every problem with a deck, in reading order. An empty list means the deck is usable. */
export function validateRecognitionDeck(value: unknown): string[] {
  const errs: string[] = [];
  if (!rec(value)) return ["The deck must be a JSON object"];
  if (value.schema !== RECOGNITION_DRILL_SCHEMA) errs.push(`schema must be ${RECOGNITION_DRILL_SCHEMA}`);
  for (const k of extraKeys(value, ["schema", "id", "title", "subject", "source", "units"])) errs.push(`unknown field ${k}`);
  if (typeof value.id !== "string" || !ID.test(value.id)) errs.push("id must be 1 to 64 letters, digits, - or _");
  if (!text(value.title, 200)) errs.push("title must be 1 to 200 characters");
  if (value.subject !== undefined && !text(value.subject, 200)) errs.push("subject must be short text");
  if (value.source !== undefined && !(rec(value.source) && text(value.source.label, 300) &&
      (value.source.note === undefined || text(value.source.note, 2000)) && !extraKeys(value.source, ["label", "note"]).length))
    errs.push("source needs a label and an optional note");
  if (!Array.isArray(value.units) || value.units.length < 1 || value.units.length > 50) {
    errs.push("units must list 1 to 50 units");
    return errs;
  }
  const unitIds = new Set<string>();
  const typeIds = new Set<string>();
  value.units.forEach((u, ui) => {
    const at = `unit ${ui + 1}`;
    if (!rec(u)) return void errs.push(`${at} must be an object`);
    for (const k of extraKeys(u, ["id", "title", "types"])) errs.push(`${at}: unknown field ${k}`);
    if (typeof u.id !== "string" || !ID.test(u.id)) errs.push(`${at}: id must be 1 to 64 letters, digits, - or _`);
    else if (unitIds.has(u.id)) errs.push(`${at}: duplicate unit id ${u.id}`);
    else unitIds.add(u.id);
    if (!text(u.title, 200)) errs.push(`${at}: title must be 1 to 200 characters`);
    // One type leaves nothing to recognize: the choice step needs at least two methods.
    if (!Array.isArray(u.types) || u.types.length < 2 || u.types.length > 30)
      return void errs.push(`${at}: types must list 2 to 30 question types`);
    u.types.forEach((t, ti) => {
      const where = `${at}, type ${ti + 1}`;
      if (!rec(t)) return void errs.push(`${where} must be an object`);
      for (const k of extraKeys(t, ["id", "name", "cues", "method", "steps", "examples", "generator"])) errs.push(`${where}: unknown field ${k}`);
      if (typeof t.id !== "string" || !ID.test(t.id)) errs.push(`${where}: id must be 1 to 64 letters, digits, - or _`);
      else if (typeIds.has(t.id)) errs.push(`${where}: duplicate type id ${t.id} (type ids are unique across the deck)`);
      else typeIds.add(t.id);
      if (!text(t.name, 120)) errs.push(`${where}: name must be 1 to 120 characters`);
      if (!Array.isArray(t.cues) || t.cues.length < 1 || t.cues.length > 12 || !t.cues.every((c) => text(c, 300)))
        errs.push(`${where}: cues must be 1 to 12 phrases of up to 300 characters`);
      if (!text(t.method, 600)) errs.push(`${where}: method must be 1 to 600 characters`);
      if (!Array.isArray(t.steps) || t.steps.length < 1 || t.steps.length > 20 || !t.steps.every((s) => text(s, 1000)))
        errs.push(`${where}: steps must be 1 to 20 lines of up to 1000 characters`);
      if (!Array.isArray(t.examples) || t.examples.length < 1 || t.examples.length > 50)
        errs.push(`${where}: examples must list 1 to 50 stems`);
      else {
        const exIds = new Set<string>();
        t.examples.forEach((e, ei) => {
          const ex = `${where}, example ${ei + 1}`;
          if (!rec(e) || extraKeys(e, ["id", "stem", "answer"]).length) return void errs.push(`${ex} must have only id, stem and answer`);
          if (typeof e.id !== "string" || !ID.test(e.id) || exIds.has(e.id)) errs.push(`${ex}: id must be unique within the type`);
          else exIds.add(e.id);
          if (!text(e.stem, 2000)) errs.push(`${ex}: stem must be 1 to 2000 characters`);
          if (!text(e.answer, 2000)) errs.push(`${ex}: answer must be 1 to 2000 characters`);
        });
      }
      if (t.generator !== undefined) {
        const p = generatorProblem(t.generator);
        if (p) errs.push(`${where}: ${p}`);
      }
    });
  });
  return errs;
}

export function parseRecognitionDeck(body: string): RecognitionDeck {
  let value: unknown;
  try { value = JSON.parse(body.replace(/^﻿/, "")); }
  catch { throw new Error("That file is not valid JSON."); }
  const errors = validateRecognitionDeck(value);
  if (errors.length) throw new Error("Invalid recognition drill. " + errors.slice(0, 4).join(". ") + ".");
  return value as RecognitionDeck;
}

export const isRecognitionDeckJson = (value: unknown) => rec(value) && value.schema === RECOGNITION_DRILL_SCHEMA;

export const deckTypes = (deck: RecognitionDeck) => deck.units.flatMap((u) => u.types.map((type) => ({ unit: u, type })));
export const unitOfType = (deck: RecognitionDeck, typeId: string) => deck.units.find((u) => u.types.some((t) => t.id === typeId));

// ---------- generators ----------

/** mulberry32: small, seeded and identical on every platform, so a seed rebuilds its stem. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const digits = (r: () => number, n: number) => Array.from({ length: n }, () => between(r, 0, 9));

export function gcd(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return Math.round(out);
}
/** Inverse of a modulo m, or null when gcd(a, m) is not 1. */
export function modInverse(a: number, m: number): number | null {
  let [r0, r1] = [((a % m) + m) % m, m];
  let [s0, s1] = [1, 0];
  while (r1) {
    const q = Math.floor(r0 / r1);
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return r0 === 1 ? ((s0 % m) + m) % m : null;
}
export const isbn10Check = (d: number[]) => {
  const c = (11 - (d.reduce((s, x, i) => s + (10 - i) * x, 0) % 11)) % 11;
  return c === 10 ? "X" : String(c);
};
const weighted10 = (d: number[], w: (i: number) => number) => (10 - (d.reduce((s, x, i) => s + w(i) * x, 0) % 10)) % 10;
export const isbn13Check = (d: number[]) => weighted10(d, (i) => (i % 2 ? 3 : 1));
export const upcCheck = (d: number[]) => weighted10(d, (i) => (i % 2 ? 1 : 3));
/** Luhn check digit for a payload: double every second digit starting from the rightmost. */
export function luhnCheck(d: number[]) {
  const sum = d.slice().reverse().reduce((s, x, i) => s + (i % 2 ? x : x * 2 > 9 ? x * 2 - 9 : x * 2), 0);
  return (10 - (sum % 10)) % 10;
}

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const sub = (n: number) => String(n).split("").map((c) => SUB[+c]).join("");

export interface GeneratedItem { stem: string; answer: string; steps: string[] }

/** Builds a fresh stem with its worked answer. The same kind, settings and seed always give the same item. */
export function generate(spec: GeneratorSpec, seed: number): GeneratedItem {
  const r = rng(seed);
  switch (spec.kind) {
    case "isbn10-check": {
      const d = digits(r, 9);
      const sum = d.reduce((s, x, i) => s + (10 - i) * x, 0);
      const c = isbn10Check(d);
      return {
        stem: `The first nine digits of an ISBN-10 are ${d.join("")}. What is the check digit?`,
        answer: c,
        steps: [
          `Weight the digits 10, 9, …, 2: ${d.map((x, i) => `${10 - i}·${x}`).join(" + ")} = ${sum}.`,
          `${sum} mod 11 = ${sum % 11}. The check digit makes the full weighted sum divisible by 11: (11 − ${sum % 11}) mod 11 = ${c === "X" ? "10, written X" : c}.`,
        ],
      };
    }
    case "isbn13-check": {
      const d = [9, 7, 8, ...digits(r, 9)];
      const sum = d.reduce((s, x, i) => s + (i % 2 ? 3 : 1) * x, 0);
      const c = isbn13Check(d);
      return {
        stem: `The first twelve digits of an ISBN-13 are ${d.join("")}. What is the check digit?`,
        answer: String(c),
        steps: [
          `Weight the digits 1, 3, 1, 3, …: ${d.map((x, i) => `${i % 2 ? 3 : 1}·${x}`).join(" + ")} = ${sum}.`,
          `${sum} mod 10 = ${sum % 10}. Check digit = (10 − ${sum % 10}) mod 10 = ${c}.`,
        ],
      };
    }
    case "upc-check": {
      const d = digits(r, 11);
      const sum = d.reduce((s, x, i) => s + (i % 2 ? 1 : 3) * x, 0);
      const c = upcCheck(d);
      return {
        stem: `A UPC-A code begins ${d.join("")}. What is its twelfth (check) digit?`,
        answer: String(c),
        steps: [
          `Weight the digits 3, 1, 3, 1, …: ${d.map((x, i) => `${i % 2 ? 1 : 3}·${x}`).join(" + ")} = ${sum}.`,
          `${sum} mod 10 = ${sum % 10}. Check digit = (10 − ${sum % 10}) mod 10 = ${c}.`,
        ],
      };
    }
    case "luhn-check": {
      const d = digits(r, spec.digits ?? 11);
      d[0] = between(r, 1, 9);
      const doubled = d.slice().reverse().map((x, i) => (i % 2 ? x : x * 2 > 9 ? x * 2 - 9 : x * 2));
      const sum = doubled.reduce((s, x) => s + x, 0);
      const c = luhnCheck(d);
      return {
        stem: `An account number ends with a Luhn check digit. The digits before it are ${d.join("")}. What is the check digit?`,
        answer: String(c),
        steps: [
          "From the rightmost digit leftward, double every second digit starting with the rightmost; subtract 9 from any result over 9.",
          `Values from the right: ${doubled.join(", ")}. Sum = ${sum}.`,
          `${sum} mod 10 = ${sum % 10}. Check digit = (10 − ${sum % 10}) mod 10 = ${c}.`,
        ],
      };
    }
    case "mod-inverse": {
      const m = between(r, 7, spec.maxModulus ?? 60);
      let a = between(r, 2, m - 1);
      while (gcd(a, m) !== 1) a = a + 1 >= m ? 2 : a + 1;
      const inv = modInverse(a, m)!;
      return {
        stem: `Find the inverse of ${a} modulo ${m}: the x in 0 ≤ x < ${m} with ${a}x ≡ 1 (mod ${m}).`,
        answer: String(inv),
        steps: [
          ...euclidLines(m, a),
          `gcd(${m}, ${a}) = 1, so an inverse exists. Back-substitute to write 1 as a combination of ${m} and ${a}.`,
          `x = ${inv}. Check: ${a}·${inv} = ${a * inv} = ${Math.floor((a * inv) / m)}·${m} + 1.`,
        ],
      };
    }
    case "gcd": {
      const max = spec.max ?? 500;
      const g = between(r, 2, Math.max(2, Math.min(30, Math.floor(max / 10))));
      const top = Math.max(2, Math.floor(max / g));
      let x = between(r, 2, top);
      let y = between(r, 2, top);
      if (x === y) y = y === top ? y - 1 : y + 1;
      const [a, b] = [Math.max(x, y) * g, Math.min(x, y) * g];
      const answer = gcd(a, b);
      return {
        stem: `Find gcd(${a}, ${b}).`,
        answer: String(answer),
        steps: [...euclidLines(a, b), `The last nonzero remainder is ${answer}, so gcd(${a}, ${b}) = ${answer}.`],
      };
    }
    case "binomial": {
      const n = between(r, 5, spec.maxN ?? 15);
      const k = between(r, 2, n - 2);
      const c = choose(n, k);
      return {
        stem: `A club of ${n} members picks a committee of ${k}. Members are not ranked within the committee. How many committees are possible?`,
        answer: String(c),
        steps: [
          "Order does not matter and nobody is picked twice, so count subsets.",
          `C(${n}, ${k}) = ${n}! / (${k}! · ${n - k}!) = ${c}.`,
        ],
      };
    }
    case "stars-bars": {
      const k = between(r, 2, spec.maxParts ?? 5);
      const n = between(r, k, spec.maxTotal ?? 20);
      const vars = Array.from({ length: k }, (_, i) => `x${sub(i + 1)}`).join(" + ");
      const positive = !!spec.atLeastOne;
      const stars = positive ? n - k : n;
      const c = choose(stars + k - 1, k - 1);
      return {
        stem: `How many solutions does ${vars} = ${n} have in integers with every xᵢ ${positive ? "≥ 1" : "≥ 0"}?`,
        answer: String(c),
        steps: [
          ...(positive ? [`Give each of the ${k} variables 1 first: ${n} − ${k} = ${stars} units remain, each variable now ≥ 0.`] : []),
          `Place ${stars} stars and ${k - 1} bars in a row; each arrangement is one solution.`,
          `C(${stars} + ${k - 1}, ${k - 1}) = C(${stars + k - 1}, ${k - 1}) = ${c}.`,
        ],
      };
    }
    case "arithmetic-term": {
      const a1 = between(r, -20, 20);
      let d = between(r, -9, 9);
      if (d === 0) d = 4;
      const n = between(r, 8, 40);
      const terms = [0, 1, 2, 3].map((i) => a1 + i * d);
      const an = a1 + (n - 1) * d;
      return {
        stem: `The sequence ${terms.join(", ")}, … continues the same way. What is term number ${n}?`,
        answer: String(an),
        steps: [
          `Consecutive terms differ by ${d}, so the sequence is arithmetic with a${sub(1)} = ${a1}, d = ${d}.`,
          `a${sub(n)} = a${sub(1)} + (${n} − 1)d = ${a1} + ${n - 1}·${d < 0 ? `(${d})` : d} = ${an}.`,
        ],
      };
    }
    case "geometric-term": {
      const a1 = between(r, 1, 5);
      const ratios = [2, 3, -2, 4, -3, 5];
      const q = ratios[between(r, 0, ratios.length - 1)];
      const n = between(r, 5, 9);
      const terms = [0, 1, 2, 3].map((i) => a1 * q ** i);
      const an = a1 * q ** (n - 1);
      return {
        stem: `The sequence ${terms.join(", ")}, … continues the same way. What is term number ${n}?`,
        answer: String(an),
        steps: [
          `Each term is ${q} times the one before, so the sequence is geometric with a${sub(1)} = ${a1}, r = ${q}.`,
          `a${sub(n)} = a${sub(1)} · r^(${n} − 1) = ${a1}·${q < 0 ? `(${q})` : q}^${n - 1} = ${an}.`,
        ],
      };
    }
  }
}

function euclidLines(a: number, b: number) {
  const lines: string[] = [];
  while (b) {
    const q = Math.floor(a / b);
    lines.push(`${a} = ${q}·${b} + ${a % b}`);
    [a, b] = [b, a % b];
  }
  return lines;
}

// ---------- standing and scheduling ----------

const MINUTE = 60_000;
const DAY = 86_400_000;
/** The same documented shape as card review: a miss returns in 10 minutes; checked correct
 *  answers wait 1 day, then 3 days, then double to 180 days. A correct answer before the type
 *  is due counts but does not grow the interval. Practical rules, not calibrated estimates. */
export const MISS_RETURN = 10 * MINUTE;
const nextInterval = (streak: number, previous: number) =>
  streak <= 1 ? DAY : streak === 2 ? 3 * DAY : Math.min(previous * 2, 180 * DAY);

export interface TypeStanding {
  typeId: string;
  tries: number;
  misses: number;
  streak: number;
  interval: number;
  /** 0 means never tried, so due now. */
  due: number;
  last?: number;
  lastCorrect?: boolean;
  /** The type learners most often picked instead of this one. */
  confusedWith?: string;
}

/** Per-type standing for one saved deck, derived from its attempts across revisions. */
export function standings(deck: RecognitionDeck, attempts: DrillAttempt[], fileId: string): Map<string, TypeStanding> {
  const out = new Map<string, TypeStanding>();
  for (const { type } of deckTypes(deck)) out.set(type.id, { typeId: type.id, tries: 0, misses: 0, streak: 0, interval: 0, due: 0 });
  const confusions = new Map<string, Map<string, number>>();
  const mine = attempts.filter((a) => a.fileId === fileId).sort((a, b) => a.time - b.time);
  for (const a of mine) {
    const s = out.get(a.typeId);
    if (!s) continue; // a type removed in a later revision keeps its history but leaves the drill
    s.tries++;
    s.last = a.time;
    s.lastCorrect = a.correct;
    if (!a.correct) {
      s.misses++;
      s.streak = 0;
      s.interval = 0;
      s.due = a.time + MISS_RETURN;
      const c = confusions.get(a.typeId) ?? new Map<string, number>();
      c.set(a.chosenTypeId, (c.get(a.chosenTypeId) ?? 0) + 1);
      confusions.set(a.typeId, c);
    } else if (a.time >= s.due) {
      s.streak++;
      s.interval = nextInterval(s.streak, s.interval);
      s.due = a.time + s.interval;
    }
  }
  for (const [typeId, c] of confusions) {
    const top = [...c.entries()].sort((x, y) => y[1] - x[1])[0];
    if (top) out.get(typeId)!.confusedWith = top[0];
  }
  return out;
}

/** One answer in the current sitting, oldest first. */
export interface SessionEntry { typeId: string; correct: boolean }
/** A type missed in this sitting comes back after this many other stems. */
export const RETRY_GAP = 2;

/**
 * The next type to drill within `scope` (a unit ID, or every unit when undefined).
 * 1. A type missed in this sitting returns once RETRY_GAP other stems have passed.
 * 2. Otherwise draw among due types (never tried, missed, or past their interval), weighted
 *    so a type with more misses comes up more often. When nothing is due, draw from all.
 * The type just shown is skipped when there is another choice.
 */
export function nextType(
  deck: RecognitionDeck, stand: Map<string, TypeStanding>, now: number,
  session: SessionEntry[], random: () => number, scope?: string,
): string {
  const pool = deck.units.filter((u) => !scope || u.id === scope).flatMap((u) => u.types.map((t) => t.id));
  if (!pool.length) throw new Error("This unit has no question types.");
  const lastIndex = new Map<string, number>();
  session.forEach((e, i) => lastIndex.set(e.typeId, i));
  const retry = pool
    .filter((id) => lastIndex.has(id) && !session[lastIndex.get(id)!].correct &&
      session.length - 1 - lastIndex.get(id)! >= RETRY_GAP)
    .sort((a, b) => lastIndex.get(a)! - lastIndex.get(b)!);
  if (retry.length) return retry[0];
  const previous = session.at(-1)?.typeId;
  // A miss waiting out its gap is held back so it returns as a retry, not straight away.
  const waiting = new Set(pool.filter((id) => lastIndex.has(id) && !session[lastIndex.get(id)!].correct));
  let candidates = pool.filter((id) => id !== previous && !waiting.has(id));
  if (!candidates.length) candidates = pool.filter((id) => id !== previous);
  if (!candidates.length) candidates = pool;
  const due = candidates.filter((id) => (stand.get(id)?.due ?? 0) <= now);
  const draw = due.length ? due : candidates;
  const weight = (id: string) => 1 + 2 * (stand.get(id)?.misses ?? 0);
  const total = draw.reduce((s, id) => s + weight(id), 0);
  let x = random() * total;
  for (const id of draw) {
    x -= weight(id);
    if (x < 0) return id;
  }
  return draw[draw.length - 1];
}

export interface DrillItem extends GeneratedItem { ref: DrillItemRef }

/** A stem for one type: a fresh generated one when asked and available, else the authored
 *  example used least recently for this type. */
export function itemFor(type: DrillType, attempts: DrillAttempt[], fileId: string, fresh: boolean, seed: number): DrillItem {
  if (fresh && type.generator) return { ...generate(type.generator, seed), ref: { generator: type.generator.kind, seed } };
  const used = new Map<string, number>();
  for (const a of attempts)
    if (a.fileId === fileId && a.typeId === type.id && "example" in a.item) used.set(a.item.example, Math.max(used.get(a.item.example) ?? 0, a.time));
  const example = [...type.examples].sort((a, b) => (used.get(a.id) ?? -1) - (used.get(b.id) ?? -1))[0];
  return { stem: example.stem, answer: example.answer, steps: [], ref: { example: example.id } };
}

/** Rebuilds the stem an attempt saw, or undefined when its example left the deck. */
export function itemOf(type: DrillType, ref: DrillItemRef): DrillItem | undefined {
  if ("generator" in ref) {
    if (type.generator?.kind !== ref.generator) return undefined;
    return { ...generate(type.generator, ref.seed), ref };
  }
  const e = type.examples.find((x) => x.id === ref.example);
  return e && { stem: e.stem, answer: e.answer, steps: [], ref };
}

// ---------- storage ----------

const validRef = (x: unknown): x is DrillItemRef =>
  rec(x) && (
    (Object.keys(x).length === 1 && typeof x.example === "string" && ID.test(x.example)) ||
    (Object.keys(x).length === 2 && GENERATOR_KINDS.includes(x.generator as GeneratorKind) && intIn(x.seed, 0, 0xffffffff)));
const ident = (x: unknown) => typeof x === "string" && !!x && x.length <= 8192;

export function validDrillAttempt(x: unknown): x is DrillAttempt {
  return rec(x) && !extraKeys(x, ["id", "fileId", "revisionId", "typeId", "chosenTypeId", "correct", "time", "item"]).length &&
    ident(x.id) && ident(x.fileId) && ident(x.revisionId) &&
    typeof x.typeId === "string" && ID.test(x.typeId) && typeof x.chosenTypeId === "string" && ID.test(x.chosenTypeId) &&
    typeof x.correct === "boolean" && x.correct === (x.typeId === x.chosenTypeId) &&
    typeof x.time === "number" && Number.isFinite(x.time) && validRef(x.item);
}

/** Appends one raw attempt. Nothing else in the workspace changes. */
export function recordDrillAttempt<W extends { drillAttempts?: DrillAttempt[] }>(
  w: W, a: Omit<DrillAttempt, "id" | "correct"> & { id?: string },
): W {
  const attempt: DrillAttempt = { ...a, id: a.id ?? crypto.randomUUID(), correct: a.typeId === a.chosenTypeId };
  if (!validDrillAttempt(attempt)) throw new Error("This drill answer could not be saved.");
  return { ...w, drillAttempts: [...(w.drillAttempts || []), attempt] };
}

type DrillWorkspaceShape = {
  drillAttempts?: unknown;
  studyFiles?: { revisions: { kind: string }[] }[];
  studyFileProposals?: { status: string; content?: { kind: string } }[];
};
/** True when a workspace holds a recognition drill deck or answer, which needs backup envelope 12. */
export function usesRecognitionDrill(w: DrillWorkspaceShape) {
  return (Array.isArray(w.drillAttempts) && w.drillAttempts.length > 0) ||
    (w.studyFiles || []).some((f) => f.revisions.some((r) => r.kind === "drill")) ||
    (w.studyFileProposals || []).some((p) => p.status === "pending" && p.content?.kind === "drill");
}
