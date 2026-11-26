import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import LearnerPractice from "./LearnerPractice";
import { CoursePractice } from "./CoursePractice";
import { blank, type Course, type Workspace } from "./model";
import { answerRun, newItem, saveCollection, setItemMeta, startRun, submitRun } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { coursePractice } from "./course-practice";
import { reviewedObjectiveLink } from "./emt-objectives";

const noop = () => {};
function fixture(withHistory = true) {
  let w = blank();
  const text = "Synthetic arithmetic objective: choose the sum.";
  const course: Course = { id: "accuracy-course", title: "Synthetic arithmetic", subject: "Fixture", description: "", objectives: [] };
  w.courses = [course];
  w.sources = [{ id: "accuracy-source", title: "Synthetic source", author: "fixture", location: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", name: "synthetic.txt", text, original: text, created: 1, modified: 1 }] }];
  const items = [0, 1, 2].map((i) => ({ ...newItem({ id: "accuracy-source", revision: "r1", title: "Synthetic source", excerpt: text }),
    id: `accuracy-q${i}`, prompt: `Synthetic arithmetic ${i}`, key: ["a"],
    options: [{ id: "a", text: "4", rationale: "Synthetic correct." }, { id: "b", text: "5", rationale: "Synthetic distractor." }],
    explanation: "Synthetic explanation.", meta: { status: "reviewed" as const, keyOrigin: "learner" as const } }));
  w = saveCollection(w, { id: "accuracy-collection", title: "Synthetic accuracy collection", items, updated: 1 });
  w = saveCourseGraph(w, course, { units: [{ id: "accuracy-unit", title: "Synthetic unit", objectiveIds: ["accuracy-objective"] }],
    objectives: [{ id: "accuracy-objective", title: "Choose the sum", sourceId: "accuracy-source", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
  for (const p of coursePractice(w, course)[0].objectives[0].available) {
    const objective = coursePractice(w, course)[0].objectives[0];
    w = setItemMeta(w, p.q.id, { objectiveLinks: [reviewedObjectiveLink(p, objective.objective, objective.source!.id, objective.revision!.id)] });
  }
  if (withHistory) for (const [index, response, time] of [[0, "b", 1000], [0, "b", 1500], [0, "a", 2000], [1, "a", 3000], [1, "b", 4000]] as const) {
    const collection = w.questionCollections![0];
    w = startRun(w, collection, "test", [collection.items[index]], 0, time);
    const runId = w.assessmentRuns!.at(-1)!.id;
    w = answerRun(w, runId, collection.items[index].id, [response], time + 1);
    w = submitRun(w, runId, time + 2);
  }
  return { w, course };
}
const learner = (w: Workspace) => renderToStaticMarkup(<LearnerPractice w={w} blocked={false} launch={noop} />);
const objective = (w: Workspace, course: Course) => renderToStaticMarkup(<CoursePractice w={w} course={course} change={noop} read={noop} generate={noop} />);

it("shows latest-answer accuracy separately from repeated attempts and offers the matching correct count", () => {
  const { w, course } = fixture();
  const html = learner(w);
  expect(html).toContain('aria-label="Latest-answer accuracy"');
  expect(html).toContain("1/2 tried questions correct on the latest answer (50%).");
  expect(html).toContain("2/5 attempts correct");
  expect(html).toContain('<option value="correct">Correct last time (1)</option>');
  expect(html).toContain('<option value="missed">Missed last time (1)</option>');
  expect(html).toContain('<option value="new">Not tried yet (1)</option>');
  expect(objective(w, course)).toContain("Latest: 1/2 correct (50%)");
});

it("shows no percentage until a current question has a saved answer", () => {
  const { w, course } = fixture(false);
  expect(learner(w)).toContain("No current questions tried yet.");
  expect(learner(w)).toContain('<option value="correct">Correct last time (0)</option>');
  expect(objective(w, course)).toContain("No current answers");
  expect(learner(w)).not.toContain("(0%)");
});

it("rounds the latest percentage while keeping its exact tried-question denominator visible", () => {
  let { w, course } = fixture();
  const collection = w.questionCollections![0];
  w = startRun(w, collection, "test", [collection.items[2]], 0, 5000);
  const runId = w.assessmentRuns!.at(-1)!.id;
  w = answerRun(w, runId, collection.items[2].id, ["b"], 5001);
  w = submitRun(w, runId, 5002);
  expect(learner(w)).toContain("1/3 tried questions correct on the latest answer (33%).");
  expect(objective(w, course)).toContain("Latest: 1/3 correct (33%)");
});

it("recomputes visible counts for changed and retired demands while preserving frozen attempts", () => {
  let { w, course } = fixture();
  const history = structuredClone(w.questionAttempts);
  w = { ...w, questionCollections: w.questionCollections!.map((c) => ({ ...c, items: c.items.map((q) => q.id === "accuracy-q0" ? { ...q, prompt: "Changed synthetic demand" } : q) })) };
  expect(learner(w)).toContain("0/1 tried questions correct on the latest answer (0%).");
  expect(learner(w)).toContain('<option value="correct">Correct last time (0)</option>');
  expect(objective(w, course)).toContain("Latest: 0/1 correct (0%)");
  w = setItemMeta(w, "accuracy-q1", { status: "retired" });
  expect(learner(w)).toContain("No current questions tried yet.");
  expect(learner(w)).toMatch(/<option value="any"[^>]*>All questions \(2\)<\/option>/);
  expect(objective(w, course)).toContain("No current answers");
  expect(w.questionAttempts).toEqual(history);
});
