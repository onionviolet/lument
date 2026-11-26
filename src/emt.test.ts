import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { blank } from "./model";
import {
  answerRun,
  checkPractice,
  demand,
  gradeChoice,
  newItem,
  blankFor,
  recordSourceReview,
  saveCollection,
  setItemMeta,
  setRunProgress,
  startRun,
  submitRun,
  validateItem,
  validateAssessmentWorkspace,
  mrShapeOk,
  type ChoiceItem,
  type DomainId,
  type ItemMeta,
} from "./assessment";
import { backup, validate } from "./storage";
import { exportBackup, readBackup, needsModel2 } from "./backup";
import {
  buildAdaptive,
  buildMock,
  buildPractice,
  byDomain,
  coverage,
  currentMissed,
  distractorUsage,
  importDraftBody,
  lintItems,
  quotas,
  runLines,
  sanitizeImported,
} from "./emt";

const src = {
  id: "s",
  revision: "r1",
  title: "Synthetic source",
  excerpt: "SYNTHETIC passage, not clinical content.",
};
function ws() {
  const w = blank();
  w.sources = [
    {
      id: "s",
      title: "Synthetic source",
      location: "synthetic",
      author: "fixture",
      kind: "text",
      current: "r1",
      missing: false,
      revisions: [
        { id: "r1", text: src.excerpt, original: "x", name: "s.txt", modified: 1, created: 1 },
      ],
    },
  ];
  return w;
}
const DOMS: DomainId[] = [
  "scene-size-up",
  "primary-assessment",
  "secondary-assessment",
  "treatment-transport",
  "operations",
];
let n = 0;
function item(meta: ItemMeta = {}, over: Partial<ChoiceItem> = {}): ChoiceItem {
  n++;
  return {
    ...newItem(src),
    id: "q" + n,
    prompt: `SYNTHETIC stem number ${n} about widget ${n * 7}?`,
    options: [
      { id: "a", text: "Alpha " + n, rationale: "synthetic a" },
      { id: "b", text: "Beta " + n, rationale: "synthetic b" },
      { id: "c", text: "Gamma " + n, rationale: "synthetic c" },
      { id: "d", text: "Delta " + n, rationale: "synthetic d" },
    ],
    key: ["b"],
    explanation: "synthetic",
    meta,
    ...over,
  };
}
function bank(per = 20) {
  let w = ws();
  const make = (d: DomainId, status: "reviewed" | "verified") =>
    item({
      nremtDomain: d,
      status,
      target: "nremt",
      jurisdiction: "national",
      aaosChapter: 5,
      mentalAction: "branch selection",
      ...(status === "verified"
        ? { authority: [{ id: "x", kind: "instructor" as const, title: "synthetic", date: "2026-01-01", note: "" }] }
        : {}),
    });
  const items: ChoiceItem[] = [];
  for (const d of DOMS)
    for (let i = 0; i < per; i++) items.push(make(d, i % 4 === 0 ? "verified" : "reviewed"));
  w = saveCollection(w, { id: "all", title: "EMT synthetic", items, updated: 1 });
  return w;
}

