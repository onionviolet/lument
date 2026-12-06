import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { addDateLine, captureSuggestions, detectDates, suggestCourse } from "./capture-suggest";
import { CaptureSuggestions } from "./CaptureSuggestions";
import type { Course } from "./model";

const course = (id: string, title: string): Course => ({ id, title, subject: "", description: "", objectives: [] });
const chin = course("chin", "CHIN 3101 · Advanced Mandarin");
const pol = course("pol", "POL 1005 · Introduction to Politics");
const free = course("free", "Everyday Chinese");
const courses = [chin, pol, free];
const now = new Date(2026, 11, 5); // Sat, Dec 5, 2026

describe("suggestCourse", () => {
  it("matches a course code in any field, with or without a space, ignoring case", () => {
    expect(suggestCourse(courses, { title: "chin 3101 reading" })?.courseId).toBe("chin");
    expect(suggestCourse(courses, { body: "see CHIN3101 notes" })?.courseId).toBe("chin");
    expect(suggestCourse(courses, { link: "https://example.com/pol-1005" })?.courseId).toBeUndefined();
    expect(suggestCourse(courses, { fileName: "POL 1005 week 3.pdf" })).toMatchObject({ courseId: "pol", code: "POL 1005", by: "code" });
  });
  it("matches the course name when no code appears", () => {
    expect(suggestCourse(courses, { body: "notes for advanced mandarin" })).toMatchObject({ courseId: "chin", by: "title" });
    expect(suggestCourse(courses, { title: "Everyday Chinese quiz" })).toMatchObject({ courseId: "free", by: "code" });
  });
  it("does not match inside longer words or numbers", () => {
    expect(suggestCourse(courses, { body: "CHIN 31012 and xPOL 1005" })).toBeUndefined();
  });
  it("suggests nothing for unrelated or empty text", () => {
    expect(suggestCourse(courses, { title: "Buy milk" })).toBeUndefined();
    expect(suggestCourse(courses, {})).toBeUndefined();
    expect(suggestCourse([], { title: "CHIN 3101" })).toBeUndefined();
  });
  it("suggests nothing when two courses match at the same strength", () => {
    expect(suggestCourse(courses, { body: "compare CHIN 3101 with POL 1005" })).toBeUndefined();
  });
  it("lets a code match outrank a name match", () => {
    expect(suggestCourse(courses, { body: "CHIN 3101 and introduction to politics" })?.courseId).toBe("chin");
  });
});

describe("detectDates", () => {
  const labels = (t: string, n = now) => detectDates({ body: t }, n).map((d) => d.iso);
  it("reads month-name, day-first, numeric and ISO forms", () => {
    expect(labels("due Dec 9")).toEqual(["2026-12-09"]);
    expect(labels("December 9, 2026")).toEqual(["2026-12-09"]);
    expect(labels("handout 9th Dec")).toEqual(["2026-12-09"]);
    expect(labels("quiz 12/9")).toEqual(["2026-12-09"]);
    expect(labels("12/9/26")).toEqual(["2026-12-09"]);
    expect(labels("2026-12-09")).toEqual(["2026-12-09"]);
  });
  it("labels with weekday, and adds the year only when it is not this year", () => {
    expect(detectDates({ body: "due Dec 9" }, now)[0]).toMatchObject({ label: "Wed, Dec 9", line: "Date mentioned: Wed, Dec 9, 2026" });
    expect(detectDates({ body: "Jan 5" }, now)[0]).toMatchObject({ iso: "2027-01-05", label: "Tue, Jan 5, 2027" });
  });
  it("rolls a past date without a year into next year, but today stays", () => {
    expect(labels("Dec 4")).toEqual(["2027-12-04"]);
    expect(labels("Dec 5")).toEqual(["2026-12-05"]);
    expect(labels("Jan 5", new Date(2026, 11, 31))).toEqual(["2027-01-05"]);
    expect(labels("Feb 29", new Date(2026, 11, 31))).toEqual(["2028-02-29"]); // next leap day
    expect(labels("Feb 29", new Date(2027, 11, 31))).toEqual(["2028-02-29"]);
  });
  it("keeps an explicit past year", () => {
    expect(labels("March 3, 2025")).toEqual(["2025-03-03"]);
  });
  it("rejects impossible dates and ambiguous or non-date numbers", () => {
    expect(labels("Feb 30")).toEqual([]);
    expect(labels("13/40")).toEqual([]);
    expect(labels("31/12")).toEqual([]);
    expect(labels("Dec 32")).toEqual([]);
    expect(labels("4/31/2026")).toEqual([]);
    expect(labels("ratio 1/2/3/4")).toEqual([]);
    expect(labels("https://example.com/2026/12/09/post")).toEqual([]);
    expect(labels("the page 3101 Decision")).toEqual([]);
    expect(labels("you may 3 times")).toEqual([]);
  });
  it("does not read relative phrases", () => {
    expect(labels("due next Tuesday or tomorrow")).toEqual([]);
  });
  it("returns distinct dates in text order, capped", () => {
    expect(labels("Dec 12, then 12/9, then Dec 9 and Dec 20 and Dec 21")).toEqual(["2026-12-12", "2026-12-09", "2026-12-20"]);
  });
  it("reads the title and body but not the link", () => {
    expect(detectDates({ title: "Exam Dec 9", link: "https://x.test/12/9" }, now)).toHaveLength(1);
  });
});

