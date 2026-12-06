import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportBackup, readBackup } from "./backup";
import {
  examLock,
  gradeCheck,
  gradeTable,
  guideSheetProblems,
  importGuide,
  guideImportMessage,
  moveGuideToCourse,
  guideLock,
  itemView,
  itemStanding,
  sectionStanding,
  keyMark,
  policyFor,
  revisionMarks,
  progressFor,
  recordAttempt,
  saveProgress,
  savePolicy,
  scoredAttempts,
  validateGuideWorkspace,
  type CoursePolicy,
} from "./guide";
import { blank, type Workspace } from "./model";
import { merge } from "./storage";
import { parseStudySheetDraft, renderStudySheetHtml, validateStudySheet, type StudySheet } from "./study-sheet";

const read = (p: string) => readFileSync(p, "utf8");
const example = (): StudySheet => JSON.parse(read("studio/examples/number-theory-review.sheet.json"));
const review = () => ({ name: "number-theory-review.md", text: read("studio/examples/number-theory-review.md") });
const q = (s: StudySheet, id: string) => s.questions.find((x) => x.id === id)!;
const T0 = Date.UTC(2026, 11, 4, 12);
const currentRevisionOf = (g: { revisions: { id: string; sheet: StudySheet }[]; current: string }) => g.revisions.find((r) => r.id === g.current)!.sheet;

function imported(w = blank()) {
  const r = importGuide(w, example(), { now: T0, review: review() });
  const g = r.workspace.guides![0];
  return { w: r.workspace, g, rev: g.current };
}
const view = (w: Workspace, id: string) => {
  const g = w.guides![0];
  return itemView(g, g.current, q(g.revisions.find((r) => r.id === g.current)!.sheet, id), policyFor(w, g), progressFor(w, g));
};

describe("study sheet v2 (SG1)", () => {
  it("leaves v1 sheets valid and their print byte-identical", () => {
    const demo = JSON.parse(read("studio/examples/counting-demo.sheet.json"));
    expect(validateStudySheet(demo)).toEqual([]);
    expect(renderStudySheetHtml(demo)).toBe(read("src/fixtures/counting-demo.v1.golden.html"));
  });

  it("validates the synthetic example and every key matches a computation", () => {
    const s = example();
    expect(guideSheetProblems(s)).toEqual([]);
    const modpow = (b: number, e: number, m: number) => { let r = 1; for (let i = 0; i < e; i++) r = (r * b) % m; return r; };
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const num = (id: string) => (q(s, id).check as { answer: number }).answer;
    expect(num("Q1")).toBe(17 ** 2 % 5);
    expect(num("Q2")).toBe(modpow(3, 100, 7));
    expect(num("Q3")).toBe(gcd(252, 198));
    expect(num("Q4")).toBe([2, 3, 5, 7, 11].find((p) => 91 % p === 0));
    expect(num("X1")).toBe(modpow(2, 10, 11));
    // Euclid table: every row is a = q·b + r.
    const rows = q(s, "Q3").table!.rows.map((r) => r.map((c) => Number(typeof c === "object" ? c.ask : c)));
    for (const [a, b, qq, r] of rows) expect(a).toBe(qq * b + r);
    // Expansions agree at many points.
    for (let x = -5; x <= 5; x++) {
      expect((x + 2) * (x - 5) === x ** 2 - 3 * x - 10).toBe(true);
      expect((x - 1) ** 3 === x ** 3 - 3 * x ** 2 + 3 * x - 1).toBe(true);
    }
    expect(gradeCheck(q(s, "Q5").check!, "(x+2)(x-5)").correct).toBe(true);
    const between = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((n) => n % 3 === 0).length;
    expect(q(s, "Q7").readings!.map((r) => (r.check as { answer: number }).answer)).toEqual([between(3, 30), between(4, 29)]);
  });

  it("prints questions first and moves answers to their own section", () => {
    const html = renderStudySheetHtml(example());
    const [questions, answers] = html.split("Answers and worked steps");
    expect(answers).toBeDefined();
    expect(questions).not.toContain("Key:");
    expect(questions).not.toContain("<b>Teach:</b>");
    expect(answers).toContain("Key: 18 · computed key");
    expect(answers).toContain("Key: 4 · printed key");
    expect(questions).toContain("Collected work. This guide does not solve or key it.");
    expect(answers).not.toContain("Q8");
  });

  it("rejects solved or keyed collected work and malformed checks", () => {
    const s = example();
    Object.assign(q(s, "Q8"), { steps: ["Let a = 2k + 1"], check: { kind: "numeric", answer: 1, key: "computed" } });
    Object.assign(q(s, "Q1"), { check: { kind: "numeric", answer: "4", key: "computed" } });
    Object.assign(q(s, "Q7"), { check: { kind: "numeric", answer: 10, key: "computed" } });
    Object.assign(q(s, "Q5"), { check: { kind: "expression", answer: "x^2 - 3x - 10", key: "guessed" } });
    const errs = validateStudySheet(s).join("\n");
    expect(errs).toMatch(/Q8: collected work is never solved/);
    expect(errs).toMatch(/Q8: collected work is never keyed/);
    expect(errs).toMatch(/Q1: numeric check needs a finite answer/);
    expect(errs).toMatch(/Q7: a question with readings takes its check per reading/);
    expect(errs).toMatch(/Q5: check.key must be computed or printed/);
    const badPoly = example();
    Object.assign(q(badPoly, "Q6"), { check: { kind: "expression", answer: "x^2 ^ ^", key: "computed" } });
    expect(guideSheetProblems(badPoly).join("\n")).toMatch(/Q6: expression key/);
  });

  it("keeps AI-drafted sheets on v1 with no keys", () => {
    const draft = { title: "t", styles: [{ id: "s", name: "n", lesson: { idea: "i", spot: "s", move: "m", why: "w", trap: "t" } }], questions: [{ id: "A", style: "s", prompt: "p", steps: ["x"], teach: "t", sourceId: "s1", check: { kind: "numeric", answer: 1, key: "computed" } }] };
    expect(() => parseStudySheetDraft(draft, { id: "d", label: "AI", sourceIds: ["s1"], noteIds: [] })).toThrow(/Unknown or executable fields/);
  });
});

