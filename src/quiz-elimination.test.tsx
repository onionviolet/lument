import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, checkPractice, newItem, setRunEliminated, setRunProgress, startRun, submitRun, validateAssessmentWorkspace, type AssessmentRun } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { backup, validate } from "./storage";
import { readZip } from "./zip";
import QuizRunner from "./QuizRunner";

function fixture(mode: AssessmentRun["mode"] = "test", multiple = false) {
  const item = { ...newItem({ id: "s", revision: "r", title: "Synthetic", excerpt: "Red is warm." }),
    id: "q", prompt: "Which color is warm?", options: [
      { id: "red", text: "Red", rationale: "Warm." }, { id: "blue", text: "Blue", rationale: "Cool." },
    ], key: ["red"] };
  if (multiple) { item.format = "multiple-response"; item.rule = "exact-set-v1"; }
  const other = { ...item, id: "other" };
  const collection = { id: "c", title: "Synthetic", items: [item, other], updated: 1 };
  const w = startRun(blank(), collection, mode, collection.items);
  return { w, id: w.assessmentRuns![0].id, item };
}
const noop = () => {};

describe("personal choice elimination", () => {
  it.each([false, true])("keeps selection, disclosure and grading separate (multiple=%s)", (multiple) => {
    let { w, id } = fixture("test", multiple);
    w = answerRun(w, id, "q", ["red"]);
    const before = structuredClone(w);
    w = setRunEliminated(w, id, "q", ["red", "blue"]);
    expect(w.assessmentRuns![0].responses).toEqual(before.assessmentRuns![0].responses);
    expect(w.assessmentRuns![0].events).toEqual(before.assessmentRuns![0].events);
    expect(w.questionAttempts).toEqual(before.questionAttempts);
    w = submitRun(w, id);
    const attempt = w.questionAttempts!.find((a) => a.snapshot.id === "q")!;
    expect(attempt.correct).toBe(true);
    expect(attempt.assistance).toBe("none");
    expect(setRunEliminated(w, id, "q", [])).toBe(w);
  });

  it("restores choices and preserves marks through navigation, a storage reopen and exact backup restore", async () => {
    let { w, id } = fixture();
    w = setRunEliminated(w, id, "q", ["blue"]);
    w = setRunProgress(w, id, { position: 1 });
    globalThis.indexedDB = new IDBFactory();
    vi.resetModules();
    const first = await import("./db");
    await first.load();
    await first.save(w);
    vi.resetModules();
    const reopened = await import("./db");
    const restored = await reopened.load();
    expect(restored).toEqual(w);
    const back = await readBackup((await exportBackup(w)).blob);
    expect(back.version).toBe(5);
    expect(back.workspace).toEqual(w);
    w = setRunProgress(back.workspace, id, { position: 0 });
    expect(w.assessmentRuns![0].eliminated).toEqual({ q: ["blue"] });
    w = setRunEliminated(w, id, "q", []);
    expect(w.assessmentRuns![0].eliminated).toBeUndefined();
  });

  it("keeps older envelopes unchanged when no elimination marks are present", async () => {
    const { w, id } = fixture();
    const original = await readBackup((await exportBackup(w)).blob);
    const marked = setRunEliminated(w, id, "q", ["blue"]);
    const exported = await exportBackup(marked);
    const manifest = JSON.parse(await (await readZip(exported.blob)).get("manifest.json")!.blob.text());
    expect(manifest.version).toBe(5);
    // The older envelope gate refuses the new backup, rather than dropping marks.
    expect(() => validate(manifest, { version: 4 })).toThrow();
    const cleared = setRunEliminated(marked, id, "q", []);
    const restored = await readBackup((await exportBackup(cleared)).blob);
    expect(restored.version).toBe(original.version);
    expect(restored.workspace).toEqual(w);
    expect((await readBackup((await exportBackup(blank())).blob)).version).toBe(2);
  });

  it("rejects unknown items, option IDs and duplicate marks", () => {
    const { w, id } = fixture();
    expect(() => setRunEliminated(w, id, "missing", ["red"])).toThrow();
    expect(() => setRunEliminated(w, id, "q", ["missing"])).toThrow();
    expect(() => setRunEliminated(w, id, "q", ["blue", "blue"])).toThrow();
    const corrupt = structuredClone(w);
    corrupt.assessmentRuns![0].eliminated = { q: ["missing"] };
    expect(() => validateAssessmentWorkspace(corrupt)).toThrow("Invalid eliminated choices");
    expect(validate(backup(w))).toEqual(w);
  });

  it("renders persisted marks with stable choice numbers and restore controls, without key hints", () => {
    let { w, id } = fixture();
    w = setRunEliminated(w, id, "q", ["blue"]);
    const html = renderToStaticMarkup(<QuizRunner w={w} runId={id} change={noop} openSource={noop} openRun={noop} exit={noop} />);
    expect(html).toContain('aria-label="Cross out option 1"');
    expect(html).toContain('aria-label="Restore option 2"');
    expect(html).toContain('class="quiz-option crossed"');
    expect(html).toContain('class="quiz-key" aria-hidden="true">2');
    expect(html).not.toContain('class="quiz-tag">Correct');
  });

  it("does not alter marks after a practice answer has been checked", () => {
    let { w, id } = fixture("practice");
    w = setRunEliminated(w, id, "q", ["blue"]);
    w = answerRun(w, id, "q", ["red"]);
    w = checkPractice(w, id, "q");
    expect(setRunEliminated(w, id, "q", [])).toBe(w);
  });
});
