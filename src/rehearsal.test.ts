import { describe, expect, it } from "vitest";
import { answerRun, blankFor, checkPractice, markTestRubric, newItem, ruleFor, rubricPending, saveCollection, startRun, submitRun, type ChoiceItem, type ItemStatus } from "./assessment";
import { buildMock, runLines } from "./emt";
import { UNKNOWN, newExamProfile, type ExamPart, type ExamProfile } from "./exam-profile";
import { emtPreset } from "./exam-profile-emt";
import { blank, type Workspace } from "./model";
import { buildRehearsal, seededRng } from "./rehearsal";

const T0 = Date.UTC(2026, 11, 4, 12);
const from = "Synthetic syllabus";
const known = <T,>(value: T) => ({ value, from });
const src = (id = "s") => ({ id, revision: "r1", title: "Synthetic " + id, excerpt: "SYNTHETIC passage." });

let n = 0;
function item(over: Partial<ChoiceItem> = {}, sourceId = "s"): ChoiceItem {
  n++;
  return {
    ...newItem(src(sourceId)),
    id: "q" + n,
    prompt: `SYNTHETIC stem ${n}?`,
    options: ["a", "b", "c", "d"].map((id) => ({ id, text: id + n, rationale: "synthetic" })),
    key: ["b"],
    explanation: "synthetic",
    ...over,
  };
}
const multi = (over: Partial<ChoiceItem> = {}, sourceId = "s") =>
  item({ format: "multiple-response", rule: ruleFor("multiple-response"), key: ["a", "b"], ...over }, sourceId);

function part(id: string, format: ExamPart["format"], count: ExamPart["count"], points: ExamPart["points"] = UNKNOWN): ExamPart {
  return { id, label: id, format, count, points };
}
function profile(parts: ExamPart[], courseId?: string): ExamProfile {
  return { ...newExamProfile("Synthetic final", courseId, T0, "p1"), parts };
}
function base(): Workspace {
  const w = blank();
  w.sources = ["s", "s-mine", "s-other"].map((id) => ({
    id, title: "Synthetic " + id, location: "synthetic", author: "fixture", kind: "text" as const, current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC passage.", original: "x", name: id + ".txt", modified: 1, created: 1 }],
  }));
  return w;
}
function withItems(items: ChoiceItem[], extra: (w: Workspace) => void = () => {}, id = "c1", start = base()) {
  let w = start;
  w = saveCollection(w, { id, title: "Synthetic bank", items, updated: 1 });
  extra(w);
  return w;
}
// Validation refuses non-runnable states a stored bank could still carry, so set them after saving.
const setStatus = (w: Workspace, qid: string, status: ItemStatus) => {
  for (const c of w.questionCollections!) for (const q of c.items) if (q.id === qid) q.meta = { ...q.meta, status };
};
function answered(w: Workspace, q: ChoiceItem, right: boolean) {
  const c = w.questionCollections!.find((x) => x.items.some((i) => i.id === q.id))!;
  let next = startRun(w, c, "practice", [q]);
  const run = next.assessmentRuns!.at(-1)!.id;
  next = answerRun(next, run, q.id, right ? q.key : ["d"]);
  return checkPractice(next, run, q.id);
}
const ids = (r: ReturnType<typeof buildRehearsal>) => r.built.items.map((p) => p.q.id);
const single = (count: number) => part("mc", known("single-choice"), known(count));