describe("guide import and revisions (GL1, GL2, GL6)", () => {
  it("keeps the original review as a source and imports the same file once", () => {
    const { w, g } = imported();
    expect(g.revisions).toHaveLength(1);
    const src = w.sources.find((s) => s.id === g.sourceId)!;
    expect(src.revisions[0].text).toContain("Unit 4 review");
    const again = importGuide(w, example(), { now: T0 + 1, review: review() });
    expect(again.status).toBe("unchanged");
    expect(again.workspace).toBe(w);
  });

  it("adds a changed guide as a new revision with a diff and keeps old attempts pinned", () => {
    let { w, g, rev } = imported();
    w = recordAttempt(w, g, rev, view(w, "Q1"), { part: "check", response: ["4"], correct: true, mark: "computed-key", now: T0 });
    const changed = example();
    q(changed, "Q1").prompt = "Find the remainder when 19² is divided by 5.";
    q(changed, "Q1").check = { kind: "numeric", answer: 1, key: "computed" };
    changed.questions = changed.questions.filter((x) => x.id !== "Q9");
    changed.questions.push({ ...q(changed, "Q4"), id: "Q10", ref: { label: "10", page: 2 } });
    const r = importGuide(w, changed, { now: T0 + 5, review: { ...review(), text: review().text + "\n10. New." } });
    expect(r.status).toBe("revised");
    expect(r.diff).toEqual({ added: ["Q10"], changed: ["Q1"], removed: ["Q9"] });
    const g2 = r.workspace.guides![0];
    expect(g2.revisions).toHaveLength(2);
    expect(r.workspace.sources.find((s) => s.id === g2.sourceId)!.revisions).toHaveLength(2);
    expect(r.workspace.guideAttempts![0].revisionId).toBe(rev);
    expect(() => validateGuideWorkspace(r.workspace)).not.toThrow();
  });

  it("marks items without a source location as drafts", () => {
    const { w } = imported();
    expect(view(w, "X1").status).toBe("draft");
    expect(view(w, "Q1").status).toBe("ready");
  });
});