describe("item metadata", () => {
  it("verified needs an authority record, and a Virginia one needs a dated record", () => {
    expect(() => validateItem(item({ status: "verified" }))).toThrow(/authority/);
    const rec = { id: "r", kind: "protocol" as const, title: "synthetic", date: "", note: "" };
    expect(() =>
      validateItem(item({ status: "verified", jurisdiction: "virginia", authority: [rec] })),
    ).toThrow(/dated/);
    validateItem(
      item({ status: "verified", jurisdiction: "virginia", authority: [{ ...rec, date: "2026-02-03" }] }),
    );
  });
  it("an agent-written key cannot be reviewed; the learner confirms it", () => {
    expect(() => validateItem(item({ status: "reviewed", keyOrigin: "agent" }))).toThrow(/agent/);
    validateItem(item({ status: "draft", keyOrigin: "agent" }));
    validateItem(item({ status: "reviewed", keyOrigin: "learner" }));
  });
  it("a stale source review cannot be promoted to reviewed through a status edit", () => {
    let q = recordSourceReview(item({ status: "draft", keyOrigin: "agent" }), "Codex", "2026-10-26", "synthetic");
    q = { ...q, explanation: "changed after review", meta: { ...q.meta, status: "disputed" } };
    const w = saveCollection(ws(), { id: "stale", title: "EMT synthetic", items: [q], updated: 1 });
    expect(() => setItemMeta(w, q.id, { status: "reviewed" })).toThrow(/stale/);
  });
  it("rejects unknown metadata fields", () => {
    expect(() => validateItem(item({ bogus: 1 } as any))).toThrow();
  });
  it("saveCollection refuses draft items", () => {
    expect(() =>
      saveCollection(ws(), { id: "c", title: "t", items: [item({ status: "draft", keyOrigin: "agent" })], updated: 1 }),
    ).toThrow(/draft/i);
  });
  it("promotion keeps revision, demand and history", () => {
    let w = ws();
    const q = item({ status: "reviewed" });
    w = saveCollection(w, { id: "c", title: "t", items: [q], updated: 1 });
    w = startRun(w, w.questionCollections![0], "practice", [w.questionCollections![0].items[0]], 0, 1000);
    const run = w.assessmentRuns![0];
    w = answerRun(w, run.id, q.id, ["b"], 1100);
    w = checkPractice(w, run.id, q.id, 1200);
    const before = w.questionCollections![0].items[0];
    const auth = { id: "i", kind: "instructor" as const, title: "synthetic key sheet", date: "2026-03-04", note: "" };
    const after = setItemMeta(w, q.id, { status: "verified", authority: [auth] });
    const item2 = after.questionCollections![0].items[0];
    expect(item2.revision).toBe(before.revision);
    expect(demand(item2)).toBe(demand(before));
    expect(after.questionAttempts).toEqual(w.questionAttempts);
    expect(after.assessmentRuns).toEqual(w.assessmentRuns);
    validateAssessmentWorkspace(after);
    // retiring keeps history, and retired items no longer run
    const retired = setItemMeta(after, q.id, { status: "retired" });
    expect(() =>
      startRun(retired, retired.questionCollections![0], "practice", [retired.questionCollections![0].items[0]]),
    ).toThrow(/cannot be practiced/);
    expect(retired.questionAttempts).toEqual(w.questionAttempts);
    // an edit that does change the key still bumps revision
    const edited = saveCollection(retired, {
      ...retired.questionCollections![0],
      items: [{ ...retired.questionCollections![0].items[0], key: ["c"] }],
    });
    expect(edited.questionCollections![0].items[0].revision).toBe(before.revision + 1);
  });
  it("status edits do not require leaving an active test", () => {
    let w = bank(2);
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items.slice(0, 2));
    expect(() => setItemMeta(w, c.items[5].id, { status: "disputed" })).not.toThrow();
  });
});