describe("rehearsal builder (XR2)", () => {
  it("never draws draft, disputed or retired items", () => {
    const qs = Array.from({ length: 5 }, () => item());
    const w = withItems(qs);
    setStatus(w, qs[0].id, "draft");
    setStatus(w, qs[1].id, "disputed");
    setStatus(w, qs[2].id, "retired");
    const r = buildRehearsal(w, profile([single(5)]), { seed: 1, now: T0 });
    expect(ids(r).sort()).toEqual([qs[3].id, qs[4].id].sort());
    expect(r.parts[0]).toMatchObject({ wanted: 5, drawn: 2 });
  });

  it("excludes items linked to a collected guide item, and applies when the link appears", () => {
    const qs = Array.from({ length: 4 }, () => item());
    const w = withItems(qs);
    const link = (q: ChoiceItem, itemId: string) => { q.meta = { ...q.meta, guideRef: { guideId: "g1", itemId } } as never; };
    // No link anywhere yet: nothing is excluded.
    expect(ids(buildRehearsal(w, profile([single(4)]), { seed: 1 })).length).toBe(4);
    link(w.questionCollections![0].items[0], "i1");
    link(w.questionCollections![0].items[1], "i2");
    link(w.questionCollections![0].items[2], "i3");
    w.coursePolicies = [{ id: "guide:g1", aiHelp: "unset", collected: ["g1/i1"], examWindows: [], updated: 0 }];
    w.guides = [{
      id: "g1", title: "G", revisions: [{ id: "r1", imported: 0, sheet: { questions: [{ id: "i2", collected: true }, { id: "i3" }] } as never }],
      current: "r1", created: 0, updated: 0,
    }];
    const got = ids(buildRehearsal(w, profile([single(4)]), { seed: 1 })).sort();
    expect(got).toEqual([qs[2].id, qs[3].id].sort());
  });

  it("skips unknown-format, unknown-count and other-format parts with a reason and never fills them", () => {
    const w = withItems(Array.from({ length: 10 }, () => item()));
    const p = profile([
      part("a", UNKNOWN, known(3), known(5)),
      part("b", known("single-choice"), UNKNOWN, known(5)),
      part("c", known("other"), known(1), known(20)),
      single(2),
    ]);
    const r = buildRehearsal(w, p, { seed: 3 });
    expect(r.built.items).toHaveLength(2);
    expect(r.parts[0]).toMatchObject({ partId: "a", wanted: 3, drawn: 0, skipped: "Format unknown" });
    expect(r.parts[1]).toMatchObject({ partId: "b", wanted: "unknown", drawn: 0, skipped: "Count unknown" });
    expect(r.parts[2]).toMatchObject({ partId: "c", drawn: 0, skipped: "Other formats are not run by the choice runner" });
    expect(r.parts[3].skipped).toBeUndefined();
    expect(r.notes.join("\n")).toContain("Format unknown");
  });

  it("prefers unseen, then previously missed, then seen-correct items", () => {
    const qs = Array.from({ length: 6 }, () => item());
    let w = withItems(qs);
    w = answered(w, qs[0], true);
    w = answered(w, qs[1], false);
    w = answered(w, qs[2], true);
    w = answered(w, qs[3], false);
    // unseen: qs[4], qs[5]; missed: qs[1], qs[3]; seen correct: qs[0], qs[2]
    for (const seed of [1, 2, 3]) {
      const two = new Set(ids(buildRehearsal(w, profile([single(2)]), { seed, now: T0 + 1e6 })));
      expect(two).toEqual(new Set([qs[4].id, qs[5].id]));
      const four = new Set(ids(buildRehearsal(w, profile([single(4)]), { seed, now: T0 + 1e6 })));
      expect(four).toEqual(new Set([qs[4].id, qs[5].id, qs[1].id, qs[3].id]));
    }
  });

  it("draws no item twice across parts and respects each part's format", () => {
    const w = withItems([...Array.from({ length: 5 }, () => item()), ...Array.from({ length: 5 }, () => multi())]);
    const r = buildRehearsal(w, profile([
      part("s", known("single-choice"), known(3)),
      part("m", known("multiple-response"), known(3)),
      part("x", known("mixed-choice"), known(10)),
    ]), { seed: 9 });
    const all = ids(r);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(10);
    expect(r.parts.map((p) => p.drawn)).toEqual([3, 3, 4]);
    const byId = new Map(r.built.items.map((p) => [p.q.id, p.q.format]));
    expect(r.parts[0].drawn + r.parts[1].drawn).toBe(6);
    expect([...byId.values()].filter((f) => f === "single-choice")).toHaveLength(5);
  });

  it("single-choice parts never take multi-key items", () => {
    const w = withItems([multi(), multi(), item()]);
    const r = buildRehearsal(w, profile([single(3)]), { seed: 1 });
    expect(r.built.items.map((p) => p.q.format)).toEqual(["single-choice"]);
  });

  it("notes a shortfall and keeps the stated points", () => {
    const w = withItems(Array.from({ length: 12 }, () => item()));
    const r = buildRehearsal(w, profile([part("mc", known("single-choice"), known(40), known(80))]), { seed: 1 });
    expect(r.parts[0]).toMatchObject({ wanted: 40, drawn: 12, points: 80 });
    expect(r.notes).toContain("mc: 12 of 40 available");
    expect(r.built.short).toBe(28);
  });

  it("records points so known part points sum to the profile's known total", () => {
    const w = withItems(Array.from({ length: 6 }, () => item()));
    const p = profile([
      part("a", known("single-choice"), known(2), known(10)),
      part("b", known("single-choice"), known(2), known(15)),
      part("c", known("essay"), known(1), known(25)),
      part("d", known("single-choice"), known(2), UNKNOWN),
    ]);
    const r = buildRehearsal(w, p, { seed: 1 });
    const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
    expect(sum(r.parts.map((x) => x.points))).toBe(50);
    expect(sum(r.parts.map((x) => x.points))).toBe(sum(p.parts.map((x) => ("value" in x.points ? x.points.value : 0))));
    expect(r.parts[3].points).toBeUndefined();
  });

  it("scopes to the profile's course, and draws from everything with no course", () => {
    const mine = Array.from({ length: 3 }, () => item({}, "s-mine"));
    const other = Array.from({ length: 3 }, () => item({}, "s-other"));
    let w = withItems(mine, () => {}, "c-mine");
    w = saveCollection(w, { id: "c-other", title: "Other bank", items: other, updated: 1 });
    w.courses = [{
      id: "course-1", title: "Mine", subject: "x", description: "",
      objectives: [{ id: "o1", title: "O", sourceId: "s-mine", setId: "", activity: "read" as never, introduced: false, studied: false }],
    }];
    const scoped = buildRehearsal(w, profile([single(6)], "course-1"), { seed: 1 });
    expect(ids(scoped).sort()).toEqual(mine.map((q) => q.id).sort());
    expect(ids(buildRehearsal(w, profile([single(6)]), { seed: 1 }))).toHaveLength(6);
    const gone = buildRehearsal(w, profile([single(6)], "course-missing"), { seed: 1 });
    expect(gone.built.items).toHaveLength(0);
  });

  it("is deterministic for a seed and varies across seeds", () => {
    const w = withItems(Array.from({ length: 30 }, () => item()));
    const p = profile([single(8)]);
    const a = ids(buildRehearsal(w, p, { seed: 5, now: T0 }));
    expect(ids(buildRehearsal(w, p, { seed: 5, now: T0 }))).toEqual(a);
    expect(ids(buildRehearsal(w, p, { seed: 6, now: T0 }))).not.toEqual(a);
  });

  it("delegates the EMT preset to buildMock unchanged", () => {
    const bank = Array.from({ length: 30 }, (_, i) => item({
      meta: { nremtDomain: (["scene-size-up", "primary-assessment", "secondary-assessment", "treatment-transport", "operations"] as const)[i % 5], target: "nremt", jurisdiction: "national", status: "reviewed" },
    }));
    const w = withItems(bank);
    const r = buildRehearsal(w, emtPreset(T0), { seed: 11 });
    const mock = buildMock(w, 120, seededRng(11));
    expect(r.built).toEqual(mock);
    expect(r.built.items.length).toBeGreaterThan(0);
    expect(r.parts[0]).toMatchObject({ partId: "cognitive", wanted: 120, drawn: mock.items.length });
  });
});

