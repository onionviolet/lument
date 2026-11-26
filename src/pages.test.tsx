import { expect, it, vi } from "vitest";
const evaluated = vi.hoisted(() => [] as string[]);
vi.mock("./QuizHub", () => { evaluated.push("quiz"); return { default: () => null }; });
vi.mock("./CourseHome", () => { evaluated.push("course-home"); return { CourseHome: () => null }; });
vi.mock("./Courses", () => { evaluated.push("courses"); return { Courses: () => null }; });
vi.mock("./Assessments", () => { evaluated.push("questions"); return { default: () => null }; });

it("keeps route modules unevaluated until intent, shares in-flight warming and distinguishes course home from list", async () => {
  const { preloadPage } = await import("./pages");
  await preloadPage("home");
  await preloadPage("sets");
  expect(evaluated).toEqual([]);
  const first = preloadPage("quiz"), concurrent = preloadPage("quiz");
  expect(first).toBe(concurrent);
  await first;
  await preloadPage("quiz");
  expect(evaluated).toEqual(["quiz"]);
  await preloadPage("courses", "saved-course");
  expect(evaluated).toEqual(["quiz", "course-home"]);
  await preloadPage("courses");
  expect(evaluated).toEqual(["quiz", "course-home", "courses"]);
  expect(evaluated).not.toContain("questions");
});
