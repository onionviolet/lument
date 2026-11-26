import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import QuizRunner, { responseAssistanceLabel, responseHadHelp } from "./QuizRunner";
import { blank } from "./model";
import { answerRun, blankFor, checkPractice, disclose, newItem, saveCollection, setRunProgress, startRun, submitRun } from "./assessment";
import { MARKED } from "./formats";

const noop = () => {};
function fixture() {
  let w = blank();
  const source = { id: "review-source", revision: "r1", title: "Synthetic source", excerpt: "Synthetic answer is Alpha." };
  w.sources = [{ id: source.id, title: source.title, location: "", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: source.excerpt, original: source.excerpt, name: "fixture.txt", created: 1, modified: 1 }] }];
  const items = [0, 1, 2].map((i) => ({ ...newItem(source), id: `review-${i}`, prompt: `Synthetic review question ${i}`,
    options: [{ id: "a", text: "Alpha", rationale: "Synthetic correct." }, { id: "b", text: "Beta", rationale: "Synthetic incorrect." }], key: ["a"],
    explanation: "Synthetic model answer is Alpha.", hints: ["Synthetic hint: choose Alpha."] }));
  const written = { ...blankFor("short-answer", source), id: "review-written", prompt: "Synthetic written question", explanation: "Synthetic model answer mentions Alpha.",
    options: [{ id: "p", text: "Mentions Alpha", rationale: "Synthetic rubric." }], key: ["p"] };
  const collection = { id: "review-collection", title: "Synthetic review", items: [...items, written], updated: 1 };
  w = saveCollection(w, collection);
  w = startRun(w, collection, "practice", collection.items, 0, 1000);
  const id = w.assessmentRuns![0].id;
  for (let i = 0; i < items.length; i++) {
    if (i === 1) w = disclose(w, id, items[i].id, "hint", 1100 + i * 100);
    if (i === 2) w = disclose(w, id, items[i].id, "reveal", 1100 + i * 100);
    w = answerRun(w, id, items[i].id, [i === 2 ? "b" : "a"], 1120 + i * 100);
    w = checkPractice(w, id, items[i].id, 1140 + i * 100);
  }
  w = answerRun(w, id, written.id, ["Synthetic Alpha response.", MARKED, "p"], 1500);
  w = checkPractice(w, id, written.id, 1520);
  return { w, id, collection, written };
}
function render(w: ReturnType<typeof fixture>["w"], id: string, reviewItemId?: string) {
  return renderToStaticMarkup(<QuizRunner w={w} runId={id} reviewItemId={reviewItemId} change={noop} openSource={noop} openRun={noop} exit={noop} />);
}

it("separates recorded help/reveal from unknown independence and missing checks", () => {
  expect(responseHadHelp("assisted")).toBe(true);
  expect(responseHadHelp("revealed")).toBe(true);
  for (const value of ["none", "unknown", undefined] as const) expect(responseHadHelp(value)).toBe(false);
  expect(responseAssistanceLabel("unknown")).toBe("independence unknown");
  expect(responseAssistanceLabel("revealed")).toBe("after an answer reveal");
  expect(responseAssistanceLabel(undefined)).toBe("not checked");
});

it("shows truthful completed-practice counts and per-result assistance labels without changing score records", () => {
  let { w, id } = fixture();
  w = submitRun(w, id, 1600);
  const before = structuredClone(w);
  const html = render(w, id, "review-0");
  expect(html).toContain("3 of 4 correct");
  expect(html).toContain("Synthetic review");
  expect(html.indexOf("Review answers")).toBeLessThan(html.indexOf("quiz-diagnostics"));
  expect(html).not.toContain("Practice these questions");
  expect(html).toContain("1 correct independently");
  expect(html).toContain("1 correct after help or reveal");
  expect(html).toContain("1 correct with independence unknown");
  expect(html).toContain('<option value="correct">Correct answers (3)</option>');
  expect(html).toContain('<option value="helped">After help or reveal (2)</option>');
  expect(html).toContain('<option value="unknown">Independence unknown (1)</option>');
  expect(html).toContain('aria-label="Response assistance">after an answer reveal');
  expect(html).toContain('aria-label="Response assistance">independence unknown');
  expect(w).toEqual(before);
});

it("labels a checked self-marked practice response as unknown, without calling it actual help", () => {
  let { w, id } = fixture();
  w = setRunProgress(w, id, { position: 3 });
  const html = render(w, id);
  expect(html).toContain("Correct · independence unknown");
  expect(html).not.toContain("assisted response (earlier feedback");
});

it("does not expose review filters or result assistance while a test is active", () => {
  let { w, collection } = fixture();
  w = startRun(w, collection, "test", collection.items, 0, 2000);
  const id = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, id, collection.items[0].id, ["a"], 2100);
  const html = render(w, id);
  expect(html).not.toContain('aria-label="Result review filter"');
  expect(html).not.toContain('aria-label="Response assistance"');
  expect(html).not.toContain("Correct answers (");
  expect(html).not.toContain("independent response");
});
