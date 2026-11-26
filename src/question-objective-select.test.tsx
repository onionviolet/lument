import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, type Course } from "./model";
import { saveCourseGraph } from "./course-graph";
import { QuestionObjectiveSelect } from "./QuestionObjectiveSelect";

it("shows a saved graph objective with course context, warns on stale/missing resources and preserves unavailable IDs", () => {
  let w = blank();
  const course: Course = { id: "synthetic-course", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] };
  w.courses = [course];
  w.sources = [{ id: "s", title: "Synthetic", author: "Fixture", location: "", kind: "text", current: "r2", missing: false,
    revisions: ["r1", "r2"].map((id) => ({ id, text: "Fixture", original: "Fixture", name: "fixture.txt", created: 1, modified: 1 })) }];
  w = saveCourseGraph(w, course, { units: [{ id: "unit", title: "Synthetic unit", objectiveIds: ["graph-objective"] }], objectives: [
    { id: "graph-objective", title: "Synthetic graph objective", sourceId: "s", sourceRevision: "r1" },
  ], prerequisites: {}, artifacts: {} });
  const render = (current: typeof w, value: string) => renderToStaticMarkup(<QuestionObjectiveSelect w={current} value={value} change={() => {}} />);
  expect(render(w, "graph-objective")).toContain('<option value="graph-objective" selected="">Synthetic course · Synthetic graph objective · stale source revision</option>');
  expect(render({ ...w, sources: [] }, "graph-objective")).toContain("Synthetic graph objective · unavailable resource");
  expect(render(w, "unavailable-id")).toContain('<option value="unavailable-id" disabled="" selected="">Unavailable objective (unavailable-id)</option>');
  expect(render(w, "unavailable-id")).not.toContain('<option value="" selected="">');
});
