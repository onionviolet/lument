import type { Workspace } from "./model";
import {
  NREMT_DOMAINS,
  demand,
  isSequence,
  isTyped,
  mrShapeOk,
  runnable,
  statusOf,
  validateAssessmentWorkspace,
  validateMeta,
  type AssessmentRun,
  type ChoiceItem,
  type ChoiceFormat,
  type DomainId,
  type ItemMeta,
  type ItemStatus,
  type Jurisdiction,
  type QuestionCollection,
  type RunProfile,
  questionReview,
} from "./assessment";

// Pure helpers for blueprint tags, coverage, builders, lint and honest evidence.
// Nothing here writes. No ability score, readiness number or pass prediction exists.

export const MOCK_MIN = 70;
export const MOCK_MAX = 120;
export const MOCK_MINUTES = 120;
export const DOMAIN_LABEL = Object.fromEntries(
  NREMT_DOMAINS.map((d) => [d.id, d.label]),
) as Record<DomainId, string>;
// Blueprint midpoints normalized to 100 (17/41/7/22/12 sums to 99).
export const DOMAIN_WEIGHT: Record<DomainId, number> = {
  "scene-size-up": 17,
  "primary-assessment": 41,
  "secondary-assessment": 7,
  "treatment-transport": 22,
  operations: 12,
};
// Explicit target formats, checked against the official EMT specifications.
// General study can still use typed and legacy ordering tasks.
export const NREMT_FORMATS: ChoiceFormat[] = ["single-choice", "multiple-response", "options-table", "build-list", "category-sort"];
// The learner's own training mix (not the real exam mix).
export const FORMAT_MIX: Record<ChoiceFormat, number> = {
  "single-choice": 45,
  "multiple-response": 25,
  "options-table": 15,
  "build-list": 8,
  ordering: 0,
  "category-sort": 7,
  "fill-blank": 5,
  "exact-text": 5,
  numeric: 3,
};
export const FORMAT_LABEL: Record<ChoiceFormat, string> = {
  "single-choice": "Multiple choice",
  "multiple-response": "Multiple response",
  "options-table": "Options table",
  "build-list": "Build list",
  ordering: "Ordering (all steps)",
  "category-sort": "Drag-and-drop categories",
  "fill-blank": "Fill in the blank",
  "exact-text": "Exact output / text",
  numeric: "Calculation with units",
};
export const VA_COLLECTION = "EMT Virginia";
export const domainCollectionTitle = (d: DomainId) =>
  "EMT · " + DOMAIN_LABEL[d];
export function domainOfTitle(title: string): DomainId | undefined {
  return NREMT_DOMAINS.find((d) => title === domainCollectionTitle(d.id))?.id;
}

// An item as the builders and coverage see it: explicit tags first, then the
// collection-title convention of the first slice, then nothing (unverifiable).
export interface Placed {
  q: ChoiceItem;
  collectionId: string;
  collection: string;
  status: ItemStatus;
  domain?: DomainId;
  jurisdiction: Jurisdiction;
  target: NonNullable<ItemMeta["target"]>;
}
export function place(q: ChoiceItem, c: { id: string; title: string }): Placed {
  const m = q.meta;
  const va = c.title === VA_COLLECTION;
  return {
    q,
    collectionId: c.id,
    collection: c.title,
    status: statusOf(q),
    domain: m?.nremtDomain ?? domainOfTitle(c.title),
    jurisdiction: m?.jurisdiction ?? (va ? "virginia" : "national"),
    target: m?.target ?? (va ? "course-final" : "both"),
  };
}
export const placedItems = (w: Workspace): Placed[] =>
  (w.questionCollections || []).flatMap((c) => c.items.map((q) => place(q, c)));
export const countsNremt = (p: Placed) =>
  p.jurisdiction === "national" && p.target !== "course-final";

