import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CoursePractice } from "./CoursePractice";
import { blank, type Course, type Workspace } from "./model";
import { newItem, saveCollection, setItemMeta, startRun } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { coursePractice } from "./course-practice";
import { reviewedObjectiveLink } from "./emt-objectives";

const noop = () => {};
function fixture(linked = true) {
  let w = blank();
  const text = "Synthetic objective: add two values.";
  const course: Course = { id: "synthetic-course", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] };
  w.courses = [course];
  w.sources = [{ id: "synthetic-source", title: "Synthetic source", author: "fixture", location: "", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", name: "synthetic.txt", text, original: text, created: 1, modified: 1 }] }];
  const q = { ...newItem({ id: "synthetic-source", revision: "r1", title: "Synthetic source", excerpt: text }),
    id: "synthetic-question", prompt: "Add two values", key: ["a"],
    options: [{ id: "a", text: "4", rationale: "Synthetic correct." }, { id: "b", text: "5", rationale: "Synthetic distractor." }],
    explanation: "Synthetic explanation.", meta: { status: "reviewed" as const, keyOrigin: "learner" as const } };
  w = saveCollection(w, { id: "synthetic-questions", title: "Synthetic questions", items: [q], updated: 1 });
  w = saveCourseGraph(w, course, { units: [{ id: "synthetic-unit", title: "Synthetic unit", objectiveIds: ["synthetic-objective"] }],
    objectives: [{ id: "synthetic-objective", title: "Add two values", sourceId: "synthetic-source", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
  if (linked) {
    const objective = coursePractice(w, course)[0].objectives[0];
    const p = objective.available[0];
    w = setItemMeta(w, q.id, { objectiveLinks: [reviewedObjectiveLink(p, objective.objective, objective.source!.id, objective.revision!.id)] });
  }
  return { w, course };
}
function render(w: Workspace, course: Course) {
  return renderToStaticMarkup(<CoursePractice w={w} course={course} change={noop} read={noop} generate={noop} />);
}

it("shows a specific reviewed objective, its selection reason and a direct practice action while retaining the picker", () => {
  const { w, course } = fixture();
  const html = render(w, course);
  expect(html).toContain('aria-label="Recommended objective practice"');
  expect(html).toContain("<strong>Add two values</strong>");
  expect(html).toContain("Start recommended practice (1)");
  expect(html).toContain("1 reviewed linked question");
  expect(html).toContain("1 current question not tried yet.");
  expect(html).toContain('aria-label="Course practice objective"');
});

it("offers the unfinished course run instead of starting duplicate recommended work", () => {
  let { w, course } = fixture();
  const items = w.questionCollections![0].items;
  w = startRun(w, { id: `course-practice:${course.id}`, title: "Synthetic saved objective session", items, updated: 1 }, "practice", items);
  const html = render(w, course);
  expect(html).toContain("Resume course practice");
  expect(html).toContain("Synthetic saved objective session");
  expect(html).not.toContain("Start recommended practice");
});

it("keeps suggestions out of the recommended action until their objective link is reviewed", () => {
  const { w, course } = fixture(false);
  const html = render(w, course);
  expect(html).not.toContain("Start recommended practice");
  expect(html).toContain("Choose an objective below to inspect or review its question links.");
  expect(html).toContain('aria-label="Course practice objective"');
});

it("disables the recommendation while a test is open", () => {
  let { w, course } = fixture();
  const collection = w.questionCollections![0];
  w = startRun(w, collection, "test", collection.items);
  expect(render(w, course)).toContain('<button class="primary" disabled="">Start recommended practice (1)</button>');
});

it("restores manual setup and labels an obsolete saved objective without launching unavailable matches", () => {
  const { w, course } = fixture();
  let setup = { objective: "synthetic-objective", history: "new", length: "1", shuffle: true };
  vi.stubGlobal("sessionStorage", { getItem: () => JSON.stringify(setup) });
  try {
    const html = render(w, course);
    expect(html).toContain('value="synthetic-objective" selected=""');
    expect(html).toContain('aria-label="Course practice session size"');
    expect(html).toContain('value="1"');
    expect(html).toContain('type="checkbox" checked=""');
    expect(html).toContain('1 question in this session from 1 matching reviewed links.');
    setup = { ...setup, objective: "deleted-objective" };
    const obsolete = render(w, course);
    expect(obsolete).toContain("The saved objective is no longer available");
    expect(obsolete).not.toContain("Practice reviewed questions (");
  } finally { vi.unstubAllGlobals(); }
});