describe("revision marks (SG7)", () => {
  it("marks new and changed blocks and titles removed ones", () => {
    const before = example();
    const after = example();
    q(after, "Q1").prompt = "Find the remainder of **19**² mod 5.";
    after.questions = after.questions.filter((x) => x.id !== "Q9");
    after.questions.push({ ...q(after, "Q4"), id: "Q10", ref: { label: "10", page: 2 } });
    const m = revisionMarks(before, after);
    expect(m.marks.get("Q10")).toBe("new");
    expect(m.marks.get("Q1")).toBe("changed");
    expect(m.marks.has("Q2")).toBe(false);
    expect(m.removed).toHaveLength(1);
    expect(m.removed[0].id).toBe("Q9");
    expect(m.removed[0].title).toMatch(/^Q9: \S/);
    expect(m.removed[0].title.length).toBeLessThanOrEqual(65);
  });
  it("marks nothing on a first revision or an identical one", () => {
    expect(revisionMarks(undefined, example())).toEqual({ marks: new Map(), removed: [] });
    expect(revisionMarks(example(), example())).toEqual({ marks: new Map(), removed: [] });
  });
});

describe("course policy (GL4)", () => {
  it("never solves, keys or checks a collected item, whether the sheet or the learner tags it", () => {
    let { w, g, rev } = imported();
    const tagged = view(w, "Q8");
    expect(tagged.status).toBe("collected");
    expect([tagged.steps, tagged.check, tagged.table]).toEqual([[], undefined, undefined]);
    expect(() => recordAttempt(w, g, rev, tagged, { part: "self", response: [], correct: true, mark: "self" })).toThrow(/Collected/);
    w = savePolicy(w, { ...policyFor(w, g), collected: [`${g.id}/Q3`] }, T0);
    const mine = view(w, "Q3");
    expect(mine.collected).toBe(true);
    expect([mine.steps, mine.teach, mine.check, mine.table, mine.readings]).toEqual([[], "", undefined, undefined, []]);
  });

  it("locks a course only inside its exam window [start, end)", () => {
    const p: CoursePolicy = { id: "c", aiHelp: "not-allowed", collected: [], examWindows: [{ id: "x", label: "Final", start: 1000, end: 2000 }], updated: 0 };
    expect(examLock(p, 999)).toBeUndefined();
    expect(examLock(p, 1000)?.label).toBe("Final");
    expect(examLock(p, 1999)?.id).toBe("x");
    expect(examLock(p, 2000)).toBeUndefined();
  });
});

describe("disputed readings (GL5)", () => {
  it("offers no check and keeps attempts unscored until the learner picks a reading", () => {
    let { w, g, rev } = imported();
    const open = view(w, "Q7");
    expect(open.status).toBe("disputed");
    expect(open.check).toBeUndefined();
    w = recordAttempt(w, g, rev, open, { part: "self", response: [], correct: true, mark: "self", now: T0 });
    expect(scoredAttempts(w)).toHaveLength(0);
    w = saveProgress(w, g, (p) => ({ resolved: { ...p.resolved, [open.key]: 1 } }), T0);
    const chosen = view(w, "Q7");
    expect(chosen.disputed).toBe(false);
    expect(chosen.check).toMatchObject({ answer: 8 });
    const graded = gradeCheck(chosen.check!, "8");
    w = recordAttempt(w, g, rev, chosen, { part: "check", response: ["8"], correct: graded.correct, rule: graded.rule, mark: keyMark(chosen.check!.key), now: T0 });
    expect(scoredAttempts(w).map((a) => [a.reading, a.correct, a.mark])).toEqual([[1, true, "computed-key"]]);
  });
});

