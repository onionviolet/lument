import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { localClassDate } from "./reading-schedule";
import { ReadingProgress } from "./ReadingProgress";
import Today from "./TodayPage";

describe("assigned reading progress", () => {
  it("words each state and fills the bar by pages passed", () => {
    const fresh = renderToStaticMarkup(<ReadingProgress scope="PDF pp. 1-10." pages={20} />);
    expect(fresh).toContain("10 pages, not started");
    expect(fresh).toContain("width:0%");
    const midway = renderToStaticMarkup(<ReadingProgress scope="PDF pp. 1-10." pages={20} resume={6} />);
    expect(midway).toContain("5 of 10 pages left");
    expect(midway).toContain("width:50%");
    expect(renderToStaticMarkup(<ReadingProgress scope="PDF p. 3." pages={20} resume={9} />))
      .toContain("Past the last assigned page");
    expect(renderToStaticMarkup(<ReadingProgress scope="Printed pp. 3-5." pages={20} resume={4} />)).toBe("");
    expect(renderToStaticMarkup(<ReadingProgress scope="PDF pp. 1-10." />)).toBe("");
  });

  it("shows on Today for an unread PDF reading and not for a read one", () => {
    const w = blank();
    const item = (title: string, done: boolean) =>
      ({ kind: "source", target: "s1", title, scope: "PDF pp. 2-4.", done });
    w.sources = [{
      id: "s1", title: "Reading", current: "r1",
      revisions: [{ id: "r1", extraction: { pages: Array.from({ length: 6 }, (_, i) => ({ number: i + 1, text: "" })) } }],
    }] as any;
    w.courses = [{
      id: "c1", title: "POL",
      readingSchedule: [{ id: "d1", date: localClassDate(), topic: "Now", items: [item("Open", false), item("Finished", true)] }],
    }] as any;
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Today w={w} now={Date.now()} enabled read={noop} openNote={noop} openSchedule={noop}
        markRead={noop} resumeStudy={noop} resumeQuiz={noop} review={noop} add={noop} browse={noop} openLibrary={noop} openPracticeQuestions={noop} startMixedQuestions={noop} />,
    );
    expect(html.match(/reading-progress-bar/g)).toHaveLength(1);
    expect(html).toContain("3 pages, not started");
  });
});
