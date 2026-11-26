import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blank } from "./model";
import { answerRun, demand, newItem, parseAssessmentDraft, questionReview, recordSourceReview, reviewFingerprint, saveCollection, startRun, submitRun, validateAssessmentWorkspace, validateItem, type ChoiceItem, type CalculatorPermission } from "./assessment";
import { exportBackup, needsCalculatorModel, readBackup } from "./backup";

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
function fixture(calculator?: CalculatorPermission) {
  let w = blank();
  const text = "Synthetic arithmetic: two plus two is four.";
  const source = { id: "calc-source", revision: "r1", title: "Synthetic arithmetic", excerpt: text };
  w.sources = [{ id: source.id, title: source.title, location: "", author: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text, original: text, name: "synthetic.txt", created: 1, modified: 1 }] }];
  const q: ChoiceItem = { ...newItem(source), id: "calc-question", prompt: "What is two plus two?",
    options: [{ id: "a", text: "Four", rationale: "Fixture" }, { id: "b", text: "Five", rationale: "Fixture" }], key: ["a"],
    ...(calculator ? { calculator } : {}) };
  const c = { id: "calc-collection", title: "Synthetic calculator permission", items: [q], updated: 1 };
  w = saveCollection(w, c);
  return { w, c, q };
}

describe("author calculator permission persistence", () => {
  it("defaults off, accepts only authored tiers, and keeps old demand bytes unchanged", () => {
    const { q } = fixture();
    expect(q).not.toHaveProperty("calculator");
    expect(demand(q)).toBe(JSON.stringify([q.prompt, q.format, q.rule, q.options.map((o) => [o.id, o.text]), q.key]));
    for (const calculator of ["basic", "scientific", "graphing"] as const)
      expect(validateItem({ ...q, calculator }).calculator).toBe(calculator);
    for (const calculator of [true, false, null, "off", "advanced", 1])
      expect(() => validateItem({ ...q, calculator } as unknown as ChoiceItem)).toThrow(/Calculator/);
    expect(demand({ ...q, calculator: "basic" })).not.toBe(demand(q));
    expect(reviewFingerprint({ ...q, calculator: "basic" })).not.toBe(reviewFingerprint(q));
    const basic = { ...q, calculator: "basic" as const };
    expect(demand(basic)).toBe(JSON.stringify([q.prompt, q.format, q.rule, q.options.map((o) => [o.id, o.text]), q.key, { calculator: "basic" }]));
    expect(reviewFingerprint(basic)).toBe(JSON.stringify([demand(basic), q.source, q.explanation, q.options.map((o) => [o.id, o.rationale]), undefined]));
    expect(new Set([q, basic, { ...q, calculator: "scientific" as const }, { ...q, calculator: "graphing" as const }].map(demand)).size).toBe(4);
    const reviewed = recordSourceReview({ ...q, meta: { status: "draft", keyOrigin: "agent" } }, "Fixture reviewer", "2026-11-25", "Checked source");
    expect(() => validateItem({ ...reviewed, calculator: "basic" })).toThrow(/stale/);
  });

  it.each(["basic", "scientific", "graphing"] as const)("freezes %s in snapshots, persistence and v6 backups across changed conditions", async (calculator) => {
    let { w, c, q } = fixture(calculator);
    w = startRun(w, c, "test", [q], 0, 100);
    const runId = w.assessmentRuns![0].id;
    w = answerRun(w, runId, q.id, ["a"], 101);
    w = submitRun(w, runId, 102);
    const off = { ...q };
    delete off.calculator;
    w = saveCollection(w, { ...c, items: [off], updated: 103 });
    expect(w.questionCollections![0].items[0]).not.toHaveProperty("calculator");
    expect(w.assessmentRuns![0].items[0].calculator).toBe(calculator);
    expect(w.questionAttempts![0].snapshot.calculator).toBe(calculator);
    expect(questionReview(w, off).independent).toBe(0);
    for (const other of ["basic", "scientific", "graphing"] as const)
      expect(questionReview(w, { ...q, calculator: other }).independent).toBe(other === calculator ? 1 : 0);
    expect(needsCalculatorModel(w)).toBe(true);
    const exported = await exportBackup(w, async () => undefined);
    const restored = await readBackup(exported.blob);
    expect(restored.version).toBe(6);
    expect(restored.workspace).toEqual(w);
    vi.resetModules();
    const db = await import("./db");
    await db.load();
    await db.save(restored.workspace);
    vi.resetModules();
    expect(await (await import("./db")).load()).toEqual(w);
  });

  it.each(["basic", "scientific", "graphing"] as const)("uses v6 for %s author drafts and rejects invalid permission", async (calculator) => {
    const { q, c } = fixture(calculator);
    const w = { ...blank(), questionDrafts: [{ id: "draft", collectionId: c.id, body: JSON.stringify(c), updated: 1 }] };
    expect(needsCalculatorModel(w)).toBe(true);
    const restored = await readBackup((await exportBackup(w, async () => undefined)).blob);
    expect(restored.version).toBe(6);
    expect(JSON.parse(restored.workspace.questionDrafts![0].body).items[0].calculator).toBe(calculator);
    const bad = { ...w, questionDrafts: [{ ...w.questionDrafts[0], body: JSON.stringify({ ...c, items: [{ ...q, calculator: false }] }) }] };
    expect(() => validateAssessmentWorkspace(bad)).toThrow(/calculator/);
  });

  it("does not upgrade an off library for quoted calculator text or permit generated opt-in", async () => {
    const { w, c, q } = fixture();
    q.explanation = 'Example JSON: {"calculator":"basic"}';
    w.questionDrafts = [{ id: "draft", collectionId: c.id, body: JSON.stringify(c), updated: 1 }];
    expect(needsCalculatorModel(w)).toBe(false);
    expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).version).toBe(2);
    const context = [{ kind: "source" as const, id: q.source.id, title: q.source.title, text: q.source.excerpt, revision: q.source.revision }];
    const generated = { prompt: q.prompt, format: q.format, options: q.options, key: q.key, rule: q.rule, explanation: q.explanation, hints: [], sourceId: q.source.id };
    expect(parseAssessmentDraft({ title: "Fixture", items: [generated] }, context, "artifact").items[0]).not.toHaveProperty("calculator");
    for (const calculator of ["basic", "scientific", "graphing"])
      expect(() => parseAssessmentDraft({ title: "Fixture", items: [{ ...generated, calculator }] }, context, "artifact")).toThrow();
  });
});
