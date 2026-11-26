import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { blank } from "./model";
import { answerRun, HIGHLIGHT_MAX, MARK_OFFSETS_MAX, MARK_STEM_MAX, newItem, questionReview, saveCollection, setRunNote, startRun, submitRun, validateAssessmentWorkspace } from "./assessment";
import { exportBackup, needsMarkOffsetModel, needsUnderlineModel, readBackup } from "./backup";
import { validate } from "./storage";
import { readZip } from "./zip";

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
function fixture(mode: "practice" | "test" = "practice") {
  let w = blank();
  const text = "Synthetic markable source. First passage. Second passage.";
  const source = { id: "source", revision: "r1", title: "Synthetic passage", excerpt: text };
  w.sources = [{ id: source.id, title: source.title, author: "fixture", location: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", name: "fixture.txt", text, original: text, created: 1, modified: 1 }] }];
  const q = { ...newItem(source), id: "first", prompt: "First passage then First passage", options: [{ id: "a", text: "Yes", rationale: "Fixture" }, { id: "b", text: "No", rationale: "Fixture" }], key: ["a"] };
  const c = { id: "collection", title: "Synthetic marks", items: [q, { ...q, id: "second" }], updated: 1 };
  w = startRun(saveCollection(w, c), c, mode, c.items, 0, 100);
  return { w, run: w.assessmentRuns![0], c };
}

it("keeps earlier highlight exports unchanged and uses v7 only while underline data is present", async () => {
  let { w, run } = fixture();
  expect(run).not.toHaveProperty("underlines");
  expect(needsUnderlineModel(w)).toBe(false);
  w = setRunNote(w, run.id, "first", { note: "Old note", highlights: ["First passage"] });
  const original = structuredClone(w);
  expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).version).toBe(3);
  w = setRunNote(w, run.id, "first", { underlines: ["First passage"] });
  w = setRunNote(w, run.id, "second", { underlines: ["Second passage"] });
  const exported = await exportBackup(w, async () => undefined);
  const restored = await readBackup(exported.blob);
  expect(restored.version).toBe(7);
  expect(restored.workspace).toEqual(w);
  const manifest = JSON.parse(await (await readZip(exported.blob)).get("manifest.json")!.blob.text());
  expect(() => validate(manifest, { version: 6 })).toThrow(/v6/);
  w = setRunNote(w, run.id, "first", { underlines: [] });
  expect(w.assessmentRuns![0].underlines).toEqual({ second: ["Second passage"] });
  w = setRunNote(w, run.id, "second", { underlines: [] });
  expect(w.assessmentRuns![0]).not.toHaveProperty("underlines");
  expect(w).toEqual(original);
  expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).version).toBe(3);
});

it("normalizes and bounds underlines exactly like highlights, with independent item keys", () => {
  let { w, run } = fixture();
  w = setRunNote(w, run.id, "first", { underlines: [" First\n passage ", "First passage", " ", "a".repeat(700)], highlights: ["Leave this highlight"] });
  expect(w.assessmentRuns![0].underlines).toEqual({ first: ["First passage", "a".repeat(HIGHLIGHT_MAX)] });
  expect(w.assessmentRuns![0].highlights).toEqual({ first: ["Leave this highlight"] });
  expect(() => setRunNote(w, run.id, "unknown", { underlines: ["Stray"] })).toThrow(/outside run/);
  for (const invalid of [{ unknown: ["Stray"] }, { first: [" "] }, { first: ["a".repeat(HIGHLIGHT_MAX + 1)] }, { first: "not a list" }, { first: [42] }, []]) {
    const bad = structuredClone(w);
    (bad.assessmentRuns![0] as any).underlines = invalid;
    expect(() => validateAssessmentWorkspace(bad)).toThrow();
  }
  validateAssessmentWorkspace(w);
});

it("allows marking submitted review without changing answers, assistance, scoring or schedule", () => {
  let { w, run, c } = fixture("test");
  w = answerRun(w, run.id, "first", ["a"], 101);
  w = submitRun(w, run.id, 102);
  const before = structuredClone(w);
  const schedule = questionReview(w, c.items[0], 103);
  w = setRunNote(w, run.id, "first", { underlines: ["First passage"], markOffsets: { stemLength: 32, underlines: [{ text: "First passage", start: 19 }] } });
  const marked = structuredClone(w);
  delete marked.assessmentRuns![0].underlines;
  delete marked.assessmentRuns![0].markOffsets;
  expect(marked).toEqual(before);
  expect(questionReview(w, c.items[0], 103)).toEqual(schedule);
  validateAssessmentWorkspace(w);
});

