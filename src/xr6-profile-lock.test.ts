import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideLock, importGuide } from "./guide";
import { newExamProfile, profileWindow, removeExamProfile, saveExamProfile, type ExamProfile } from "./exam-profile";
import { guideReturns } from "./guide-progress";
import { blank, type Workspace } from "./model";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const read = (p: string) => readFileSync(p, "utf8");
function courseGuide(): Workspace {
  const w0 = blank();
  w0.courses = [{ id: "c-syn", title: "SYNTHETIC course", subject: "", description: "", objectives: [] } as Workspace["courses"][number]];
  const sheet = JSON.parse(read("studio/examples/number-theory-review.sheet.json"));
  const w = importGuide(w0, sheet, { now: at(2026, 12, 1), review: { name: "number-theory-review.md", text: read("studio/examples/number-theory-review.md") }, courseId: "c-syn" } as never).workspace;
  w.guides = w.guides!.map((g) => ({ ...g, courseId: "c-syn" }));
  return w;
}
const profile = (window: ExamProfile["window"], duration: ExamProfile["durationMinutes"] = { unknown: true }) =>
  ({ ...newExamProfile("SYNTHETIC midterm", "c-syn", 1, "p1"), window, durationMinutes: duration });
const from = "syllabus (synthetic)";

describe("XR6: exam profile windows lock the course's guides", () => {
  it("a dated window with an end runs from the start day through the end day", () => {
    const win = profileWindow(profile({ value: { start: "2026-12-10", end: "2026-12-11" }, from }))!;
    expect([win.start, win.end]).toEqual([at(2026, 12, 10), at(2026, 12, 12)]);
  });
  it("no end: start plus a known duration when the start has a time", () => {
    const win = profileWindow(profile({ value: { start: "2026-12-10T09:00" }, from }, { value: 90, from }))!;
    expect([win.start, win.end]).toEqual([at(2026, 12, 10, 9), at(2026, 12, 10, 10, 30)]);
  });
  it("no end and no time or duration: through the end of the start day, never open-ended", () => {
    expect(profileWindow(profile({ value: { start: "2026-12-10" }, from }, { value: 90, from }))!.end).toBe(at(2026, 12, 11));
    expect(profileWindow(profile({ value: { start: "2026-12-10T09:00" }, from }))!.end).toBe(at(2026, 12, 11));
  });
  it("an unknown window locks nothing", () => {
    expect(profileWindow(profile({ unknown: true }))).toBeUndefined();
  });
  it("locks at the start, unlocks at the end, and lifts when the profile is removed", () => {
    let w = courseGuide();
    const g = () => w.guides![0];
    w = saveExamProfile(w, profile({ value: { start: "2026-12-10T09:00" }, from }, { value: 90, from }), 1);
    expect(guideLock(w, g(), at(2026, 12, 10, 8, 59))).toBeUndefined();
    expect(guideLock(w, g(), at(2026, 12, 10, 9))?.label).toBe("SYNTHETIC midterm");
    expect(guideLock(w, g(), at(2026, 12, 10, 10, 29))).toBeDefined();
    expect(guideLock(w, g(), at(2026, 12, 10, 10, 30))).toBeUndefined();
    w = removeExamProfile(w, "p1");
    expect(guideLock(w, g(), at(2026, 12, 10, 9, 30))).toBeUndefined();
  });
  it("a profile for another course, or a guide with no course, is not locked", () => {
    let w = courseGuide();
    w = saveExamProfile(w, { ...profile({ value: { start: "2026-12-10" }, from }), courseId: "other" }, 1);
    expect(guideLock(w, w.guides![0], at(2026, 12, 10, 12))).toBeUndefined();
    expect(guideLock(w, { ...w.guides![0], courseId: undefined }, at(2026, 12, 10, 12))).toBeUndefined();
  });
  it("Today leaves out a guide locked by a profile window", () => {
    let w = courseGuide();
    const g = w.guides![0];
    w = { ...w, guideAttempts: [{ id: "a1", guideId: g.id, revisionId: g.current, itemId: "Q1", surface: "guide", mode: "practice", part: "check", response: ["x"], correct: false, mark: "computed-key", scored: true, assisted: false, time: at(2026, 12, 8, 12) }] };
    expect(guideReturns(w, at(2026, 12, 10, 12))).toHaveLength(1);
    w = saveExamProfile(w, profile({ value: { start: "2026-12-10" }, from }), 1);
    expect(guideReturns(w, at(2026, 12, 10, 12))).toEqual([]);
  });
});