// ---------- coverage ----------
export interface Cell {
  reviewed: number;
  verified: number;
  other: number;
}
const empty = (): Cell => ({ reviewed: 0, verified: 0, other: 0 });
const bump = (c: Cell, s: ItemStatus) => {
  if (s === "reviewed") c.reviewed++;
  else if (s === "verified") c.verified++;
  else c.other++;
};
export interface Coverage {
  byDomain: Record<DomainId, Cell>;
  byFormat: Record<ChoiceFormat, Cell>;
  byChapter: Map<number, Cell>;
  grid: Map<string, Cell>; // `${domain}|${chapter}`
  virginia: Cell;
  courseFinalOnly: Cell;
  untagged: Cell;
  unverifiable: { field: string; count: number }[];
  drafts: number;
}
export function coverage(w: Workspace): Coverage {
  const cov: Coverage = {
    byDomain: Object.fromEntries(
      NREMT_DOMAINS.map((d) => [d.id, empty()]),
    ) as Record<DomainId, Cell>,
    byFormat: Object.fromEntries(
      Object.keys(FORMAT_MIX).map((f) => [f, empty()]),
    ) as Record<ChoiceFormat, Cell>,
    byChapter: new Map(),
    grid: new Map(),
    virginia: empty(),
    courseFinalOnly: empty(),
    untagged: empty(),
    unverifiable: [],
    drafts: 0,
  };
  let noDomain = 0,
    noChapter = 0,
    noMental = 0,
    nremtItems = 0;
  for (const p of placedItems(w)) {
    bump(cov.byFormat[p.q.format], p.status);
    if (p.jurisdiction === "virginia") {
      bump(cov.virginia, p.status);
      continue;
    }
    if (p.target === "course-final") {
      bump(cov.courseFinalOnly, p.status);
      continue;
    }
    nremtItems++;
    if (!p.domain) {
      bump(cov.untagged, p.status);
      noDomain++;
    } else bump(cov.byDomain[p.domain], p.status);
    const ch = p.q.meta?.aaosChapter;
    if (ch === undefined) noChapter++;
    else {
      const cell = cov.byChapter.get(ch) ?? empty();
      bump(cell, p.status);
      cov.byChapter.set(ch, cell);
      if (p.domain) {
        const key = p.domain + "|" + ch;
        const g = cov.grid.get(key) ?? empty();
        bump(g, p.status);
        cov.grid.set(key, g);
      }
    }
    if (!p.q.meta?.mentalAction) noMental++;
  }
  // Missing facts are warnings, never silent passes.
  for (const [field, count] of [
    ["NREMT domain", noDomain],
    ["AAOS chapter", noChapter],
    ["mental action", noMental],
  ] as const)
    if (count) cov.unverifiable.push({ field, count });
  void nremtItems;
  for (const d of w.questionDrafts || []) {
    try {
      cov.drafts += JSON.parse(d.body).items.length;
    } catch {}
  }
  return cov;
}
// Denominator bands. Counts only; nothing becomes a percentage of readiness.
export type Band = "no evidence" | "sparse" | "moderate" | "sufficient";
export const band = (n: number): Band =>
  n === 0
    ? "no evidence"
    : n < 5
      ? "sparse"
      : n < 15
        ? "moderate"
        : "sufficient";

