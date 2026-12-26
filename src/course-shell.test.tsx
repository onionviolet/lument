import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { courseTab, courseTabsFor } from "./course-tabs";
import { parseHash, routes, toHash, isNewPlace, verbs, hubTabOf } from "./routes";
import { readNavigation } from "./course-workspace";
import { blank, type Course, type Page } from "./model";
import { importGuide } from "./guide";
import { CourseGuide, StudyGuides } from "./StudyGuides";
import type { StudySheet } from "./study-sheet";

const sheet = (): StudySheet => JSON.parse(readFileSync("studio/examples/number-theory-review.sheet.json", "utf8"));
const course = (id: string, title: string): Course =>
  ({ id, title, subject: "Synthetic", description: "", objectives: [] } as unknown as Course);
const noop = () => {};

describe("course tabs", () => {
  it("opens on Guide when the course has a guide and Overview otherwise", () => {
    expect(courseTabsFor(true)).toEqual(["Guide", "Readings", "Cards", "Quizzes", "More"]);
    expect(courseTabsFor(false)).toEqual(["Overview", "Readings", "Cards", "Quizzes", "More"]);
    expect(courseTab(undefined, true)).toBe("Guide");
    expect(courseTab("Overview", true)).toBe("Guide");
    expect(courseTab("Guide", false)).toBe("Overview");
  });
  it("maps every older tab name onto a section", () => {
    expect(courseTab("Reading schedule", false)).toBe("Readings");
    expect(courseTab("Sources & notes", true)).toBe("Readings");
    expect(courseTab("Practice & questions", false)).toBe("Quizzes");
    expect(courseTab("Lessons & artifacts", false)).toBe("More");
    expect(courseTab("Websites", true)).toBe("More");
    expect(courseTab("Unknown", false)).toBe("Overview");
  });
  afterEach(() => { delete (globalThis as { localStorage?: Storage }).localStorage; });
  it("keeps saved older and newer tab names on this device", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    });
    localStorage.setItem("lumen.navigation.v1", JSON.stringify({
      pins: [], positions: {}, tabs: { a: "Practice & questions", b: "Cards", c: "Bogus" },
    }));
    expect(readNavigation().tabs).toEqual({ a: "Practice & questions", b: "Cards" });
  });
});

describe("routes after the two-door change", () => {
  const ids: Page[] = ["home", "decks", "sets", "courses", "quiz", "questions", "guides", "sources", "reader", "stats", "ai", "set", "editor", "setup", "study", "settings", "trash"];
  it("still parses every older #page= link", () => {
    for (const page of ids) {
      const parsed = parseHash(`#page=${page}`);
      expect(parsed).toEqual({ kind: "position", position: { page } });
      expect(routes[page]).toBeDefined();
    }
  });
  it("puts Cards and Questions in Practice, and making material in Library", () => {
    expect(verbs.find((v) => v.id === "practice")!.tabs).toEqual(["sets", "quiz"]);
    expect(verbs.find((v) => v.id === "library")!.tabs).toEqual(["sources", "reader", "questions", "guides"]);
    expect(routes.sets.label).toBe("Cards");
    expect(routes.quiz.label).toBe("Questions");
    // Every page still belongs to a verb, so the sidebar can mark where you are.
    for (const page of ["decks", "questions", "guides", "ai"] as Page[]) expect(verbs.some((v) => v.pages.includes(page))).toBe(true);
    expect(hubTabOf("decks")).toBe("sets");
  });
  it("round-trips a guide item on the course page and the guides page", () => {
    const inCourse = { page: "courses", courseId: "c1", guideId: "g1", guideBlock: "q3" };
    expect(toHash(inCourse)).toBe("#page=courses&course=c1&guide=g1&block=q3");
    expect(parseHash(toHash(inCourse))).toEqual({ kind: "position", position: inCourse });
    const loose = { page: "guides", guideId: "g1", guideBlock: "q3" };
    expect(parseHash(toHash(loose))).toEqual({ kind: "position", position: loose });
    // A block needs its guide, and guide fields belong only to guide pages.
    expect(toHash({ page: "guides", guideBlock: "q3" })).toBe("#page=guides");
    expect(toHash({ page: "sources", guideId: "g1" })).toBe("#page=sources");
    expect(isNewPlace({ page: "guides", guideId: "g1" }, { page: "guides", guideId: "g1", guideBlock: "q3" })).toBe(true);
  });
});

describe("course guide tab", () => {
  function withGuide(courseId?: string) {
    const w = blank();
    w.courses = [course("c1", "SYN 101 · Synthetic course")];
    return importGuide(w, sheet(), { now: 1, courseId }).workspace;
  }
  it("shows the course's guide and names an item missing from this revision", () => {
    const w = withGuide("c1");
    const first = sheet().questions[0].id;
    const ok = renderToStaticMarkup(<CourseGuide w={w} change={noop} record={noop} course={w.courses[0]} choose={noop} block={first} guideId={w.guides![0].id} />);
    expect(ok).toContain(`id="guide-item-${first}"`);
    expect(ok).not.toContain("← All study guides");
    expect(ok).toMatch(/<h2 id="guide-title">/);
  });
  it("lists guides in no course apart from guides that open in their course", () => {
    let w = withGuide("c1");
    w = importGuide(w, { ...sheet(), title: "SYNTHETIC loose guide" }, { now: 2 }).workspace;
    const html = renderToStaticMarkup(<StudyGuides w={w} change={noop} record={noop} changeLatest={() => undefined} openInCourse={noop} />);
    expect(html.indexOf("Guides in no course")).toBeLessThan(html.indexOf("SYNTHETIC loose guide"));
    expect(html).toContain("Guides in your courses");
    expect(html).toContain("Preview a study sheet without importing");
  });
});
