import { describe, expect, it } from "vitest";
import { courseGuides, hasCourseGuide } from "./StudyGuides";

const g = (id: string, courseId: string, updated: number) => ({ id, courseId, updated }) as never;

describe("course guide predicate", () => {
  const w = { guides: [g("a", "c1", 1), g("b", "c1", 5), g("c", "c2", 3)] };
  it("finds a course with guides, newest first", () => {
    expect(hasCourseGuide(w, "c1")).toBe(true);
    expect(courseGuides(w, "c1").map((x) => x.id)).toEqual(["b", "a"]);
  });
  it("reports no guide for a course without one or a workspace without guides", () => {
    expect(hasCourseGuide(w, "c3")).toBe(false);
    expect(courseGuides(w, "c3")).toEqual([]);
    expect(hasCourseGuide({ guides: undefined }, "c1")).toBe(false);
  });
});