// ---------- pools and builders ----------
export interface Filter {
  domains?: DomainId[];
  chapters?: number[];
  formats?: ChoiceFormat[];
  statuses?: ItemStatus[];
  jurisdiction?: Jurisdiction | "any";
  nremtOnly?: boolean;
  collectionId?: string;
  starred?: boolean;
  // "new": never attempted; "seen": attempted at least once (same wording as the learner's history).
  history?: "any" | "new" | "seen";
}
export function pool(w: Workspace, f: Filter = {}): Placed[] {
  const statuses = f.statuses ?? ["reviewed", "verified"];
  const seen =
    f.history && f.history !== "any"
      ? new Set((w.questionAttempts || []).map((a) => a.snapshot.id))
      : undefined;
  return placedItems(w).filter(
    (p) =>
      runnable(p.q) &&
      (!seen || (f.history === "seen") === seen.has(p.q.id)) &&
      statuses.includes(p.status) &&
      (!f.domains?.length || (p.domain && f.domains.includes(p.domain))) &&
      (!f.chapters?.length ||
        (p.q.meta?.aaosChapter !== undefined &&
          f.chapters.includes(p.q.meta.aaosChapter))) &&
      (!f.formats?.length || f.formats.includes(p.q.format)) &&
      (f.jurisdiction === undefined ||
        f.jurisdiction === "any" ||
        p.jurisdiction === f.jurisdiction) &&
      (!f.nremtOnly || countsNremt(p)) &&
      (!f.collectionId || p.collectionId === f.collectionId) &&
      (!f.starred || !!p.q.meta?.starred),
  );
}
export type Rng = () => number;
// Questions that share a case stem stay together, in collection order, at the place
// the first of them was drawn. It never pulls in siblings that were not chosen.
export function keepCases(w: Workspace, items: Placed[]): Placed[] {
  const order = new Map<string, number>();
  for (const c of w.questionCollections || [])
    c.items.forEach((q, i) => order.set(q.id, i));
  const key = (p: Placed) =>
    p.q.case ? p.collectionId + "|" + p.q.case.id : "";
  const groups = new Map<string, Placed[]>();
  for (const p of items)
    if (key(p)) groups.set(key(p), [...(groups.get(key(p)) || []), p]);
  const out: Placed[] = [];
  const done = new Set<string>();
  for (const p of items) {
    const k = key(p);
    if (!k) out.push(p);
    else if (!done.has(k)) {
      done.add(k);
      out.push(
        ...groups
          .get(k)!
          .sort((a, b) => (order.get(a.q.id) ?? 0) - (order.get(b.q.id) ?? 0)),
      );
    }
  }
  return out;
}
function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// Largest-remainder quotas, then redistribution of what a thin group cannot supply.
export function quotas(
  weights: Record<string, number>,
  available: Record<string, number>,
  n: number,
) {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  const out: Record<string, number> = Object.fromEntries(
    Object.keys(weights).map((k) => [k, 0]),
  );
  let left = n;
  let live = keys.filter((k) => (available[k] || 0) > 0);
  while (left > 0 && live.length) {
    const total = live.reduce((a, k) => a + weights[k], 0);
    const raw = live.map((k) => ({
      k,
      x: (left * weights[k]) / total,
    }));
    let placed = 0;
    for (const r of raw) {
      const take = Math.min(Math.floor(r.x), available[r.k] - out[r.k]);
      out[r.k] += take;
      placed += take;
    }
    let rest = left - placed;
    const byRemainder = [...raw].sort(
      (a, b) => b.x - Math.floor(b.x) - (a.x - Math.floor(a.x)),
    );
    for (const r of byRemainder) {
      if (rest <= 0) break;
      if (out[r.k] < available[r.k]) {
        out[r.k]++;
        rest--;
        placed++;
      }
    }
    left -= placed;
    live = live.filter((k) => out[k] < available[k]);
    if (!placed) break;
  }
  return { quotas: out, short: left };
}
export interface Built {
  items: Placed[];
  profile: RunProfile;
  notes: string[];
  short: number;
}
export function buildPractice(
  w: Workspace,
  f: Filter,
  n: number,
  weighting: "blueprint" | "format-mix" | "even",
  rng: Rng = Math.random,
): Built {
  const all = shuffle(pool(w, f), rng);
  const key =
    weighting === "format-mix"
      ? (p: Placed) => p.q.format
      : (p: Placed) => p.domain ?? "untagged";
  const weights: Record<string, number> =
    weighting === "format-mix"
      ? { ...FORMAT_MIX }
      : weighting === "blueprint"
        ? { ...DOMAIN_WEIGHT, untagged: 0 }
        : {};
  const groups = new Map<string, Placed[]>();
  for (const p of all) groups.set(key(p), [...(groups.get(key(p)) || []), p]);
  if (weighting === "even") for (const k of groups.keys()) weights[k] = 1;
  const { quotas: qs, short } = quotas(
    weights,
    Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
    Math.min(n, all.length),
  );
  const items = keepCases(
    w,
    shuffle(
      Object.entries(qs).flatMap(([k, c]) => (groups.get(k) || []).slice(0, c)),
      rng,
    ),
  );
  const notes: string[] = [];
  if (items.length < n)
    notes.push(`Only ${items.length} runnable questions match.`);
  return {
    items,
    short,
    notes,
    profile: {
      kind: f.domains?.length === 1 ? "domain" : "custom",
      scored: false,
      reviewedFallbacks: items.filter((p) => p.status !== "verified").length,
      note: "Weighting: " + weighting,
    },
  };
}
// Timed mock exam: national, NREMT-targeted, never draft, MR shape enforced.
export function buildMock(
  w: Workspace,
  n: number,
  rng: Rng = Math.random,
): Built & { excludedShape: number; thin: DomainId[]; verified: number } {
  const count = Math.max(MOCK_MIN, Math.min(MOCK_MAX, Math.round(n)));
  const notes: string[] = [];
  const eligible = pool(w, {
    nremtOnly: true,
    statuses: ["reviewed", "verified"],
  });
  // The five NREMT item types only; typed answers are a training format.
  const shaped = eligible.filter((p) => mrShapeOk(p.q) && NREMT_FORMATS.includes(p.q.format));
  const excludedShape = eligible.filter((p) => !mrShapeOk(p.q)).length;
  const tagged = shaped.filter((p) => p.domain);
  const verifiedFirst = (xs: Placed[]) => [
    ...shuffle(
      xs.filter((p) => p.status === "verified"),
      rng,
    ),
    ...shuffle(
      xs.filter((p) => p.status !== "verified"),
      rng,
    ),
  ];
  const groups = new Map<DomainId, Placed[]>();
  for (const d of NREMT_DOMAINS)
    groups.set(d.id, verifiedFirst(tagged.filter((p) => p.domain === d.id)));
  const { quotas: qs, short } = quotas(
    DOMAIN_WEIGHT,
    Object.fromEntries([...groups].map(([k, v]) => [k, v.length])),
    count,
  );
  const items = keepCases(
    w,
    shuffle(
      NREMT_DOMAINS.flatMap((d) => groups.get(d.id)!.slice(0, qs[d.id])),
      rng,
    ),
  );
  const thin = NREMT_DOMAINS.filter(
    (d) => qs[d.id] < Math.round((count * DOMAIN_WEIGHT[d.id]) / 99),
  ).map((d) => d.id);
  if (short)
    notes.push(
      `${short} short of ${count}: not enough tagged reviewed or verified questions.`,
    );
  if (items.length < MOCK_MIN)
    notes.push(
      `A scored mock exam needs at least ${MOCK_MIN} questions; ${items.length} are available.`,
    );
  return {
    items,
    short,
    notes,
    excludedShape,
    thin,
    verified: items.filter((p) => p.status === "verified").length,
    profile: {
      kind: "mock",
      scored: true,
      reviewedFallbacks: items.filter((p) => p.status !== "verified").length,
      note: `Blueprint-weighted (${NREMT_DOMAINS.map((d) => d.low + "–" + d.high).join(" / ")}). Time ${MOCK_MINUTES} min.`,
    },
  };
}
export function originsOf(items: Placed[]) {
  return Object.fromEntries(items.map((p) => [p.q.id, p.collectionId]));
}