describe("checks and attempts (SG3, SG5, GL3)", () => {
  it("grades through the existing answer formats", () => {
    const s = example();
    expect(gradeCheck(q(s, "Q3").check!, "18")).toEqual({ correct: true, rule: "numeric-tolerance-v1" });
    expect(gradeCheck(q(s, "Q3").check!, "18.5").correct).toBe(false);
    expect(gradeCheck(q(s, "Q6").check!, "x^3-3x^2+3x-1")).toEqual({ correct: true, rule: "integer-polynomial-v1" });
    expect(gradeCheck(q(s, "Q6").check!, "x^3-3x^2-3x-1").correct).toBe(false);
    expect(gradeCheck(q(s, "Q9").check!, "  euclid's ALGORITHM ")).toEqual({ correct: true, rule: "accepted-text-v1" });
    const t = q(s, "Q3").table!;
    expect(gradeTable(t, ["1", "54", "54", "3", "36", "1", "18", "2", "0"]).correct).toBe(true);
    expect(gradeTable(t, ["1", "54", "54", "3", "35", "1", "18", "2", "0"]).cells[4]).toBe(false);
  });

  it("never stores proposed AI feedback as a mark", () => {
    const { w, g, rev } = imported();
    expect(() => recordAttempt(w, g, rev, view(w, "Q5"), { part: "check", response: ["x"], correct: true, mark: "ai-proposal" })).toThrow(/proposal/);
    const ok = recordAttempt(w, g, rev, view(w, "Q5"), { part: "check", response: ["x"], correct: null, mark: "ai-proposal", proposal: "Check the sign of the x term." });
    expect(ok.guideAttempts![0]).toMatchObject({ correct: null, scored: false });
    const forged = { ...ok, guideAttempts: [{ ...ok.guideAttempts![0], correct: true }] };
    expect(() => validateGuideWorkspace(forged)).toThrow(/AI feedback stored as a mark/);
    const unlabeled = { ...ok, guideAttempts: [{ ...ok.guideAttempts![0], mark: "self" as const, part: "check" as const, correct: true }] };
    expect(() => validateGuideWorkspace(unlabeled)).toThrow(/self-marks must be labeled/);
  });

  it("records whether the steps were showing", () => {
    let { w, g, rev } = imported();
    const v = view(w, "Q1");
    w = saveProgress(w, g, (p) => ({ revealed: { ...p.revealed, [v.key]: 2 } }), T0);
    w = recordAttempt(w, g, rev, view(w, "Q1"), { part: "check", response: ["4"], correct: true, mark: "computed-key" });
    expect(w.guideAttempts![0].assisted).toBe(true);
  });
});

describe("backup and storage", () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });

  function studied() {
    let { w, g, rev } = imported();
    w = recordAttempt(w, g, rev, view(w, "Q1"), { part: "check", response: ["4"], correct: true, rule: "numeric-tolerance-v1", mark: "computed-key", now: T0 });
    w = saveProgress(w, g, (p) => ({ tryFirst: true, widgets: { [`${rev}/Q3`]: ["1", "54"] }, revealed: { [`${rev}/Q2`]: 1 } }), T0);
    w = savePolicy(w, { ...policyFor(w, g), aiHelp: "not-allowed", examWindows: [{ id: "f", label: "Final", start: T0 + 1e6, end: T0 + 2e6 }] }, T0);
    return w;
  }

  it("round-trips guides, attempts, widget state and policy through a v8 backup into an empty profile", async () => {
    const w = studied();
    const b = await exportBackup(w, async () => undefined);
    const restored = await readBackup(b.blob);
    expect(restored.version).toBe(8);
    const merged = merge(blank(), restored.workspace);
    for (const k of ["guides", "guideAttempts", "guideProgress", "coursePolicies"] as const) expect(merged[k]).toEqual(w[k]);
    expect(merged.sources).toEqual(w.sources);
    expect(() => merge(merged, restored.workspace)).toThrow(/overlap/);
  });

  it("refuses guide records under an older envelope and still restores old backups", async () => {
    const w = studied();
    const manifest = { format: "lumen-backup", version: 7, exported: "x", media: [], missing: [], workspace: w };
    const { validate } = await import("./storage");
    expect(() => validate(manifest, { version: 7 })).toThrow(/not a valid Lumen v7 backup/);
    expect(() => validate({ ...manifest, version: 8 }, { version: 8 })).not.toThrow();
    const v1 = await readBackup(new Blob([readFileSync("src/fixtures/old-v1-backup.json")]));
    const v2 = await readBackup(new Blob([readFileSync("src/fixtures/old-v2-backup.lumen.zip")]));
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(merge(blank(), v2.workspace).guides).toBeUndefined();
    // A library with no guide records keeps its older envelope.
    expect((await readBackup((await exportBackup(blank(), async () => undefined)).blob)).version).toBe(2);
  });

  it("stores guide records as separate IndexedDB records and reloads them", async () => {
    vi.resetModules();
    const db = await import("./db");
    const w = studied();
    await db.loadOrSeed(() => blank());
    await db.save(w);
    vi.resetModules();
    const again = await (await import("./db")).load();
    for (const k of ["guides", "guideAttempts", "guideProgress", "coursePolicies"] as const) expect(again![k]).toEqual(w[k]);
  });
});

