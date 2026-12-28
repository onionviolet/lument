import { describe, expect, it, vi } from "vitest";
import { blank, newCard, newSet, type Course, type Workspace } from "./model";
import { createSession } from "./engine";
import { defaults } from "./model";
import { courseNext, type CourseActions } from "./course-next";

const now = new Date(2026, 11, 28, 15).getTime(), day = (n: number) => { const d = new Date(now + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const act = (): CourseActions => ({ resumeStudy: vi.fn(), resumeQuiz: vi.fn(), read: vi.fn(), practice: vi.fn(), review: vi.fn(), openGuide: vi.fn(), openObjectives: vi.fn(), addReading: vi.fn() });
const source = (id: string) => ({ id, title: "Reading " + id, location: "", author: "", kind: "text" as const, current: "r", missing: false, revisions: [{ id: "r", text: "words", original: "words", name: "a.txt", created: 1, modified: 1 }] });
function base(course: Partial<Course> = {}): [Workspace, Course] {
  const c: Course = { id: "c", title: "Synthetic course", subject: "", description: "", objectives: [], studySetIds: ["set"], ...course };
  const set = { ...newSet(), id: "set", title: "Synthetic set", cards: [{ ...newCard(), id: "k", term: "a", definition: "b" }] }, other = { ...set, id: "other", title: "Someone else's set", cards: [{ ...set.cards[0], id: "o" }] };
  return [{ ...blank(), courses: [c, { ...c, id: "d", studySetIds: ["other"] }], sets: [set, other], sources: [source("one"), source("two")] }, c];
}
const keys = (w: Workspace, c: Course) => courseNext(w, c, act(), now).rows.map((r) => r.key.split(":")[0]);

describe("what is next in a course", () => {
  it("offers a set and a way to add a reading when nothing is waiting", () => {
    const [w, c] = base(), actions = act(), got = courseNext(w, c, actions, now);
    expect(got.waiting).toBe(0); expect(got.rows.map((r) => r.key)).toEqual(["start-set", "start-add"]);
    const first = got.rows[0]; if (first.kind !== "read") first.run!(); expect(actions.practice).toHaveBeenCalledWith("set");
  });
  it("puts open work first, then readings due, then cards due, then the next class", () => {
    const item = (_: string, target: string, done = false) => ({ title: "Reading " + target, kind: "source" as const, target, done });
    const [w, c] = base({ readingSchedule: [{ id: "a", date: day(-1), topic: "", items: [item("1", "one")] }, { id: "b", date: day(2), topic: "", items: [item("2", "two")] }, { id: "c", date: day(9), topic: "", items: [item("3", "one")] }] as Course["readingSchedule"] });
    const full: Workspace = { ...w, courses: [c, w.courses[1]], sessions: [{ ...createSession(w, ["set"], "Learn", defaults), id: "s" }, { ...createSession(w, ["other"], "Learn", defaults), id: "theirs" }],
      reviews: ["k", "o"].map((cardId) => ({ cardId, revision: 1, correct: 1, wrong: 0, known: 0, streak: 1, due: now - 1, last: now - 9, interval: 1 })) };
    const rows = courseNext(full, c, act(), now).rows;
    expect(rows.map((r) => r.key.split(":")[0])).toEqual(["s", "read", "due", "read"]);
    expect(rows.flatMap((r) => r.kind === "read" ? [[r.reading.item.target, !!r.reading.later]] : [])).toEqual([["one", false], ["two", true]]);
  });
  it("skips a reading already ticked off", () => {
    const [w, c] = base({ readingSchedule: [{ id: "b", date: day(2), topic: "", items: [{ title: "Reading two", kind: "source", target: "two", done: true }] }] as Course["readingSchedule"] });
    expect(keys(w, c)).toEqual(["start-reading", "start-set"]);
  });
});