// ---------- honest adaptivity ----------
export interface History {
  attempts: number;
  independentCorrect: number;
  lastCorrect?: boolean;
  lastTime: number;
  due: boolean;
  misses: number;
}
export function historyOf(w: Workspace, q: ChoiceItem, now: number): History {
  const same = (w.questionAttempts || []).filter(
    (a) => a.snapshot.id === q.id && demand(a.snapshot) === demand(q),
  );
  const last = same.reduce<(typeof same)[number] | undefined>(
    (m, a) => (!m || a.time >= m.time ? a : m),
    undefined,
  );
  return {
    attempts: same.length,
    independentCorrect: same.filter((a) => a.correct && a.assistance === "none")
      .length,
    lastCorrect: last?.correct,
    lastTime: last?.time ?? 0,
    due: !!same.length && questionReview(w, q, now).isDue,
    misses: same.filter((a) => !a.correct).length,
  };
}
export interface DomainEvidence {
  domain: DomainId;
  items: number;
  seenItems: number;
  attempts: number;
  correct: number;
  sittings: number;
  band: Band;
}
export function domainEvidence(w: Workspace): DomainEvidence[] {
  const placed = placedItems(w).filter(countsNremt);
  const byId = new Map(placed.map((p) => [p.q.id, p]));
  return NREMT_DOMAINS.map((d) => {
    const items = placed.filter((p) => p.domain === d.id);
    const atts = (w.questionAttempts || []).filter(
      (a) => byId.get(a.snapshot.id)?.domain === d.id,
    );
    return {
      domain: d.id,
      items: items.length,
      seenItems: new Set(atts.map((a) => a.snapshot.id)).size,
      attempts: atts.length,
      correct: atts.filter((a) => a.correct).length,
      sittings: new Set(atts.map((a) => a.runId)).size,
      band: band(atts.length),
    };
  });
}
// Target misses, thin domains and due items, ordered by the learner's own history.
export function buildAdaptive(
  w: Workspace,
  f: Filter,
  n: number,
  now = Date.now(),
  rng: Rng = Math.random,
): Built {
  const evidence = new Map(domainEvidence(w).map((e) => [e.domain, e]));
  const scored = pool(w, f).map((p) => {
    const h = historyOf(w, p.q, now);
    const thin = p.domain ? evidence.get(p.domain)!.band : "no evidence";
    let s = 0;
    const why: string[] = [];
    if (h.attempts && h.lastCorrect === false)
      ((s += 100), why.push("missed last time"));
    if (h.due) ((s += 60), why.push("review due"));
    if (!h.attempts) ((s += 30), why.push("not tried yet"));
    if (thin === "no evidence" || thin === "sparse")
      ((s += 20), why.push("thin domain"));
    s += Math.min(h.misses, 5) * 4;
    return { p, s, why, r: rng() };
  });
  const pick = scored.sort((a, b) => b.s - a.s || a.r - b.r).slice(0, n);
  const items = pick.filter((x) => x.s > 0).map((x) => x.p);
  const rest = pick.filter((x) => x.s === 0).map((x) => x.p);
  return {
    items: keepCases(w, [...items, ...rest]),
    short: Math.max(0, n - pick.length),
    notes: [
      "Chosen by your own misses, due reviews and thin domains. This is a targeting rule, not an ability estimate.",
    ],
    profile: {
      kind: "weak",
      scored: false,
      reviewedFallbacks: pick.filter((x) => x.p.status !== "verified").length,
      note: "Targeted",
    },
  };
}
export const MIN_DISTRACTOR_ATTEMPTS = 5;
export interface DistractorRow {
  optionId: string;
  text: string;
  key: boolean;
  chosen: number;
}
export function distractorUsage(w: Workspace, q: ChoiceItem) {
  const same = (w.questionAttempts || []).filter(
    (a) => a.snapshot.id === q.id && demand(a.snapshot) === demand(q),
  );
  const rows: DistractorRow[] = (q.format === "numeric" ? [] : q.options).map(
    (o) => ({
      optionId: o.id,
      text: o.text,
      key: q.key.includes(o.id) || q.key.some((k) => k.endsWith("=" + o.id)),
      chosen: same.filter((a) =>
        a.response.some((r) => r === o.id || r.endsWith("=" + o.id)),
      ).length,
    }),
  );
  return {
    attempts: same.length,
    assessed: same.length >= MIN_DISTRACTOR_ATTEMPTS,
    rows,
  };
}

