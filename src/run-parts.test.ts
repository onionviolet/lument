import { describe, expect, it } from "vitest";
import { newItem, partOfItem, ruleFor, saveCollection, startRun, usesRunParts, validateAssessmentWorkspace, type AssessmentRun, type ChoiceItem } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { newExamProfile, type ExamProfile } from "./exam-profile";
import { blank, type Workspace } from "./model";
import { buildRehearsal } from "./rehearsal";
import { merge } from "./storage";
import { buildZip } from "./zip";

const T0 = Date.UTC(2026, 11, 4, 12);
const noMedia = async () => undefined;
const known = <T,>(value: T) => ({ value, from: "Synthetic syllabus" });
const src = { id: "s", revision: "r1", title: "Synthetic s", excerpt: "SYNTHETIC passage." };

let n = 0;
function item(multi = false): ChoiceItem {
  n++;
  return {
    ...newItem(src), id: "q" + n, prompt: `SYNTHETIC stem ${n}?`,
    options: ["a", "b", "c", "d"].map((id) => ({ id, text: id + n, rationale: "synthetic" })),
    key: multi ? ["a", "b"] : ["b"], explanation: "synthetic",
    ...(multi ? { format: "multiple-response" as const, rule: ruleFor("multiple-response") } : {}),
  };
}
function ws(): Workspace {
  const w = blank();
  w.sources = [{ id: "s", title: "Synthetic s", location: "synthetic", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC passage.", original: "x", name: "s.txt", modified: 1, created: 1 }] }];
  return saveCollection(w, { id: "c1", title: "Synthetic bank", items: [item(), item(), item(), item(true), item(true)], updated: 1 });
}
const profile = (): ExamProfile => ({
  ...newExamProfile("Synthetic final", undefined, T0, "p1"),
  parts: [
    { id: "mc", label: "Part A", format: known("single-choice"), count: known(2), points: known(20) },
    { id: "mr", label: "Part B", format: known("multiple-response"), count: known(2), points: known(30) },
  ],
});
// Start the rehearsal as a run, the way Practice launches it.
function rehearsed(): { w: Workspace; run: AssessmentRun } {
  const w = ws();
  const plan = buildRehearsal(w, profile(), { seed: 3, now: T0 });
  const c = w.questionCollections![0];
  const next = startRun(w, c, "test", plan.built.items.map((p) => p.q), 0, T0, { profile: plan.built.profile });
  return { w: next, run: next.assessmentRuns!.at(-1)! };
}
const manifest = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("rehearsal run parts (XR3, XR4)", () => {
  it("records each drawn question's part in run order of parts", () => {
    const plan = buildRehearsal(ws(), profile(), { seed: 3, now: T0 });
    const parts = plan.built.profile.parts!;
    expect(parts.map((p) => [p.id, p.label, p.items.length])).toEqual([["mc", "Part A", 2], ["mr", "Part B", 2]]);
    expect(parts.flatMap((p) => p.items).sort()).toEqual(plan.built.items.map((p) => p.q.id).sort());
  });

  it("records no parts when nothing is drawn", () => {
    const plan = buildRehearsal(blank(), profile(), { seed: 3, now: T0 });
    expect(plan.built.profile.parts).toBeUndefined();
  });

  it("keeps parts on the started run and finds an item's part", () => {
    const { w, run } = rehearsed();
    expect(run.profile?.parts?.length).toBe(2);
    const first = run.profile!.parts![1].items[0];
    expect(partOfItem(run, first)?.label).toBe("Part B");
    expect(partOfItem(run, "nope")).toBeUndefined();
    expect(() => validateAssessmentWorkspace(w)).not.toThrow();
  });

  it("refuses malformed parts", () => {
    const { w, run } = rehearsed();
    const withParts = (parts: unknown) => ({ ...w, assessmentRuns: [{ ...run, profile: { ...run.profile!, parts } }] }) as Workspace;
    const [a, b] = run.profile!.parts!;
    for (const bad of [
      [],
      [a, { ...b, id: a.id }],
      [a, { ...b, items: [...b.items, a.items[0]] }],
      [{ ...a, items: ["not-in-run"] }],
      [{ ...a, extra: 1 }],
      [{ ...a, label: 3 }],
      "parts",
    ]) expect(() => validateAssessmentWorkspace(withParts(bad))).toThrow();
  });

  it("round-trips parts at envelope 10 and refuses them under older envelopes", async () => {
    const { w } = rehearsed();
    expect(usesRunParts(w)).toBe(true);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(10);
    expect(merge(blank(), back.workspace).assessmentRuns!.at(-1)!.profile?.parts).toEqual(w.assessmentRuns!.at(-1)!.profile?.parts);
    for (const version of [8, 9]) await expect(readBackup(await manifest(version, w))).rejects.toThrow(/not a valid Lumen/);
  });

  it("keeps the older envelope for runs without parts", async () => {
    const w = ws();
    const plain = startRun(w, w.questionCollections![0], "practice", w.questionCollections![0].items.slice(0, 2));
    expect(usesRunParts(plain)).toBe(false);
    const back = await readBackup((await exportBackup(plain, noMedia)).blob);
    expect(back.version).toBeLessThan(10);
    await expect(readBackup(await manifest(9, plain))).resolves.toMatchObject({ version: 9 });
  });
});
