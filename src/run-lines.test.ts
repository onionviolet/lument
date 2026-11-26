import { describe, expect, it } from "vitest";
import { blank, type Workspace } from "./model";
import { newItem, rubricPending, type AssessmentRun, type ChoiceAttempt, type ChoiceItem } from "./assessment";
import { domainCollectionTitle, domainOfTitle, runLines } from "./emt";

const source = { id: "s", revision: "r", title: "Synthetic source", excerpt: "Synthetic text." };
function question(id: string): ChoiceItem {
  return { ...newItem(source), id, prompt: "Synthetic question", options: [
    { id: "yes", text: "Yes", rationale: "Synthetic." }, { id: "no", text: "No", rationale: "Synthetic." },
  ], key: ["yes"] };
}
function run(items: ChoiceItem[], id = "run"): AssessmentRun {
  return { id, title: "Synthetic run", collectionId: "collection", mode: "practice", items,
    responses: {}, events: [], started: 0, attemptIds: [] };
}
function attempt(id: string, r: AssessmentRun, q: ChoiceItem, time: number, correct = false): ChoiceAttempt {
  return { id, runId: r.id, collectionId: r.collectionId, snapshot: q, response: [correct ? "yes" : "no"],
    correct, time, assistance: correct ? "none" : "assisted", eventIds: [] };
}

// The pre-optimization implementation is the behavioral and benchmark reference.
function originalRunLines(w: Workspace, r: AssessmentRun) {
  return r.items.map((q) => {
    const first = (w.questionAttempts || []).filter((a) => a.runId === r.id && a.snapshot.id === q.id)
      .sort((a, b) => a.time - b.time)[0];
    const origin = r.origins?.[q.id];
    const title = (w.questionCollections || []).find((c) => c.id === origin)?.title;
    const domain = q.meta?.nremtDomain ?? (title ? domainOfTitle(title) : undefined) ??
      domainOfTitle((w.questionCollections || []).find((c) => c.items.some((x) => x.id === q.id))?.title || "");
    return { q, domain, answered: (r.responses[q.id] || []).length > 0, correct: !!first?.correct,
      assistance: first?.assistance, attemptId: first?.id, ...(rubricPending(r, q, !!first) ? { pending: true } : {}) };
  });
}