describe("new formats grade by their own contract", () => {
  const base = () => ({ ...newItem(src), id: "f", prompt: "SYNTHETIC", explanation: "", hints: [] });
  it("options table needs one column per row, all-or-nothing", () => {
    const q: ChoiceItem = {
      ...base(),
      format: "options-table",
      rule: "exact-table-v1",
      options: [
        { id: "x", text: "Col X", rationale: "" },
        { id: "y", text: "Col Y", rationale: "" },
      ],
      rows: [
        { id: "r1", text: "Row 1", rationale: "" },
        { id: "r2", text: "Row 2", rationale: "" },
      ],
      key: ["r1=x", "r2=y"],
    };
    validateItem(q);
    expect(gradeChoice(q, ["r1=x", "r2=y"])).toBe(true);
    expect(gradeChoice(q, ["r1=x"])).toBe(false);
    expect(gradeChoice(q, ["r1=x", "r2=x"])).toBe(false);
    expect(() => gradeChoice(q, ["r1=x", "r1=y"])).toThrow();
    expect(() => gradeChoice(q, ["r9=x"])).toThrow();
    expect(() => validateItem({ ...q, key: ["r1=x"] })).toThrow();
    expect(demand(q)).not.toBe(demand({ ...q, rows: [{ ...q.rows![0], text: "Other" }, q.rows![1]] }));
  });
  it("ordering and build list grade the exact sequence", () => {
    const options = ["a", "b", "c", "d"].map((id) => ({ id, text: "Step " + id, rationale: "" }));
    const ord: ChoiceItem = { ...base(), format: "ordering", rule: "exact-sequence-v1", options, key: ["c", "a", "d", "b"] };
    validateItem(ord);
    expect(gradeChoice(ord, ["c", "a", "d", "b"])).toBe(true);
    expect(gradeChoice(ord, ["a", "c", "d", "b"])).toBe(false);
    expect(demand(ord)).not.toBe(demand({ ...ord, key: ["a", "c", "d", "b"] }));
    expect(() => validateItem({ ...ord, key: ["c", "a"] })).toThrow();
    const build: ChoiceItem = { ...ord, format: "build-list", key: ["b", "d"] };
    validateItem(build);
    expect(gradeChoice(build, ["b", "d"])).toBe(true);
    expect(gradeChoice(build, ["d", "b"])).toBe(false);
    expect(() => validateItem({ ...build, key: ["a", "b", "c", "d"] })).toThrow();
    expect(() => validateItem({ ...ord, rule: "exact-set-v1" })).toThrow();
  });
  it("blankFor makes a structurally right empty shell", () => {
    expect(blankFor("options-table", src).rows).toHaveLength(2);
    expect(blankFor("ordering", src).options.length).toBeGreaterThanOrEqual(3);
  });
  it("a run of every format saves, submits and validates", () => {
    let w = ws();
    const mk = (id: string, extra: Partial<ChoiceItem>): ChoiceItem => ({ ...base(), id, ...extra });
    const options = ["a", "b", "c"].map((id) => ({ id, text: "Opt " + id + id, rationale: "r" }));
    const items = [
      mk("o", { prompt: "SYNTHETIC ordering", format: "ordering", rule: "exact-sequence-v1", options, key: ["b", "c", "a"] }),
      mk("t", {
        prompt: "SYNTHETIC table",
        format: "options-table",
        rule: "exact-table-v1",
        options: options.slice(0, 2),
        rows: [{ id: "r1", text: "R1", rationale: "" }, { id: "r2", text: "R2", rationale: "" }],
        key: ["r1=a", "r2=b"],
      }),
    ];
    w = saveCollection(w, { id: "c", title: "mixed", items, updated: 1 });
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, "o", ["b", "c", "a"]);
    w = answerRun(w, id, "t", ["r1=a", "r2=a"]);
    w = submitRun(w, id);
    expect(w.assessmentRuns![0].score).toBe(1);
    validateAssessmentWorkspace(w);
    expect(needsModel2(w)).toBe(true);
  });
});

describe("quiz progress", () => {
  it("stores position and flags and rejects strays", () => {
    let w = bank(2);
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items.slice(0, 3), 0, Date.now(), { nav: "forward" });
    const r = w.assessmentRuns![0];
    w = setRunProgress(w, r.id, { position: 2, flags: [c.items[1].id] });
    expect(w.assessmentRuns![0].position).toBe(2);
    expect(() => setRunProgress(w, r.id, { flags: ["nope"] })).toThrow();
    expect(() => setRunProgress(w, r.id, { position: 9 })).toThrow();
    validateAssessmentWorkspace(w);
  });
});

