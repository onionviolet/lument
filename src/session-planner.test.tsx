import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { answerRun, checkPractice, newItem, saveCollection, startRun, type ChoiceItem } from "./assessment";
import { newExamProfile, removeExamProfile, saveExamProfile, type ExamProfile } from "./exam-profile";
import { blank, type Workspace } from "./model";
import { planSessions, skippedProfiles } from "./session-planner";
import Today from "./TodayPage";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 5);
const from = "syllabus (synthetic)";
let n = 0;
const item = (): ChoiceItem => {
  n++;
  return { ...newItem({ id: "s", revision: "r1", title: "Synthetic s", excerpt: "SYNTHETIC." }), id: "q" + n, prompt: `SYNTHETIC stem ${n}?`,
    options: ["a", "b", "c", "d"].map((id) => ({ id, text: id + n, rationale: "synthetic" })), key: ["b"], explanation: "synthetic" };
};
function base(): { w: Workspace; qs: ChoiceItem[] } {
  let w = blank();
  w.sources = [{ id: "s", title: "Synthetic s", location: "synthetic", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: "SYNTHETIC.", original: "x", name: "s.txt", modified: 1, created: 1 }] }];
  const qs = [item(), item(), item()];
  w = saveCollection(w, { id: "c1", title: "Synthetic bank", items: qs, updated: 1 });
  return { w, qs };
}
function miss(w: Workspace, q: ChoiceItem) {
  const c = w.questionCollections![0];
  let next = startRun(w, c, "practice", [q]);
  const run = next.assessmentRuns!.at(-1)!.id;
  next = answerRun(next, run, q.id, ["d"]);
  return checkPractice(next, run, q.id);
}
const profile = (id: string, title: string, start: string, points?: number): ExamProfile => ({
  ...newExamProfile(title, undefined, 1, id),
  window: { value: { start }, from },
  parts: [{ id: "p", label: "Part", format: { unknown: true }, count: { unknown: true }, points: points === undefined ? { unknown: true } : { value: points, from } }],
});