describe("captureSuggestions", () => {
  const text = { title: "CHIN 3101 reading", body: "due Dec 9" };
  it("offers a course chip only while no course is chosen", () => {
    expect(captureSuggestions(courses, text, { courseChosen: false, dismissed: [], now }).map((s) => s.kind)).toEqual(["course", "date"]);
    expect(captureSuggestions(courses, text, { courseChosen: true, dismissed: [], now }).map((s) => s.kind)).toEqual(["date"]);
  });
  it("hides a dismissed suggestion for the same text, and shows a new one", () => {
    const all = captureSuggestions(courses, text, { courseChosen: false, dismissed: [], now });
    const dismissed = [all[0].key];
    expect(captureSuggestions(courses, text, { courseChosen: false, dismissed, now }).map((s) => s.kind)).toEqual(["date"]);
    expect(captureSuggestions(courses, { ...text, body: "due Dec 10" }, { courseChosen: true, dismissed: [all[1].key], now })).toHaveLength(1);
  });
  it("returns nothing for plain text, so capture looks as before", () => {
    expect(captureSuggestions(courses, { title: "Idea", body: "think about it" }, { courseChosen: false, dismissed: [], now })).toEqual([]);
  });
});

describe("addDateLine", () => {
  it("appends a plain line once", () => {
    expect(addDateLine("", "Date mentioned: Wed, Dec 9, 2026")).toBe("Date mentioned: Wed, Dec 9, 2026");
    expect(addDateLine("due Dec 9 \n", "Date mentioned: Wed, Dec 9, 2026")).toBe("due Dec 9\nDate mentioned: Wed, Dec 9, 2026");
    const once = addDateLine("a", "L");
    expect(addDateLine(once, "L")).toBe(once);
  });
});

describe("CaptureSuggestions", () => {
  const suggestions = captureSuggestions(courses, { title: "CHIN 3101", body: "due Dec 9" }, { courseChosen: false, dismissed: [], now });
  it("names each action for assistive tech and follows the UI rules", () => {
    const html = renderToStaticMarkup(<CaptureSuggestions suggestions={suggestions} apply={() => {}} dismiss={() => {}} />);
    expect(html).toContain("Course: CHIN 3101?");
    expect(html).toContain("Date mentioned: Wed, Dec 9");
    expect(html).toContain('aria-label="Apply course suggestion CHIN 3101"');
    expect(html).toContain('aria-label="Dismiss course suggestion CHIN 3101"');
    expect(html).toContain('aria-label="Add date Wed, Dec 9 to note"');
    expect(html).not.toContain("title=");
    expect(html).toContain("data-tip=");
  });
  it("calls apply or dismiss with the chosen suggestion only on a press", () => {
    const apply = vi.fn(), dismiss = vi.fn();
    const tree = CaptureSuggestions({ suggestions, apply, dismiss }) as ReactElement<{ children: ReactElement[] }>;
    expect(apply).not.toHaveBeenCalled();
    const buttons: ReactElement<{ "aria-label": string; onClick: () => void }>[] = [];
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      const el = n as ReactElement<{ children?: unknown; "aria-label"?: string; onClick?: () => void }> | null;
      if (!el || typeof el !== "object" || !("props" in el)) return;
      if (el.type === "button") buttons.push(el as never);
      walk(el.props.children);
    };
    walk(tree);
    buttons.find((b) => b.props["aria-label"] === "Apply course suggestion CHIN 3101")!.props.onClick();
    expect(apply).toHaveBeenCalledWith(suggestions[0]);
    buttons.find((b) => b.props["aria-label"] === "Dismiss date Wed, Dec 9")!.props.onClick();
    expect(dismiss).toHaveBeenCalledWith(suggestions[1]);
  });
});