describe("old data keeps working (fixtures captured before this change)", () => {
  it("restores a v1 JSON backup and a v2 zip, with no new fields added", async () => {
    const v1 = JSON.parse(readFileSync("src/fixtures/old-v1-backup.json", "utf8"));
    const w1 = validate(v1);
    expect(w1.questionCollections).toHaveLength(1);
    expect(w1.assessmentRuns).toHaveLength(2);
    expect(needsModel2(w1)).toBe(false);
    const zip = new Blob([readFileSync("src/fixtures/old-v2-backup.lumen.zip")]);
    const r = await readBackup(zip);
    expect(r.version).toBe(2);
    expect(r.workspace.questionAttempts).toHaveLength(w1.questionAttempts!.length);
    // re-export of unchanged old content stays version 2
    const out = await exportBackup(r.workspace, async () => undefined);
    const again = await readBackup(out.blob);
    expect(again.version).toBe(2);
    expect(again.workspace).toEqual(r.workspace);
    // promoting an old item writes version 3, which also reads back
    const promoted = setItemMeta(r.workspace, "o1", { status: "verified", authority: [{ id: "a", kind: "instructor", title: "synthetic", date: "2026-01-01", note: "" }] });
    const out3 = await exportBackup(promoted, async () => undefined);
    const back3 = await readBackup(out3.blob);
    expect(back3.version).toBe(3);
    expect(back3.workspace.questionCollections![0].items[0].meta?.status).toBe("verified");
    expect(JSON.stringify(validate({ ...backup(promoted), version: 1 } as any, { version: 1 }))).toBeTruthy();
  });
  it("legacy items read as reviewed and still run", () => {
    const w = validate(JSON.parse(readFileSync("src/fixtures/old-v1-backup.json", "utf8")));
    const c = w.questionCollections![0];
    expect(buildPractice(w, {}, 10, "even").items).toHaveLength(c.items.length);
  });
});