describe("weak spots and settled sections (SG6)", () => {
  const attempt = (w: Workspace, id: string, correct: boolean | null, now: number, mark: "computed-key" | "ai-proposal" = "computed-key") => {
    const g = w.guides![0];
    return recordAttempt(w, g, g.current, view(w, id), { part: "check", response: ["x"], correct, mark, now });
  };
  const standing = (w: Workspace, id: string, rev?: string) => itemStanding(view(w, id), w.guideAttempts || [], rev ?? w.guides![0].current);

  it("is open with no attempts and missed after a miss", () => {
    let { w } = imported();
    expect(standing(w, "Q1")).toBe("open");
    w = attempt(w, "Q1", false, T0 + 1);
    expect(standing(w, "Q1")).toBe("missed");
    expect(sectionStanding(["missed", "open"])).toMatchObject({ missed: 1, open: 1, settled: false });
  });

  it("a correct return after a miss clears it and settles the section", () => {
    let { w } = imported();
    w = attempt(w, "Q1", false, T0 + 1);
    w = attempt(w, "Q1", true, T0 + 2);
    expect(standing(w, "Q1")).toBe("correct");
    expect(sectionStanding(["correct", "correct"])).toMatchObject({ counted: 2, settled: true });
    // a miss after a correct answer counts again
    w = attempt(w, "Q1", false, T0 + 3);
    expect(standing(w, "Q1")).toBe("missed");
  });

  it("ignores unscored attempts and proposals", () => {
    let { w } = imported();
    w = attempt(w, "Q1", false, T0 + 1);
    w = attempt(w, "Q1", null, T0 + 2, "ai-proposal");
    expect(standing(w, "Q1")).toBe("missed");
    w = { ...w, guideAttempts: w.guideAttempts!.map((a, i) => (i === 0 ? { ...a, scored: false } : a)) };
    expect(standing(w, "Q1")).toBe("open");
  });

  it("never counts disputed or collected items as misses", () => {
    let { w, g } = imported();
    // Q7 has two readings and none chosen: disputed. Q8 is collected.
    const stale = { ...attempt(w, "Q5", false, T0 + 1).guideAttempts![0], itemId: "Q7" };
    w = { ...w, guideAttempts: [stale, { ...stale, itemId: "Q8" }] };
    expect(standing(w, "Q7")).toBe("excluded");
    expect(standing(w, "Q8")).toBe("excluded");
    expect(sectionStanding(["excluded", "correct"])).toMatchObject({ counted: 1, missed: 0, settled: true });
    expect(sectionStanding(["excluded"])).toMatchObject({ counted: 0, settled: false });
    // a learner-collected item is excluded too
    w = attempt(w, "Q4", false, T0 + 2);
    w = savePolicy(w, { ...policyFor(w, g), collected: [`${g.id}/Q4`] }, T0 + 3);
    expect(standing(w, "Q4")).toBe("excluded");
  });

  it("looks only at the revision asked about", () => {
    let { w } = imported();
    w = attempt(w, "Q1", false, T0 + 1);
    expect(standing(w, "Q1", "some-other-revision")).toBe("open");
    w = attempt(w, "Q2", true, T0 + 2);
    const moved = { ...w, guideAttempts: w.guideAttempts!.map((a) => ({ ...a, revisionId: "old" })) };
    expect(standing(moved, "Q1")).toBe("open");
  });
});