describe("rehearsal with filed collections", () => {
  it("draws questions from a collection filed into the profile's course", async () => {
    const { fileCollections } = await import("./collection-filing");
    let w = withItems([item(), item()], () => {}, "loose");
    w = { ...w, courses: [...w.courses, { id: "course-f", title: "Filed course", subject: "F", description: "", objectives: [] } as never] };
    const p = profile([single(2)], "course-f");
    expect(buildRehearsal(w, p, { seed: 1 }).built.items).toHaveLength(0);
    const filed = fileCollections(w, ["loose"], "course-f");
    expect(buildRehearsal(filed, p, { seed: 1 }).built.items).toHaveLength(2);
  });
});

describe("short-answer parts (XR3 self-marking)", () => {
  const written = (sourceId = "s"): ChoiceItem => {
    n++;
    return {
      ...blankFor("short-answer", src(sourceId)), id: "w" + n, prompt: `SYNTHETIC explain ${n}.`,
      options: [{ id: "pt", text: "Names the synthetic point.", rationale: "" }], key: ["pt"], explanation: "SYNTHETIC model answer.",
    };
  };

  it("draws only short answers for a short-answer part, and choice parts never take them", () => {
    const ws = [written(), written()];
    const w = withItems([...ws, item(), item()]);
    const r = buildRehearsal(w, profile([part("sa", known("short-answer"), known(2)), part("mc", known("mixed-choice"), known(5))]), { seed: 1, now: T0 });
    expect(r.parts[0]).toMatchObject({ partId: "sa", wanted: 2, drawn: 2 });
    expect(r.parts[0].skipped).toBeUndefined();
    expect(r.parts[1]).toMatchObject({ drawn: 2 });
    expect(r.built.profile.parts![0].items.sort()).toEqual(ws.map((q) => q.id).sort());
  });

  it("leaves a submitted short answer awaiting the learner's rubric mark", () => {
    const q = written();
    let w = withItems([q]);
    const plan = buildRehearsal(w, profile([part("sa", known("short-answer"), known(1))]), { seed: 1, now: T0 });
    w = startRun(w, w.questionCollections![0], "test", plan.built.items.map((p) => p.q), 0, T0, { profile: plan.built.profile });
    const id = w.assessmentRuns!.at(-1)!.id;
    w = answerRun(w, id, q.id, ["SYNTHETIC my answer"]);
    w = submitRun(w, id, T0 + 10);
    const run = w.assessmentRuns!.at(-1)!;
    expect(rubricPending(run, run.items[0], false)).toBe(true);
    w = markTestRubric(w, id, q.id, ["pt"], T0 + 20);
    expect(w.questionAttempts!.some((a) => a.runId === id && a.snapshot.id === q.id && a.correct)).toBe(true);
  });

  it("runs essay and translation parts from short-answer questions, never reusing one", () => {
    const ws = [written(), written(), written()];
    const w = withItems([...ws, item()]);
    const r = buildRehearsal(w, profile([part("e", known("essay"), known(1)), part("t", known("translation"), known(2))]), { seed: 1, now: T0 });
    expect(r.parts.map((p) => p.skipped)).toEqual([undefined, undefined]);
    expect(r.parts.map((p) => p.drawn)).toEqual([1, 2]);
    expect(ids(r).sort()).toEqual(ws.map((q) => q.id).sort());
    expect(new Set(ids(r)).size).toBe(3);
    expect(r.built.profile.parts!.map((p) => p.id)).toEqual(["e", "t"]);
    expect(r.built.short).toBe(0);
  });

  it("names a shortfall when too few written questions exist, and still needs a known count", () => {
    const w = withItems([written(), item()]);
    const r = buildRehearsal(w, profile([part("e", known("essay"), known(3)), part("t", known("translation"), UNKNOWN)]), { seed: 1, now: T0 });
    expect(r.parts[0]).toMatchObject({ wanted: 3, drawn: 1 });
    expect(r.notes).toContain("e: 1 of 3 available");
    expect(r.built.short).toBe(2);
    expect(r.parts[1].skipped).toBe("Count unknown");
  });

  it("marks essay questions after submit and counts them as awaiting mark until then", () => {
    const q = written();
    let w = withItems([q]);
    const plan = buildRehearsal(w, profile([part("e", known("essay"), known(1))]), { seed: 1, now: T0 });
    w = startRun(w, w.questionCollections![0], "test", plan.built.items.map((p) => p.q), 0, T0, { profile: plan.built.profile });
    const id = w.assessmentRuns!.at(-1)!.id;
    w = submitRun(answerRun(w, id, q.id, ["SYNTHETIC my essay"]), id, T0 + 10);
    const awaiting = (x: Workspace) => runLines(x, x.assessmentRuns!.at(-1)!).filter((l) => l.pending).length;
    expect(awaiting(w)).toBe(1);
    w = markTestRubric(w, id, q.id, ["pt"], T0 + 20);
    expect(awaiting(w)).toBe(0);
  });

  it("leaves a profile without essay or translation parts unchanged", () => {
    const w = withItems([written(), item(), item()]);
    const r = buildRehearsal(w, profile([part("mc", known("single-choice"), known(2))]), { seed: 1, now: T0 });
    expect(r.parts[0]).toMatchObject({ drawn: 2 });
    expect(r.built.items.every((p) => p.q.format === "single-choice")).toBe(true);
    const other = buildRehearsal(w, profile([part("o", known("other"), known(1))]), { seed: 1, now: T0 });
    expect(other.parts[0].skipped).toBe("Other formats are not run by the choice runner");
  });
});