describe("session planner (XR5)", () => {
  it("proposes the sooner exam first and says why, with no readiness number", () => {
    let { w, qs } = base();
    w = miss(w, qs[0]);
    w = saveExamProfile(w, profile("late", "SYNTHETIC final", "2026-12-20", 100), 1);
    w = saveExamProfile(w, profile("soon", "SYNTHETIC quiz", "2026-12-06"), 1);
    const plans = planSessions(w, NOW);
    expect(plans.map((p) => p.profile.id)).toEqual(["soon", "late"]);
    expect(plans[0].why).toBe("Exam tomorrow. 1 missed question, 2 questions not tried yet.");
    expect(plans[1].why).toBe("Exam in 15 days. 1 missed question, 2 questions not tried yet; the profile lists 100 points.");
    expect(plans.map((p) => p.why).join(" ")).not.toMatch(/%|ready|readiness|score/i);
  });
  it("on the same day, more owed work comes first, then more points", () => {
    let { w } = base();
    w = saveExamProfile(w, profile("a", "SYNTHETIC A", "2026-12-08", 10), 1);
    w = saveExamProfile(w, profile("b", "SYNTHETIC B", "2026-12-08", 50), 1);
    expect(planSessions(w, NOW).map((p) => p.profile.id)).toEqual(["b", "a"]);
  });
  it("leaves out past, ongoing and undated exams, and removing a profile removes its proposal", () => {
    let { w } = base();
    w = saveExamProfile(w, profile("past", "SYNTHETIC past", "2026-12-01"), 1);
    w = saveExamProfile(w, profile("now", "SYNTHETIC now", "2026-12-05"), 1);
    w = saveExamProfile(w, { ...newExamProfile("SYNTHETIC undated", undefined, 1, "undated") }, 1);
    w = saveExamProfile(w, profile("next", "SYNTHETIC next", "2026-12-09"), 1);
    expect(planSessions(w, NOW).map((p) => p.profile.id)).toEqual(["next"]);
    expect(planSessions(removeExamProfile(w, "next"), NOW)).toEqual([]);
  });
  it("shows on Today with a Rehearse button", () => {
    let { w } = base();
    w = saveExamProfile(w, profile("soon", "SYNTHETIC quiz", "2026-12-06"), 1);
    const noop = () => {};
    const html = renderToStaticMarkup(<Today w={w} now={NOW} enabled read={noop} openNote={noop} openSchedule={noop} markRead={noop}
      resumeStudy={noop} resumeQuiz={noop} review={noop} browse={noop} openLibrary={noop} openPracticeQuestions={noop} startMixedQuestions={noop} add={noop} rehearse={noop} />);
    expect(html).toContain('<h2 id="today-plans">Before your exams</h2>');
    expect(html).toContain("Rehearse SYNTHETIC quiz");
    expect(html).toContain("Exam tomorrow.");
  });
  describe("skipped profiles say why", () => {
    const reasons = (w: Workspace) => skippedProfiles(w, NOW).map((x) => x.reason);
    it("names a profile with no date", () => {
      const { w } = base();
      const next = saveExamProfile(w, newExamProfile("Midterm", undefined, 1, "m"), 1);
      expect(reasons(next)).toEqual(["Midterm: no date set. Add one to get a suggestion."]);
      expect(skippedProfiles(next, NOW)[0]).toMatchObject({ kind: "no-date", canEdit: true });
    });
    it("names a date that has passed", () => {
      const { w } = base();
      const next = saveExamProfile(w, profile("p", "Quiz 1", "2026-12-01"), 1);
      expect(reasons(next)).toEqual(["Quiz 1: the exam date has passed, so practice suggestions pause."]);
      expect(skippedProfiles(next, NOW)[0]).toMatchObject({ kind: "passed", canEdit: true });
    });
    it("names a window that has started and not ended", () => {
      const { w } = base();
      const next = saveExamProfile(w, profile("s", "Final", "2026-12-05"), 1);
      expect(reasons(next)).toEqual(["Final: the exam window has started, so practice suggestions pause."]);
      expect(skippedProfiles(next, NOW)[0]).toMatchObject({ kind: "started", canEdit: false });
    });
    it("names a profile whose course was removed", () => {
      const { w } = base();
      const next = saveExamProfile(w, { ...profile("g", "Orphan", "2026-12-09"), courseId: "gone" }, 1);
      expect(reasons(next)).toEqual(["Orphan: its course was removed. Pick another to get a suggestion."]);
    });
    it("names a profile with nothing missed or untried", () => {
      const w = saveExamProfile(blank(), profile("n", "Quiz 2", "2026-12-09"), 1);
      expect(reasons(w)).toEqual(["Quiz 2: nothing missed or untried right now."]);
      expect(skippedProfiles(w, NOW)[0]).toMatchObject({ kind: "nothing-owed", canEdit: false });
    });
    it("lists nothing for a profile that gets a suggestion, and nothing with no profiles", () => {
      const { w } = base();
      expect(skippedProfiles(w, NOW)).toEqual([]);
      expect(skippedProfiles(saveExamProfile(w, profile("ok", "Next", "2026-12-09"), 1), NOW)).toEqual([]);
    });
    it("renders on Today with an Edit profile action, and not at all with no profiles", () => {
      const noop = () => {};
      const view = (x: Workspace) => renderToStaticMarkup(<Today w={x} now={NOW} enabled read={noop} openNote={noop} openSchedule={noop} markRead={noop}
        resumeStudy={noop} resumeQuiz={noop} review={noop} browse={noop} openLibrary={noop} openPracticeQuestions={noop} startMixedQuestions={noop} add={noop} rehearse={noop} editProfile={noop} />);
      const { w } = base();
      const html = view(saveExamProfile(w, newExamProfile("Midterm", undefined, 1, "m"), 1));
      expect(html).toContain("Midterm: no date set. Add one to get a suggestion.");
      expect(html).toContain("Edit profile");
      expect(view(w)).not.toContain("Before your exams");
    });
  });
});