// ---------- run summary ----------
export interface RunLine {
  q: ChoiceItem;
  domain?: DomainId;
  answered: boolean;
  correct: boolean;
  assistance?: "none" | "assisted" | "revealed" | "unknown";
  attemptId?: string;
}
// Correctness is the first checked attempt in this run (practice) or the settled
// attempt (test). Unanswered counts as missed. Nothing is re-graded here.
export function runLines(w: Workspace, r: AssessmentRun): RunLine[] {
  return r.items.map((q) => {
    const first = (w.questionAttempts || [])
      .filter((a) => a.runId === r.id && a.snapshot.id === q.id)
      .sort((a, b) => a.time - b.time)[0];
    const origin = r.origins?.[q.id];
    const title = (w.questionCollections || []).find(
      (c) => c.id === origin,
    )?.title;
    const domain =
      q.meta?.nremtDomain ??
      (title ? domainOfTitle(title) : undefined) ??
      domainOfTitle(
        (w.questionCollections || []).find((c) =>
          c.items.some((x) => x.id === q.id),
        )?.title || "",
      );
    return {
      q,
      domain,
      answered: (r.responses[q.id] || []).length > 0,
      correct: !!first?.correct,
      assistance: first?.assistance,
      attemptId: first?.id,
    };
  });
}
export function byDomain(lines: RunLine[]) {
  const m = new Map<string, { correct: number; total: number }>();
  for (const l of lines) {
    const k = l.domain ?? "untagged";
    const e = m.get(k) ?? { correct: 0, total: 0 };
    e.total++;
    if (l.correct) e.correct++;
    m.set(k, e);
  }
  return m;
}
// Missed items for a "practice missed" run, minus anything since retired or disputed.
export function currentMissed(w: Workspace, lines: RunLine[]) {
  const live = new Map(
    (w.questionCollections || []).flatMap((c) => c.items).map((q) => [q.id, q]),
  );
  return lines
    .filter((l) => !l.correct)
    .map((l) => l.q)
    .filter((q) => {
      const now = live.get(q.id);
      return !now || runnable(now);
    });
}