describe("quiz result history lookup", () => {
  it("keeps the earliest attempt and the original array order for equal times", () => {
    const q = question("q"), other = question("other"), r = run([q, other]);
    const w = { ...blank(), questionAttempts: [
      attempt("later", r, q, 30, true), attempt("first-at-time", r, q, 10),
      attempt("tied", r, q, 10, true), attempt("other-run", run([q], "different"), q, 0, true),
    ] };
    expect(runLines(w, r)).toEqual(originalRunLines(w, r));
    expect(runLines(w, r)[0]).toMatchObject({ attemptId: "first-at-time", correct: false, assistance: "assisted" });
    expect(w.questionAttempts.map((a) => a.id)).toEqual(["later", "first-at-time", "tied", "other-run"]);
  });

  it("retains explicit, origin-title and first-containing-collection domain precedence", () => {
    const explicit = { ...question("explicit"), meta: { nremtDomain: "scene-size-up" as const } };
    const origin = question("origin"), untagged = question("untagged"), fallback = question("fallback");
    const r = { ...run([explicit, origin, untagged, fallback]), origins: { explicit: "origin", origin: "origin", fallback: "plain" } };
    const w = { ...blank(), questionCollections: [
      { id: "plain", title: "General source", items: [untagged], updated: 0 },
      { id: "tagged", title: domainCollectionTitle("primary-assessment"), items: [explicit, origin, untagged, fallback], updated: 0 },
      { id: "origin", title: domainCollectionTitle("operations"), items: [], updated: 0 },
    ] };
    expect(runLines(w, r)).toEqual(originalRunLines(w, r));
    expect(runLines(w, r).map((line) => line.domain)).toEqual(["scene-size-up", "operations", undefined, "primary-assessment"]);
  });

  it("keeps pending written marks separate from unanswered and unchecked results", () => {
    const written: ChoiceItem = { ...question("written"), format: "short-answer", rule: "self-marked-rubric-v1" };
    const unanswered = { ...written, id: "unanswered" }, unchecked = question("unchecked");
    const r = { ...run([written, unanswered, unchecked]), mode: "test" as const, submitted: 100,
      responses: { written: ["Learner text"], unchecked: ["yes"] } };
    const lines = runLines(blank(), r);
    expect(lines).toEqual(originalRunLines(blank(), r));
    expect(lines[0]).toMatchObject({ pending: true, answered: true, correct: false });
    expect(lines[1]).toMatchObject({ answered: false, correct: false });
    expect(lines[1].pending).toBeUndefined();
    expect(lines[2]).toMatchObject({ answered: true, correct: false });
    expect(lines[2].pending).toBeUndefined();
  });

  it("refreshes immutable attempt and collection replacements without changing prior results", () => {
    const q = question("q"), r = run([q]);
    const w = { ...blank(), questionAttempts: [attempt("first", r, q, 20)],
      questionCollections: [{ id: "c", title: domainCollectionTitle("operations"), items: [q], updated: 0 }] };
    const initial = runLines(w, r);
    const next = { ...w, questionAttempts: [...w.questionAttempts, attempt("earlier", r, q, 10, true)],
      questionCollections: [{ ...w.questionCollections[0], title: domainCollectionTitle("primary-assessment") }] };
    expect(runLines(next, r)).toEqual(originalRunLines(next, r));
    expect(runLines(next, r)[0]).toMatchObject({ attemptId: "earlier", domain: "primary-assessment" });
    expect(runLines(w, r)).toEqual(initial);
  });

  it("also invalidates on appended attempts or replaced collection arrays", () => {
    const q = question("q"), r = run([q]);
    const w = { ...blank(), questionAttempts: [attempt("later", r, q, 20)],
      questionCollections: [{ id: "c", title: "General source", items: [q], updated: 0 }] };
    runLines(w, r);
    w.questionAttempts.push(attempt("earlier", r, q, 10, true));
    expect(runLines(w, r)[0].attemptId).toBe("earlier");
    w.questionCollections = [{ ...w.questionCollections[0], title: domainCollectionTitle("operations") }];
    expect(runLines(w, r)).toEqual(originalRunLines(w, r));
    expect(runLines(w, r)[0].domain).toBe("operations");
  });
});

function largeHistory() {
  const items = Array.from({ length: 75 }, (_, i) => question(`q${i}`));
  const runs = Array.from({ length: 200 }, (_, i) => run(items, `r${i}`));
  const attempts = runs.flatMap((r, ri) => items.flatMap((q, qi) => [
    attempt(`a${ri}-${qi}-later`, r, q, 20), attempt(`a${ri}-${qi}-earlier`, r, q, 10, true),
  ]));
  return { ...blank(), assessmentRuns: runs, questionAttempts: attempts,
    questionCollections: [{ id: "collection", title: domainCollectionTitle("operations"), items, updated: 0 }] };
}
const benchmarkEnabled = (globalThis as any).process?.env.LUMEN_RUNLINES_BENCH === "1";
it.skipIf(!benchmarkEnabled)("benchmarks the same synthetic history against the original implementation", () => {
  const w = largeHistory();
  const history = (fn: typeof runLines) => w.assessmentRuns.map((r) => fn(w, r));
  const measure = (fn: typeof runLines) => {
    const started = performance.now();
    const lines = history(fn);
    return { ms: performance.now() - started, lines };
  };
  const reference = measure(originalRunLines);
  const cold = measure(runLines);
  expect(cold.lines).toEqual(reference.lines);
  const referenceRounds = [reference.ms], indexedRounds = [];
  for (let i = 0; i < 2; i++) referenceRounds.push(measure(originalRunLines).ms);
  for (let i = 0; i < 3; i++) indexedRounds.push(measure(runLines).ms);
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  console.log(JSON.stringify({ runs: 200, questionsPerRun: 75, attempts: 30000, referenceMs: referenceRounds,
    referenceMedianMs: median(referenceRounds), coldMs: cold.ms, warmMs: indexedRounds, warmMedianMs: median(indexedRounds) }));
}, 120000);
