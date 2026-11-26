import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import LearnerPractice from "./LearnerPractice";
import { blank } from "./model";
import { newItem } from "./assessment";
import { saveCourseGraph } from "./course-graph";
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const w = blank();
  const source = { id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic" };
  const q = { ...newItem(source), id: "q", prompt: "Synthetic question", options: [{ id: "a", text: "Alpha", rationale: "Supported" }, { id: "b", text: "Beta", rationale: "Wrong" }], key: ["a"] };
  w.sources = [{ id: "s", title: "Synthetic", author: "fixture", location: "", kind: "text", current: "r", missing: false, revisions: [{ id: "r", name: "fixture.txt", text: "Synthetic", original: "Synthetic", created: 1, modified: 1 }] }];
  w.courses = [{ id: "course", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] }, { id: "empty", title: "Empty course", subject: "Fixture", description: "", objectives: [] }];
  w.questionCollections = [{ id: "c", title: "Synthetic collection", items: [q], updated: 1 }];
  return saveCourseGraph(w, w.courses[0], { units: [{ id: "u", title: "Unit", objectiveIds: ["o"] }], objectives: [{ id: "o", title: "Synthetic objective", sourceId: "s", sourceRevision: "r" }], prerequisites: {}, artifacts: {} });
}
function render(selection: object) {
  vi.stubGlobal("sessionStorage", { getItem: () => JSON.stringify({ selection, count: 2, mode: "test", minutes: 7 }) });
  return renderToStaticMarkup(<LearnerPractice w={fixture()} blocked={false} launch={() => {}} />);
}
it("offers a nearby reset for a narrowed zero-match course while retaining explicit session choices", () => {
  const html = render({ courseId: "course", collectionId: "c", query: "missing", history: "missed", starred: true, shuffle: false });
  expect(html).toContain("Reset question filters");
  expect(html).toContain("Show all reviewed questions in Synthetic course.");
  expect(html).not.toContain("Clear question filters");
  expect(html).toContain('aria-label="Session question preview"');
  expect(html).not.toContain(">Use all courses</button>");
  expect(html).toContain('<option value="course" selected="">');
  expect(html).toContain('<option value="test" selected="">');
  expect(html).toContain('value="7"');
});
it("offers explicit all-course recovery only for empty or unavailable course scope", () => {
  for (const courseId of ["empty", "removed-course"]) {
    const html = render({ courseId, history: "any", shuffle: false });
    expect(html).toContain(">Use all courses</button>");
    expect(html).not.toContain(">Reset question filters</button>");
  }
  expect(render({ courseId: "course", history: "any" })).not.toContain('aria-label="Recover question selection"');
});

it("restores a missing saved collection as an empty scope until the learner clears it", () => {
  const html = render({ courseId: "course", collectionId: "no-longer-in-library" });
  expect(html).toContain("No available questions in the saved collection");
  expect(html).toContain("0 matching reviewed questions");
  expect(html).toContain("Reset question filters");
  expect(html).toContain('<option value="course" selected="">');
});