describe("coverage and builders", () => {
  it("Virginia and course-final items never count toward NREMT coverage", () => {
    let w = bank(4);
    const va = item({ nremtDomain: "operations", jurisdiction: "virginia", status: "reviewed" });
    const cf = item({ nremtDomain: "operations", target: "course-final", status: "reviewed" });
    w = saveCollection(w, { id: "va", title: "EMT Virginia", items: [va], updated: 1 });
    w = saveCollection(w, { id: "cf", title: "Course final extras", items: [cf], updated: 1 });
    const cov = coverage(w);
    expect(cov.byDomain.operations.reviewed + cov.byDomain.operations.verified).toBe(4);
    expect(cov.virginia.reviewed).toBe(1);
    expect(cov.courseFinalOnly.reviewed).toBe(1);
  });
  it("the title convention tags untagged items, and missing facts are warnings", () => {
    let w = ws();
    w = saveCollection(w, { id: "p", title: "EMT · Primary Assessment", items: [item({})], updated: 1 });
    const cov = coverage(w);
    expect(cov.byDomain["primary-assessment"].reviewed).toBe(1);
    expect(cov.unverifiable.map((u) => u.field)).toContain("AAOS chapter");
  });
  it("quotas follow weights and hand a thin domain's share to the others", () => {
    const q = quotas({ a: 50, b: 50 }, { a: 100, b: 3 }, 20);
    expect(q.quotas).toEqual({ a: 17, b: 3 });
    expect(q.short).toBe(0);
  });
  it("mock exam: 70-120 items, no drafts, no Virginia, no bad MR shape, fallbacks counted", () => {
    let w = bank(60);
    const draftish = item({ nremtDomain: "operations", status: "retired" });
    const va = item({ nremtDomain: "operations", jurisdiction: "virginia", status: "reviewed" });
    const mr = item({ nremtDomain: "operations", status: "reviewed", target: "nremt" }, { format: "multiple-response", key: ["a", "b", "c"] });
    expect(mrShapeOk(mr)).toBe(false);
    w = saveCollection(w, { id: "x", title: "extra", items: [draftish, va, mr], updated: 1 });
    // a draft in an authoring draft is not even in a collection
    const m = buildMock(w, 100, () => 0.3);
    expect(m.items).toHaveLength(100);
    expect(m.items.every((p) => p.status === "reviewed" || p.status === "verified")).toBe(true);
    expect(m.items.some((p) => p.jurisdiction === "virginia")).toBe(false);
    expect(m.items.some((p) => p.q.id === mr.id)).toBe(false);
    expect(m.excludedShape).toBe(1);
    expect(m.profile.scored).toBe(true);
    expect(m.profile.reviewedFallbacks).toBe(m.items.filter((p) => p.status !== "verified").length);
    expect(m.verified + m.profile.reviewedFallbacks).toBe(100);
    const lines = byDomain(
      m.items.map((p) => ({ q: p.q, domain: p.domain, answered: false, correct: false })),
    );
    // primary assessment gets about 41%
    expect(lines.get("primary-assessment")!.total).toBeGreaterThan(35);
    expect(lines.get("primary-assessment")!.total).toBeLessThan(47);
    expect(buildMock(bank(2), 100).notes.join(" ")).toMatch(/at least 70/);
    expect(buildMock(w, 500).items.length).toBeLessThanOrEqual(120);
  });
  it("adaptive picks misses first and never invents a score", () => {
    let w = bank(3);
    const c = w.questionCollections![0];
    const items = c.items.slice(0, 4);
    w = startRun(w, c, "test", items, 0, 1000);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, items[0].id, ["a"], 1100); // wrong
    w = answerRun(w, id, items[1].id, ["b"], 1100); // right
    w = submitRun(w, id, 1200);
    const built = buildAdaptive(w, {}, 3, 1300, () => 0.5);
    expect(built.items[0].q.id).toBe(items[0].id);
    expect(JSON.stringify(built)).not.toMatch(/readiness|predict|likely to pass/i);
  });
  it("summary by domain counts unanswered as missed, and missed excludes retired items", () => {
    let w = bank(3);
    const c = w.questionCollections![0];
    const items = c.items.slice(0, 3);
    w = startRun(w, c, "test", items, 0, 1000);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, items[0].id, ["b"], 1100);
    w = submitRun(w, id, 1200);
    const lines = runLines(w, w.assessmentRuns![0]);
    expect(lines.filter((l) => l.correct)).toHaveLength(1);
    const retired = setItemMeta(w, items[2].id, { status: "retired" });
    expect(currentMissed(retired, runLines(retired, retired.assessmentRuns![0])).map((q) => q.id)).toEqual([items[1].id]);
  });
  it("practice missed retries the edited question, while the run keeps the answered version", () => {
    let w = bank(1);
    const c = w.questionCollections![0];
    const q = c.items[0];
    w = startRun(w, c, "test", [q], 0, 1000);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, q.id, ["a"], 1100); // wrong under key ["b"]
    w = submitRun(w, id, 1200);
    const fixed = { ...q, key: ["a"] };
    w = saveCollection(w, { ...c, items: c.items.map((x) => (x.id === q.id ? fixed : x)), updated: 2 });
    const lines = runLines(w, w.assessmentRuns![0]);
    expect(lines[0].q.key).toEqual(["b"]);
    expect(currentMissed(w, lines)[0].key).toEqual(["a"]);
  });
  it("counts a choice ID containing equals without also counting the suffix as a selected choice", () => {
    let w = ws();
    const q = item({}, {options: [
      { id: "a", text: "Alpha", rationale: "First" },
      { id: "x=a", text: "Beta", rationale: "Second" },
    ], key: ["x=a"]});
    const c = {id: "c", title: "Fixture", items: [q], updated: 1};
    w = startRun(w, c, "test", [q], 0, 1000);
    const id = w.assessmentRuns![0].id;
    w = submitRun(answerRun(w, id, q.id, ["x=a"], 1100), id, 1200);
    expect(distractorUsage(w, q).rows.map(row => [row.key, row.chosen])).toEqual([[false, 0], [true, 1]]);
    expect(distractorUsage(w, { ...q, key: ["a"] }).attempts).toBe(0);
  });
  it("distractor usage stays unassessed under five attempts", () => {
    let w = bank(1);
    const c = w.questionCollections![0];
    const q = c.items[0];
    for (let i = 0; i < 5; i++) {
      w = startRun(w, c, "test", [q], 0, 1000 + i * 100000000);
      const id = w.assessmentRuns!.at(-1)!.id;
      w = answerRun(w, id, q.id, [i % 2 ? "a" : "b"], 1100 + i * 100000000);
      w = submitRun(w, id, 1200 + i * 100000000);
      if (i === 3) expect(distractorUsage(w, q).assessed).toBe(false);
    }
    const u = distractorUsage(w, q);
    expect(u.assessed).toBe(true);
    expect(u.rows.find((r) => r.optionId === "a")!.chosen).toBe(2);
  });
});

