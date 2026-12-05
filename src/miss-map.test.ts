import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newItem, type AssessmentRun, type ChoiceAttempt, type ChoiceItem, validateMeta } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { draftQuestionFromGuideItem } from "./guide-question";
import { importGuide } from "./guide";
import { guideBlockHref, missMap } from "./miss-map";
import { blank, type Workspace } from "./model";
import { merge } from "./storage";
import type { StudySheet } from "./study-sheet";
import { buildZip } from "./zip";

const noMedia = async () => undefined;
const sheet = (): StudySheet => JSON.parse(readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"));
const src = { id: "s", revision: "r", title: "t", excerpt: "body" };

function setup(courseId?: string) {
  const r = importGuide(blank(), sheet(), { now: 1 });
  const guide = { ...r.workspace.guides![0], courseId };
  return { w: { ...r.workspace, guides: [guide] } as Workspace, guide };
}
const item = (idv: string, guideRef?: ChoiceItem["meta"] extends infer M ? any : never): ChoiceItem =>
  ({ ...newItem(src), id: idv, prompt: `<b>Prompt</b> ${idv}`, key: ["a"], ...(guideRef ? { meta: { guideRef } } : {}) });
function withRun(w: Workspace, items: ChoiceItem[], correct: string[], submitted: number | null = 5): Workspace {
  const attempts: ChoiceAttempt[] = items.map((q) => ({
    id: "a-" + q.id, runId: "run", collectionId: "c", snapshot: q, response: ["a"],
    correct: correct.includes(q.id), time: 2, assistance: "none", eventIds: [],
  }));
  const run = { id: "run", collectionId: "c", title: "T", mode: "test", items, responses: {}, events: [], started: 1, ...(submitted === null ? {} : { submitted }), attemptIds: attempts.map((a) => a.id) } as AssessmentRun;
  return { ...w, assessmentRuns: [run], questionAttempts: attempts };
}

describe("miss map (XR4)", () => {
  it("groups misses by guide and section, unlinked last, and ignores correct items", () => {
    const { w, guide } = setup("course-1");
    const rev = guide.current;
    const items = [
      item("m1", { guideId: guide.id, revisionId: rev, itemId: "Q1" }),
      item("m2", { guideId: guide.id, revisionId: rev, itemId: "Q2" }),
      item("m3", { guideId: guide.id, revisionId: rev, itemId: "Q3" }),
      item("ok", { guideId: guide.id, revisionId: rev, itemId: "Q4" }),
      item("loose"),
    ];
    const map = missMap(withRun(w, items, ["ok"]), withRun(w, items, ["ok"]).assessmentRuns![0]);
    expect(map.total).toBe(4);
    expect(map.groups).toHaveLength(1);
    expect(map.groups[0].sections.map((s) => [s.label, s.entries.length])).toEqual([
      ["Remainders without the big number", 2],
      ["The Euclidean algorithm", 1],
    ]);
    expect(map.unlinked.map((e) => e.itemId)).toEqual(["loose"]);
    expect(map.unlinked[0].href).toBeUndefined();
    expect(map.groups[0].sections[0].entries[0].prompt).toBe("Prompt m1");
  });

  it("names the rehearsal part of each miss when the run records parts", () => {
    const { w, guide } = setup("course-1");
    const items = [item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" }), item("loose"), item("ok")];
    const base = withRun(w, items, ["ok"]);
    const run = { ...base.assessmentRuns![0], profile: { kind: "custom", scored: false, reviewedFallbacks: 0,
      parts: [{ id: "a", label: "Part A", items: ["m1", "ok"] }, { id: "b", label: "Part B", items: ["loose"] }] } } as AssessmentRun;
    const map = missMap({ ...base, assessmentRuns: [run] }, run);
    expect(map.groups[0].sections[0].entries[0].part).toBe("Part A");
    expect(map.unlinked[0].part).toBe("Part B");
    expect(missMap(base, base.assessmentRuns![0]).unlinked[0].part).toBeUndefined();
  });

  it("builds course and loose-guide links to the block", () => {
    expect(guideBlockHref("c1", "g1", "Q2")).toBe("#page=courses&course=c1&guide=g1&block=Q2");
    expect(guideBlockHref(undefined, "g1", "Q2")).toBe("#page=guides&guide=g1&block=Q2");
    const { w, guide } = setup();
    const items = [item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" })];
    const x = withRun(w, items, []);
    expect(missMap(x, x.assessmentRuns![0]).groups[0].sections[0].entries[0].href).toBe(`#page=guides&guide=${guide.id}&block=Q1`);
  });

  it("names the revision used and flags a newer revision or a missing block", () => {
    const { w, guide } = setup("c1");
    const newer = { ...sheet(), questions: sheet().questions.filter((q) => q.id !== "Q1") };
    const r2 = importGuide(w, newer, { now: 2 }).workspace;
    const g2 = r2.guides![0];
    expect(g2.revisions).toHaveLength(2);
    const items = [
      item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" }),
      item("m2", { guideId: guide.id, revisionId: "gone", itemId: "Q2" }),
    ];
    const x = withRun({ ...r2, guides: [{ ...g2, courseId: "c1" }] }, items, []);
    const [a, b] = x.assessmentRuns![0].items.length ? missMap(x, x.assessmentRuns![0]).groups[0].sections.flatMap((s) => s.entries) : [];
    expect(a.revisionUsed).toBe("revision 1");
    expect(a.newerRevision).toBe(true);
    expect(a.inRevisionUsed).toBe(true);
    expect(a.href).toBe(`#page=courses&course=c1&guide=${guide.id}&block=Q1`);
    expect(b.revisionUsed).toBe("a revision no longer kept");
    expect(missMap(x, x.assessmentRuns![0]).groups[0].sections.map((s) => s.label)).toContain("Unknown section");
  });

  it("handles a deleted guide and an unsubmitted run", () => {
    const { w } = setup();
    const x = withRun({ ...w, guides: [] }, [item("m1", { guideId: "zz", revisionId: "r", itemId: "Q1" })], []);
    const g = missMap(x, x.assessmentRuns![0]).groups[0];
    expect(g.gone).toBe(true);
    expect(g.sections[0].entries[0].href).toBeUndefined();
    const open = withRun(w, [item("m1")], [], null);
    expect(missMap(open, open.assessmentRuns![0]).total).toBe(0);
  });
});

describe("guideRef metadata", () => {
  const ok = { guideId: "g", revisionId: "r", itemId: "Q1" };
  it("accepts the strict shape only", () => {
    expect(validateMeta({ guideRef: ok }).guideRef).toEqual(ok);
    for (const bad of [{ ...ok, extra: 1 }, { guideId: "g", revisionId: "r" }, { ...ok, itemId: "" }, { ...ok, guideId: 3 }, "g", null])
      expect(() => validateMeta({ guideRef: bad as any })).toThrow();
  });
});

describe("guideRef writer and backup envelope", () => {
  function drafted() {
    const { w, guide } = setup("c1");
    return { w: draftQuestionFromGuideItem(w, guide, "Q2", 9), guide };
  }
  it("drafts a question pinned to the current revision and refuses collected or missing items", () => {
    const { w, guide } = drafted();
    const body = JSON.parse(w.questionDrafts![0].body);
    expect(body.items[0].meta).toEqual({ status: "draft", guideRef: { guideId: guide.id, revisionId: guide.current, itemId: "Q2" } });
    expect(() => draftQuestionFromGuideItem(w, guide, "nope")).toThrow(/not in the current revision/);
  });

  it("round-trips at envelope 10", async () => {
    const { w } = drafted();
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(10);
    const restored = merge(blank(), back.workspace);
    expect(JSON.parse(restored.questionDrafts![0].body).items[0].meta.guideRef.itemId).toBe("Q2");
  });

  it("refuses guideRef in an older envelope and keeps older envelopes without it", async () => {
    const { w } = drafted();
    for (const version of [8, 9]) {
      const zip = await buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace: w })], { type: "application/json" }) }]);
      await expect(readBackup(zip)).rejects.toThrow(new RegExp(`not a valid Lumen v${version} backup`));
    }
    const { w: plain } = setup("c1");
    expect((await readBackup((await exportBackup(plain, noMedia)).blob)).version).toBe(8);
  });

  it("round-trips a run item carrying guideRef at envelope 10", async () => {
    const base = setup("c1");
    const { guide } = base;
    const w = { ...base.w, sources: [{ id: "s", title: "S", location: "", author: "", kind: "text", current: "r", missing: false, revisions: [{ id: "r", text: "body", original: "body", name: "s.txt", created: 1, modified: 1 }] }] } as unknown as Workspace;
    const q = { ...item("m1", { guideId: guide.id, revisionId: guide.current, itemId: "Q1" }), explanation: "", hints: [], options: [{ id: "a", text: "One", rationale: "Because" }, { id: "b", text: "Two", rationale: "No" }] };
    const x = { ...w, questionCollections: [{ id: "c", title: "C", items: [q], updated: 1 }] };
    const back = await readBackup((await exportBackup(x, noMedia)).blob);
    expect(back.version).toBe(10);
    expect(back.workspace.questionCollections![0].items[0].meta?.guideRef?.itemId).toBe("Q1");
  });
});

describe("guideRef envelope detection", () => {
  it("reads metadata, not text, so a prompt mentioning guideRef changes nothing", async () => {
    const { usesGuideRef } = await import("./assessment");
    const prompt = 'SYNTHETIC prompt that quotes {"guideRef":{"guideId":"g"}} as text';
    const item = { id: "q", prompt, meta: {} };
    expect(usesGuideRef({ questionCollections: [{ items: [item] }] })).toBe(false);
    expect(usesGuideRef({ questionDrafts: [{ body: JSON.stringify({ items: [item] }) }] })).toBe(false);
    expect(usesGuideRef({ questionDrafts: [{ body: "not json" }] })).toBe(false);
    const linked = { ...item, meta: { guideRef: { guideId: "g", revisionId: "r", itemId: "Q1" } } };
    expect(usesGuideRef({ questionCollections: [{ items: [linked] }] })).toBe(true);
    expect(usesGuideRef({ questionDrafts: [{ body: JSON.stringify({ items: [linked] }) }] })).toBe(true);
    expect(usesGuideRef({ assessmentRuns: [{ items: [linked] }] })).toBe(true);
    expect(usesGuideRef({ questionAttempts: [{ snapshot: linked }] })).toBe(true);
  });
});
