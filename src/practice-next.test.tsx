import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, checkPractice, newItem, saveCollection, startRun, type ChoiceItem } from "./assessment";
import { place } from "./emt";
import { reviewedObjectiveLink } from "./emt-objectives";
import PracticeNext, { practiceNext } from "./PracticeNext";
function fixture(correct = false) {
  const source = { id: "s", revision: "r", title: "Synthetic source", excerpt: "Synthetic A." };
  const q = (id: string, objective: string): ChoiceItem => {
    const item = { ...newItem(source), id, prompt: `Synthetic ${id}`, options: [{ id: "a", text: "A", rationale: "A" }, { id: "b", text: "B", rationale: "B" }], key: ["a"], explanation: "A" };
    return { ...item, meta: { objectiveLinks: [reviewedObjectiveLink(place(item, { id: "c", title: "C" }), { id: objective, kind: "knowledge", text: `Explain ${objective}` }, "outline", "r1")] } };
  };
  const items = [q("one", "alpha"), q("two", correct ? "alpha" : "beta"), q("three", correct ? "beta" : "alpha"), q("four", "alpha")];
  const c = { id: "c", title: "Synthetic adaptive practice", items, updated: 1 };
  const base = blank();
  base.sources = [{ id: source.id, title: source.title, location: "", author: "fixture", kind: "text", current: "r", missing: false,
    revisions: [{ id: "r", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  let w = saveCollection(base, c);
  w = startRun(w, c, "practice", items, 0, 100);
  const id = w.assessmentRuns![0].id;
  w = checkPractice(answerRun(w, id, items[0].id, [correct ? "a" : "b"], 101), id, items[0].id, 102);
  return { w, run: w.assessmentRuns![0] };
}
it("offers same reviewed objective after a miss and different objective after independent success without changing the run", () => {
  for (const correct of [false, true]) {
    const { w, run } = fixture(correct);
    const before = JSON.stringify(w);
    expect(practiceNext(w, run, 0)).toMatchObject({ position: 2 });
    expect(practiceNext(w, run, 0)?.objective).toContain(`Explain ${correct ? "beta" : "alpha"}`);
    expect(renderToStaticMarkup(<PracticeNext w={w} run={run} position={0} go={() => {}} />)).toContain("Try question 3 on this objective");
    expect(JSON.stringify(w)).toBe(before);
  }
});
it("suppresses duplicate Next, stale or absent links, tests, forward-only, assisted correct and case jumps", () => {
  const { w, run } = fixture();
  const check = (r = run) => practiceNext(w, r, 0);
  expect(practiceNext({ ...w, questionAttempts: [] }, run, 0)).toBeUndefined();
  expect(check({ ...run, items: [run.items[0], run.items[2]] })).toBeUndefined();
  expect(check({ ...run, mode: "test" })).toBeUndefined();
  expect(check({ ...run, nav: "forward" })).toBeUndefined();
  expect(check({ ...run, submitted: 103 })).toBeUndefined();
  for (const index of [0, 1, 2]) {
    const items = run.items.map((q, i) => i === index ? { ...q, case: { id: "case", text: "Synthetic case", order: 1 } } : q);
    expect(check({ ...run, items })).toBeUndefined();
  }
  expect(check({ ...run, items: run.items.map(q => ({ ...q, prompt: q.prompt + " changed" })) })).toBeUndefined();
  expect(check({ ...run, items: run.items.map(q => ({ ...q, meta: undefined })) })).toBeUndefined();
  const good = fixture(true);
  for (const assistance of ["assisted", "revealed", "unknown"] as const) expect(practiceNext({ ...good.w, questionAttempts: good.w.questionAttempts!.map(a => ({ ...a, assistance })) }, good.run, 0)).toBeUndefined();
});
it("excludes checked, partially answered and repeated demand candidates", () => {
  const { w, run } = fixture();
  expect(practiceNext(w, { ...run, responses: { ...run.responses, three: ["a"] } }, 0)?.position).toBe(3);
  for (const kind of ["hint", "prior-exposure", "reveal", "feedback"] as const) {
    const events = [...run.events, { id: "seen", itemId: "three", kind, time: 99, text: "Synthetic earlier help." }];
    expect(practiceNext(w, { ...run, events }, 0)?.position).toBe(3);
  }
  const next = checkPractice(answerRun(w, run.id, "three", ["b"], 103), run.id, "three", 104);
  expect(practiceNext(next, next.assessmentRuns![0], 0)?.position).toBe(3);
  const duplicate = { ...run.items[0], id: "three" };
  expect(practiceNext(w, { ...run, items: [run.items[0], run.items[1], duplicate] }, 0)).toBeUndefined();
});