describe("lint and import", () => {
  it("flags skew, duplicate stems, answer leaks and missing rationale", () => {
    const items = Array.from({ length: 6 }, () => item({}));
    const skew = items.map((q) => ({ ...q, key: ["c"] }));
    expect(lintItems(skew).some((f) => f.code === "position-skew")).toBe(true);
    const dup = [item({}), { ...item({}), prompt: items[0].prompt }];
    dup[0] = { ...dup[0], prompt: items[0].prompt };
    expect(lintItems(dup).some((f) => f.code === "near-duplicate")).toBe(true);
    const leak = { ...item({}), prompt: "SYNTHETIC which is the rapid transport priority patient", options: [
      { id: "a", text: "rapid transport priority patient", rationale: "" },
      { id: "b", text: "unrelated thing", rationale: "" },
    ], key: ["a"] };
    const f = lintItems([leak]);
    expect(f.some((x) => x.code === "answer-leak")).toBe(true);
    expect(f.some((x) => x.code === "missing-rationale")).toBe(true);
    expect(f.every((x) => !("score" in x))).toBe(true);
  });
  it("import forces draft, drops authority, and is idempotent", () => {
    const q = { ...item({ status: "verified", authority: [{ id: "x", kind: "instructor", title: "t", date: "2026-01-01", note: "" }] }), id: "imp:1", source: { id: "", revision: "", title: "unbound", excerpt: "" } };
    expect(sanitizeImported(q, "b").meta).toMatchObject({ status: "draft", keyOrigin: "agent" });
    expect(sanitizeImported(q, "b").meta.authority).toBeUndefined();
    const body = JSON.stringify({ id: "emt-batch", title: "EMT import", items: [q], updated: 0 });
    const once = importDraftBody(ws(), body);
    expect(once.added).toBe(1);
    const twice = importDraftBody(once.workspace, body);
    expect(twice.added).toBe(0);
    expect(twice.skipped).toBe(1);
    expect(twice.workspace.questionDrafts).toHaveLength(1);
    expect(once.workspace.questionCollections ?? []).toHaveLength(0);
    expect(() => importDraftBody(ws(), "{}")).toThrow();
  });
});

// Real importer output lives only in git-ignored work/; this runs when it exists.
import { existsSync, readdirSync } from "node:fs";
const IMPORT_DIR = "work/emt-import";
describe.skipIf(!existsSync(IMPORT_DIR))("importer output imports into the app", () => {
  it("every draft file imports as drafts, idempotently, and serializes in a v3 backup", async () => {
    let w = blank();
    let total = 0;
    for (const f of readdirSync(IMPORT_DIR).filter((f) => f.endsWith(".draft.json"))) {
      const body = readFileSync(`${IMPORT_DIR}/${f}`, "utf8");
      const r = importDraftBody(w, body);
      expect(r.added).toBeGreaterThan(0);
      w = r.workspace;
      total += r.added;
      expect(importDraftBody(w, body).added).toBe(0);
    }
    expect(total).toBeGreaterThan(0);
    for (const d of w.questionDrafts!)
      for (const q of JSON.parse(d.body).items) {
        expect(q.meta.status).toBe("draft");
        expect(q.meta.keyOrigin).toBe("agent");
        expect(q.meta.authority).toBeUndefined();
      }
    const out = await exportBackup(w, async () => undefined);
    expect((await readBackup(out.blob)).version).toBe(3);
  });
});

