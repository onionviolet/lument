import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import QuizHub from "./QuizHub";
import { Sources } from "./Library";
import { demo } from "./demo";

const noop = () => {};
describe("fresh learner entry paths", () => {
  it("defaults to general practice while retaining an explicit EMT target", () => {
    const html = renderToStaticMarkup(<QuizHub w={demo()} change={noop} openSource={noop}
      openQuestions={noop} generateChapter={noop} openCourse={noop} browseSets={noop} notify={noop} />);
    expect(html).toContain("Practice study sets");
    expect(html).toContain("Create questions from material");
    expect(html).toContain("EMT · AAOS chapters and NREMT exam tools");
    expect(html).not.toContain('aria-label="Chapter practice"');
    expect(html).not.toContain("Start mock exam");
  });
  it("opens existing sources when there are no notes, without hiding their contents behind an empty note screen", () => {
    const html = renderToStaticMarkup(<Sources w={demo()} change={noop} open={noop} notify={noop}
      createCards={noop} createQuestions={noop} assist={noop} />);
    expect(html).toContain("Derivatives, from first principles");
    expect(html).not.toContain("Start with a note");
  });
  it("keeps reading visible and source revision maintenance collapsed", () => {
    const w = demo();
    const html = renderToStaticMarkup(<Sources w={w} selected={w.sources[0].id} change={noop} open={noop} notify={noop}
      createCards={noop} createQuestions={noop} assist={noop} />);
    expect(html).toContain("Rate of change");
    expect(html).toMatch(/<details class="panel source-meta"><summary>Source details and revisions/);
    expect(html).not.toContain("Chinese reading aid");
  });
  it("keeps an older-revision warning outside the collapsed source details", () => {
    const w = demo();
    const source = w.sources[0];
    const old = { ...source.revisions[0], id: "old-revision" };
    source.revisions.unshift(old);
    const html = renderToStaticMarkup(<Sources w={w} selected={source.id} initialRevision={old.id} change={noop} open={noop} notify={noop}
      createCards={noop} createQuestions={noop} assist={noop} />);
    expect(html.indexOf("Reading a preserved older revision")).toBeLessThan(html.indexOf('class="panel source-meta"'));
    expect(html).toContain("Read current revision");
  });

});

describe("empty states name their next action", () => {
  const empty = () => ({ ...demo(), sets: [], sources: [], notes: [], courses: [], sessions: [] });
  it("Today with nothing queued points to Quick capture, or to sets once one exists", async () => {
    const Today = (await import("./TodayPage")).default;
    const props = { now: 100 * 86_400_000, enabled: true, read: noop, openNote: noop, openSchedule: noop, markRead: noop,
      resumeStudy: noop, resumeQuiz: noop, review: noop, browse: noop, add: noop };
    const none = renderToStaticMarkup(<Today w={empty()} {...props} />);
    expect(none).toContain("Nothing is due yet.");
    expect(none).toMatch(/<button class="primary small"[^>]*>Quick capture/);
    const withSet = renderToStaticMarkup(<Today w={{ ...empty(), sets: demo().sets.slice(0, 1) }} {...props} />);
    expect(withSet).toMatch(/<button class="primary small"[^>]*>Browse study sets/);
  });
  it("the Sources library offers Add a source when it holds none", () => {
    const base = demo();
    const html = renderToStaticMarkup(<Sources w={{ ...base, sources: [], notes: [] }} activeCourseId={base.courses[0].id} change={noop} open={noop} notify={noop}
      createCards={noop} createQuestions={noop} assist={noop} />);
    expect(html).toContain("No sources for this course");
    expect(html).toContain("Add a source");
  });
  it("Exam profiles say what a profile is and make the first one the main action", async () => {
    const ExamProfiles = (await import("./ExamProfiles")).default;
    const html = renderToStaticMarkup(<ExamProfiles w={empty()} change={noop} choice="none" choose={noop} blocked={false} />);
    expect(html).toContain("No profile saved yet.");
    expect(html).toMatch(/<button class="primary"[^>]*>New exam profile/);
  });
});
