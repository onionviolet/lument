import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, newSet, type Course } from "./model";
import { LocationBar } from "./LocationBar";
import { courseCode, courseIndex } from "./course-index";

const course = (id: string, title: string, studySetIds: string[] = []): Course =>
  ({ id, title, subject: "Synthetic", objectives: [], studySetIds } as unknown as Course);
const noop = () => {};

describe("course index", () => {
  it("finds the course that owns a set and leaves loose sets out", () => {
    const w = blank();
    const linked = { ...newSet(), id: "linked", title: "SYNTHETIC linked" };
    const loose = { ...newSet(), id: "loose", title: "SYNTHETIC loose" };
    w.sets = [linked, loose];
    w.courses = [course("c1", "SYN 101 · Synthetic course", ["linked"])];
    const index = courseIndex(w);
    expect(index.ofSet.get("linked")?.id).toBe("c1");
    expect(index.ofSet.has("loose")).toBe(false);
  });
  it("shortens a coded title to its code", () => {
    expect(courseCode({ title: "SYN 101 · Synthetic course" })).toBe("SYN 101");
    expect(courseCode({ title: "Synthetic course without code here" })).toBe("Synthetic course without");
  });
});

describe("location bar", () => {
  it("names course, section and item, with the other sections one click away", () => {
    const html = renderToStaticMarkup(<LocationBar course={course("c1", "SYN 101 · Synthetic course")} page="set"
      item="SYNTHETIC linked" enabled openTab={noop} />);
    expect(html).toContain(">SYN 101</button>");
    expect(html).toContain(">Cards</button>");
    expect(html).toContain('aria-current="page" class="location-item">SYNTHETIC linked');
    expect(html).toMatch(/Other course sections.*Readings.*Quizzes/);
  });
  it("marks the course tab as the current place on the course page", () => {
    const html = renderToStaticMarkup(<LocationBar course={course("c1", "SYN 101 · Synthetic course")} page="courses"
      tab="Sources & notes" enabled openTab={noop} />);
    expect(html).toContain('<span aria-current="page">Readings</span>');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain("Other course sections");
  });
});