describe("generated drafts (fixture JSON, not a live model)", () => {
  it("keep only blueprint hints and always arrive as agent-keyed drafts", async () => {
    const { parseAssessmentDraft } = await import("./assessment");
    const ctx = [{ kind: "source" as const, id: "s", title: "Synthetic", text: "SYNTHETIC passage.", revision: "r1" }];
    const draft = parseAssessmentDraft(
      {
        title: "Generated",
        items: [
          {
            prompt: "SYNTHETIC?",
            format: "single-choice",
            options: [
              { id: "a", text: "A", rationale: "r" },
              { id: "b", text: "B", rationale: "r" },
            ],
            key: ["a"],
            rule: "exact-set-v1",
            explanation: "e",
            hints: [],
            sourceId: "s",
            meta: { nremtDomain: "operations", aaosChapter: 4, status: "verified", authority: [{ id: "x" }], keyOrigin: "learner", bogus: 1 },
          },
        ],
      },
      ctx,
      "art1",
    );
    const m = draft.items[0].meta!;
    expect(m).toMatchObject({ status: "draft", keyOrigin: "agent", nremtDomain: "operations", aaosChapter: 4, batchId: "art1" });
    expect(m.authority).toBeUndefined();
    expect((m as any).bogus).toBeUndefined();
  });
});

describe("fill in the blank", () => {
  const blank = (): ChoiceItem => ({
    ...newItem(src),
    id: "fb",
    prompt: "SYNTHETIC: the widgets are sorted by ____.",
    format: "fill-blank",
    rule: "accepted-text-v1",
    options: [
      { id: "a", text: "Color", rationale: "" },
      { id: "b", text: "colour", rationale: "" },
    ],
    key: ["a", "b"],
    explanation: "SYNTHETIC",
    hints: [],
  });
  it("accepts any listed wording, ignoring case and spacing, and nothing else", () => {
    const q = blank();
    validateItem(q);
    expect(gradeChoice(q, ["  COLOR "])).toBe(true);
    expect(gradeChoice(q, ["colour"])).toBe(true);
    expect(gradeChoice(q, ["size"])).toBe(false);
    expect(gradeChoice(q, [])).toBe(false);
    expect(gradeChoice(q, ["   "])).toBe(false);
    expect(() => gradeChoice(q, ["a", "b"])).toThrow();
    expect(() => validateItem({ ...q, key: ["a"] })).toThrow();
    expect(() => validateItem({ ...q, rule: "exact-set-v1" })).toThrow();
  });
  it("runs, submits and stays out of the mock exam", () => {
    let w = ws();
    w = saveCollection(w, { id: "c", title: "EMT · Operations", items: [{ ...blank(), meta: { nremtDomain: "operations", target: "nremt", status: "reviewed" } }], updated: 1 });
    const c = w.questionCollections![0];
    w = startRun(w, c, "test", c.items);
    const id = w.assessmentRuns![0].id;
    w = answerRun(w, id, "fb", ["color"]);
    w = submitRun(w, id);
    expect(w.assessmentRuns![0].score).toBe(1);
    validateAssessmentWorkspace(w);
    expect(buildMock(w, 70).items).toHaveLength(0);
    expect(buildPractice(w, {}, 5, "even").items).toHaveLength(1);
  });
});