// ---------- advisory lint (never an aggregate score) ----------
export interface Finding {
  code:
    | "self-revision"
    | "build-list-instruction"
    | "position-skew"
    | "near-duplicate"
    | "answer-leak"
    | "missing-rationale"
    | "mr-shape"
    | "no-source"
    | "unverifiable";
  itemId?: string;
  message: string;
}
const STOP = new Set(
  "the a an and or of to in on for with is are was were be by as at it this that from which what when who will not all any can may".split(
    " ",
  ),
);
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .split(/[^a-z0-9]+/)
    .filter((x) => x.length > 2 && !STOP.has(x));
const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a),
    B = new Set(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both);
};
export function lintItems(items: ChoiceItem[]): Finding[] {
  const out: Finding[] = [];
  const label = (q: ChoiceItem, i: number) => `Question ${i + 1}`;
  items.forEach((q, i) => {
    const generatedText = [q.prompt, q.explanation, ...q.options.map((o) => o.rationale), ...(q.rows || []).map((r) => r.rationale)].join(" ");
    if (/\b(?:let['’]s (?:replace|change|revise|refine|look)|(?:revised|updated) (?:key|rationale|token|row)|actually,? (?:let|use|replace))\b/i.test(generatedText))
      out.push({ code: "self-revision", itemId: q.id, message: `${label(q, i)}: the draft appears to contain model self-revision. Check the final rows, key and explanation for contradictions.` });
    if (q.format === "build-list" && /\b(?:include|use|place|select|arrange|order)\s+(?:all|every)\b/i.test(q.prompt))
      out.push({ code: "build-list-instruction", itemId: q.id, message: `${label(q, i)}: the prompt says to use all options, but this build list requires at least one option to be left out.` });
    const prompt = new Set(words(q.prompt));
    // Answer leak: most content words of a keyed option already sit in the stem.
    if (q.format === "single-choice" || q.format === "multiple-response")
      for (const k of q.key) {
        const o = q.options.find((o) => o.id === k);
        const ws = o ? words(o.text) : [];
        if (
          ws.length >= 2 &&
          ws.filter((x) => prompt.has(x)).length / ws.length >= 0.75
        )
          out.push({
            code: "answer-leak",
            itemId: q.id,
            message: `${label(q, i)}: the keyed option "${o!.text}" repeats the stem's own words.`,
          });
      }
    const missing = (q.format === "numeric" ? [] : q.options).filter(
      (o) =>
        !o.rationale.trim() &&
        !(q.key.includes(o.id) || q.key.some((k) => k.endsWith("=" + o.id))),
    );
    if (missing.length)
      out.push({
        code: "missing-rationale",
        itemId: q.id,
        message: `${label(q, i)}: ${missing.length} distractor(s) have no rationale naming the misconception.`,
      });
    if ((q.meta?.target === "nremt" || q.meta?.target === "both") && !mrShapeOk(q))
      out.push({
        code: "mr-shape",
        itemId: q.id,
        message: `${label(q, i)}: multiple response on the NREMT is 2 of 5 or 3 of 6; this one is ${q.key.length} of ${q.options.length}. Fine for training, excluded from scored mock exams.`,
      });
    if (!q.source.excerpt.trim())
      out.push({
        code: "no-source",
        itemId: q.id,
        message: `${label(q, i)}: no source passage is bound yet.`,
      });
    const m = q.meta;
    const unknown = [
      !m?.nremtDomain && "NREMT domain",
      m?.aaosChapter === undefined && "AAOS chapter",
      !m?.mentalAction && "mental action",
    ].filter(Boolean);
    if (unknown.length)
      out.push({
        code: "unverifiable",
        itemId: q.id,
        message: `${label(q, i)}: no ${unknown.join(", ")} set, so blueprint coverage cannot count it.`,
      });
  });
  // Answer-position skew over single-choice items in the set.
  const singles = items.filter((q) => q.format === "single-choice");
  if (singles.length >= 6) {
    const pos = new Map<number, number>();
    for (const q of singles) {
      const p = q.options.findIndex((o) => o.id === q.key[0]);
      pos.set(p, (pos.get(p) || 0) + 1);
    }
    for (const [p, c] of pos)
      if (c / singles.length > 0.5)
        out.push({
          code: "position-skew",
          message: `${c} of ${singles.length} single-choice answers sit at position ${p + 1}. Shuffle the options.`,
        });
  }
  const toks = items.map((q) => words(q.prompt));
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++)
      if (jaccard(toks[i], toks[j]) >= 0.8)
        out.push({
          code: "near-duplicate",
          itemId: items[j].id,
          message: `${label(items[j], j)} nearly repeats question ${i + 1}'s stem.`,
        });
  return out;
}

// ---------- import of authoring drafts (draft-only) ----------
// Everything a file says about status, authority or key confirmation is discarded.
export function sanitizeImported(q: any, batchId: string) {
  const m = q?.meta && typeof q.meta === "object" ? { ...q.meta } : {};
  delete m.authority;
  delete m.starred;
  const meta = {
    ...m,
    status: "draft" as const,
    keyOrigin: "agent" as const,
    batchId: m.batchId || batchId,
  };
  validateMeta(meta);
  return { ...q, meta };
}
export function importDraftBody(
  w: Workspace,
  body: string,
  now = Date.now(),
): { workspace: Workspace; added: number; skipped: number } {
  const parsed = JSON.parse(body);
  if (
    !parsed ||
    typeof parsed.id !== "string" ||
    !Array.isArray(parsed.items) ||
    typeof parsed.title !== "string"
  )
    throw new Error("This is not a Lumen authoring draft.");
  const have = new Set([
    ...(w.questionCollections || []).flatMap((c) => c.items.map((q) => q.id)),
    ...(w.questionDrafts || []).flatMap((d) => {
      try {
        return JSON.parse(d.body).items.map((q: ChoiceItem) => q.id);
      } catch {
        return [];
      }
    }),
  ]);
  const fresh = parsed.items.filter((q: any) => !have.has(q.id));
  const skipped = parsed.items.length - fresh.length;
  if (!fresh.length) return { workspace: w, added: 0, skipped };
  const items = fresh.map((q: any) => sanitizeImported(q, parsed.id));
  const existing = (w.questionDrafts || []).find(
    (d) => d.collectionId === parsed.id,
  );
  let collection = { id: parsed.id, title: parsed.title, items, updated: now };
  let id: string = crypto.randomUUID();
  let drafts = w.questionDrafts || [];
  if (existing) {
    const prior = JSON.parse(existing.body) as QuestionCollection;
    collection = { ...prior, items: [...prior.items, ...items], updated: now };
    id = existing.id;
    drafts = drafts.filter((d) => d.id !== existing.id);
  } else if ((w.questionCollections || []).some((c) => c.id === parsed.id))
    collection.id = parsed.id + ":import";
  const next: Workspace = {
    ...w,
    questionDrafts: [
      ...drafts,
      {
        id,
        collectionId: collection.id,
        body: JSON.stringify(collection),
        updated: now,
      },
    ],
  };
  validateAssessmentWorkspace(next);
  return { workspace: next, added: items.length, skipped };
}
// Learner confirms the key against the cited passage, then marks the item reviewed.
export function confirmAndReview(q: ChoiceItem): ChoiceItem {
  return {
    ...q,
    meta: { ...q.meta, keyOrigin: "learner", status: "reviewed" },
  };
}
export { isSequence };