describe("moving a guide between courses (GD1a)", () => {
  const course = (id: string, title: string) => ({ id, title, subject: "x", description: "", objectives: [] }) as unknown as Workspace["courses"][number];
  const base = () => {
    const w = blank();
    w.courses = [course("ca", "SYN 1000 A"), course("cb", "SYN 2000 B")];
    return w;
  };

  it("changes only the course; attempts and progress stay with the guide", () => {
    const first = importGuide(base(), example(), { now: T0, courseId: "ca" });
    let w = first.workspace;
    const g0 = w.guides![0];
    w = recordAttempt(w, g0, g0.current, itemView(g0, g0.current, q(currentRevisionOf(g0), "Q1"), policyFor(w, g0), progressFor(w, g0)), { part: "check", response: ["4"], correct: true, mark: "computed-key", now: T0 });
    expect(w.guideAttempts).toHaveLength(1);
    w = saveProgress(w, w.guides![0], () => ({ tryFirst: true }), T0);
    const moved = moveGuideToCourse(w, first.guideId, "cb", T0 + 1);
    expect(moved.guides![0].courseId).toBe("cb");
    expect(moved.guides![0].revisions).toBe(w.guides![0].revisions);
    expect(moved.guideAttempts).toBe(w.guideAttempts);
    expect(progressFor(moved, moved.guides![0]).tryFirst).toBe(true);
    expect(moved.guideAttempts![0].guideId).toBe(first.guideId);
    const none = moveGuideToCourse(moved, first.guideId, undefined, T0 + 2);
    expect("courseId" in none.guides![0]).toBe(false);
  });

  it("ignores a no-op, an unknown guide and an unknown course", () => {
    const w = importGuide(base(), example(), { now: T0, courseId: "ca" }).workspace;
    expect(moveGuideToCourse(w, "sheet-id-that-is-not-here", "cb")).toBe(w);
    expect(moveGuideToCourse(w, w.guides![0].id, "ca")).toBe(w);
    expect(moveGuideToCourse(w, w.guides![0].id, "nope")).toBe(w);
  });

  it("carries collected-work marks with the guide, so graded work stays unsolvable", () => {
    let w = importGuide(base(), example(), { now: T0, courseId: "ca" }).workspace;
    const g = w.guides![0];
    const pol = policyFor(w, g);
    w = savePolicy(w, { ...pol, collected: [`${g.id}/Q1`, "other-guide/Q9"] }, T0);
    const moved = moveGuideToCourse(w, g.id, "cb", T0 + 1);
    expect(policyFor(moved, moved.guides![0]).collected).toEqual([`${g.id}/Q1`]);
    expect(policyFor(moved, { id: "x", courseId: "ca" }  as never).collected).toEqual(["other-guide/Q9"]);
    expect(view(moved, "Q1").status).toBe("collected");
    const loose = moveGuideToCourse(moved, g.id, undefined, T0 + 2);
    expect(view(loose, "Q1").status).toBe("collected");
  });

  it("follows the new course's exam window and refuses to move a locked guide", () => {
    let w = importGuide(base(), example(), { now: T0, courseId: "ca" }).workspace;
    const g = w.guides![0];
    w = savePolicy(w, { ...policyFor(w, { id: "x", courseId: "cb" } as never), examWindows: [{ id: "f", start: T0 - 1000, end: T0 + 1000, label: "Final" }] }, T0);
    const moved = moveGuideToCourse(w, g.id, "cb", T0);
    expect(guideLock(moved, moved.guides![0], T0)?.label).toBe("Final");
    expect(moveGuideToCourse(moved, g.id, "ca", T0)).toBe(moved);
    expect(moveGuideToCourse(moved, g.id, "ca", T0 + 5000).guides![0].courseId).toBe("ca");
  });
});

describe("import message (GD1a)", () => {
  const w0 = () => {
    const w = blank();
    w.courses = [{ id: "ca", title: "SYN 1000 A" }, { id: "cb", title: "SYN 2000 B" }] as never;
    return w;
  };
  it("says nothing was added only when the guide is already where it was asked to go", () => {
    const w = w0();
    const first = importGuide(w, example(), { now: T0, courseId: "ca" });
    const same = importGuide(first.workspace, example(), { now: T0 + 1, courseId: "ca" });
    expect(guideImportMessage(first.workspace, same, "T", "ca")).toContain("Nothing was added.");
    const other = importGuide(first.workspace, example(), { now: T0 + 1, courseId: "cb" });
    const msg = guideImportMessage(first.workspace, other, "T", "cb");
    expect(other.workspace.guides![0].courseId).toBe("ca");
    expect(msg).not.toContain("Nothing was added");
    expect(msg).toContain('"SYN 1000 A"');
    expect(msg).toContain('"SYN 2000 B"');
    expect(msg).toContain("Course control");
    const none = guideImportMessage(first.workspace, other, "T", undefined);
    expect(none).toContain("to no course");
  });
  it("names a loose guide and still reports added", () => {
    const first = importGuide(w0(), example(), { now: T0 });
    const again = importGuide(first.workspace, example(), { now: T0 + 1, courseId: "ca" });
    expect(guideImportMessage(first.workspace, again, "T", "ca")).toContain("stays in no course");
    expect(guideImportMessage(first.workspace, first, "T")).toBe('Imported "T".');
  });
});