it("saves underlines in existing run records and restores them after an isolated database restart", async () => {
  let { w, run } = fixture();
  vi.resetModules();
  const db = await import("./db");
  await db.load();
  await db.save(w);
  w = setRunNote(w, run.id, "first", { underlines: ["First passage"], markOffsets: { stemLength: 32, underlines: [{ text: "First passage", start: 19 }] } });
  await db.save(w);
  vi.resetModules();
  const restarted = await import("./db");
  expect(await restarted.load()).toEqual(w);
  await restarted.save(setRunNote(w, run.id, "first", { underlines: [] }));
  vi.resetModules();
  expect((await (await import("./db")).load())!.assessmentRuns![0]).not.toHaveProperty("underlines");
});

it("keeps distinct occurrences of one quote in v7 without changing legacy quote arrays or earlier export versions", async () => {
  let { w, run } = fixture();
  const text = "Repeated", stemLength = "Repeated then Repeated".length;
  w = setRunNote(w, run.id, "first", { highlights: [text] });
  const old = structuredClone(w);
  expect(needsMarkOffsetModel(w)).toBe(false);
  expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).version).toBe(3);
  w = setRunNote(w, run.id, "first", { markOffsets: { stemLength, highlights: [{ text, start: 0 }, { text, start: 14 }] } });
  expect(w.assessmentRuns![0].highlights).toEqual({ first: [text] });
  expect(w.assessmentRuns![0].markOffsets?.first.highlights?.map((a) => a.start)).toEqual([0, 14]);
  const restored = await readBackup((await exportBackup(w, async () => undefined)).blob);
  expect(restored.version).toBe(7);
  expect(restored.workspace).toEqual(w);
  validateAssessmentWorkspace(restored.workspace);
  w = setRunNote(w, run.id, "first", { markOffsets: { stemLength, highlights: [] } });
  expect(w).toEqual(old);
  expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).version).toBe(3);
});

it("cleans removed style anchors and preserves the other style and item anchors", () => {
  let { w, run } = fixture();
  const anchor = { text: "Repeated", start: 14 }, stemLength = 22;
  for (const item of ["first", "second"]) w = setRunNote(w, run.id, item, { highlights: [anchor.text], underlines: [anchor.text], markOffsets: { stemLength, highlights: [anchor], underlines: [anchor] } });
  w = setRunNote(w, run.id, "first", { highlights: [] });
  expect(w.assessmentRuns![0].markOffsets?.first).toEqual({ stemLength, underlines: [anchor] });
  expect(w.assessmentRuns![0].markOffsets?.second.highlights).toEqual([anchor]);
  w = setRunNote(w, run.id, "first", { underlines: [] });
  expect(w.assessmentRuns![0].markOffsets).not.toHaveProperty("first");
  w = setRunNote(w, run.id, "second", { highlights: [], underlines: [] });
  expect(w.assessmentRuns![0]).not.toHaveProperty("markOffsets");
});

it("rejects invalid anchor shapes, styles, membership, safe integer bounds and excessive counts on import", () => {
  let { w, run } = fixture();
  w = setRunNote(w, run.id, "first", { highlights: ["Repeated"] });
  const anchor = { text: "Repeated", start: 14 }, valid = { stemLength: 22, highlights: [anchor] };
  const invalid = [null, {}, { ...valid, extra: [] }, { ...valid, stemLength: 0 }, { ...valid, stemLength: MARK_STEM_MAX + 1 },
    { ...valid, highlights: [] }, { ...valid, highlights: [anchor, anchor] }, { ...valid, underlines: [anchor] },
    ...[-1, 0.5, NaN, Number.MAX_SAFE_INTEGER, 15].map((start) => ({ ...valid, highlights: [{ ...anchor, start }] })),
    ...["Other", " Repeated", "Repeated\n"].map((text) => ({ ...valid, highlights: [{ text, start: 0 }] })),
    { ...valid, highlights: Array.from({ length: MARK_OFFSETS_MAX + 1 }, (_, start) => ({ ...anchor, start })) }];
  for (const value of invalid) {
    const bad = structuredClone(w);
    (bad.assessmentRuns![0] as any).markOffsets = { first: value };
    expect(() => validateAssessmentWorkspace(bad)).toThrow();
  }
  const stray = structuredClone(w);
  stray.assessmentRuns![0].markOffsets = { unknown: valid };
  expect(() => validateAssessmentWorkspace(stray)).toThrow(/outside run/);
  expect(() => setRunNote(w, run.id, "first", { markOffsets: { ...valid, highlights: [{ text: "Other", start: 0 }] } })).toThrow();
});
