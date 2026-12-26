import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ActivityPage from "./ActivityPage";
import { importGuide, itemView, policyFor, progressFor, recordAttempt, currentRevision } from "./guide";
import { guideRows } from "./guide-progress";
import { blank, type Workspace } from "./model";
import type { StudySheet } from "./study-sheet";

const read = (p: string) => readFileSync(p, "utf8");
const T0 = Date.UTC(2026, 11, 4, 12);
function imported() {
  const sheet: StudySheet = JSON.parse(read("studio/examples/number-theory-review.sheet.json"));
  const r = importGuide(blank(), sheet, { now: T0, review: { name: "number-theory-review.md", text: read("studio/examples/number-theory-review.md") } });
  return r.workspace;
}
function attempt(w: Workspace, id: string, correct: boolean | null, now: number, mark: "computed-key" | "ai-proposal" = "computed-key") {
  const g = w.guides![0];
  const q = currentRevision(g).sheet.questions.find((x) => x.id === id)!;
  return recordAttempt(w, g, g.current, itemView(g, g.current, q, policyFor(w, g), progressFor(w, g)), { part: "check", response: ["x"], correct, mark, now });
}
const noop = () => {};
const page = (w: Workspace, openGuide?: () => void) =>
  renderToStaticMarkup(<ActivityPage w={w} allAttempts={[]} checked={[]} correct={0} known={0} due={[]} reviews={[]} activeCards={[]}
    resumeStudy={noop} go={noop} openGuide={openGuide} />);

describe("study guides on Progress", () => {
  it("lists nothing for a guide with no checked answers", () => {
    const w = imported();
    expect(guideRows(w)).toEqual([]);
    expect(page(w)).not.toContain("Study guides");
    // a proposal alone is not a checked answer
    expect(guideRows(attempt(w, "Q1", null, T0 + 1, "ai-proposal"))).toEqual([]);
  });

  it("counts right, missed and open with the guide's own latest-attempt rule", () => {
    let w = imported();
    w = attempt(w, "Q2", false, T0 + 1);
    w = attempt(w, "Q1", false, T0 + 2);
    w = attempt(w, "Q1", true, T0 + 3);
    const [row] = guideRows(w);
    expect(row).toMatchObject({ correct: 1, missed: 1, firstMissed: "Q2", last: T0 + 3 });
    expect(row.correct + row.missed + row.open).toBe(row.counted);
    const html = page(w, noop);
    expect(html).toContain("<h2>Study guides</h2>");
    expect(html).toContain('aria-label="Open first miss in');
    expect(html).not.toContain("Your first session starts here");
  });

  it("offers Open, not First miss, once every miss is answered right", () => {
    let w = imported();
    w = attempt(w, "Q1", false, T0 + 1);
    w = attempt(w, "Q1", true, T0 + 2);
    expect(guideRows(w)[0].firstMissed).toBeUndefined();
    expect(page(w, noop)).not.toContain("First miss");
  });

  it("ignores attempts on an earlier revision", () => {
    let w = attempt(imported(), "Q1", false, T0 + 1);
    w = { ...w, guideAttempts: w.guideAttempts!.map((a) => ({ ...a, revisionId: "older" })) };
    expect(guideRows(w)).toEqual([]);
  });
});

describe("study guide misses on Today", () => {
  const DAY = 86_400_000;
  const props = { enabled: true, read: noop, openNote: noop, openSchedule: noop, markRead: noop,
    resumeStudy: noop, resumeQuiz: noop, review: noop, browse: noop, openLibrary: noop, openPracticeQuestions: noop, startMixedQuestions: noop, add: noop };
  it("lists a guide with a miss from an earlier day, opened at the first miss", async () => {
    const { guideReturns } = await import("./guide-progress");
    const Today = (await import("./TodayPage")).default;
    const w = attempt(imported(), "Q2", false, T0);
    expect(guideReturns(w, T0 + 60_000)).toEqual([]);
    const later = T0 + 2 * DAY;
    expect(guideReturns(w, later).map((r) => r.firstMissed)).toEqual(["Q2"]);
    const html = renderToStaticMarkup(<Today w={w} now={later} openGuide={noop} {...props} />);
    expect(html).toContain("Retry 1 missed item in");
    expect(html).toContain("<h2 id=\"today-next\">Next up</h2>");
  });
  it("drops the row once the miss is answered right, and while an exam window locks the guide", async () => {
    const { guideReturns } = await import("./guide-progress");
    const later = T0 + 2 * DAY;
    let w = attempt(imported(), "Q2", false, T0);
    expect(guideReturns(attempt(w, "Q2", true, T0 + 1), later)).toEqual([]);
    const g = w.guides![0];
    const policy = policyFor(w, g);
    w = { ...w, coursePolicies: [{ ...policy, examWindows: [{ id: "x", label: "Synthetic final", start: later - DAY, end: later + DAY }] }] };
    expect(guideReturns(w, later)).toEqual([]);
  });
  it("keeps yesterday's miss when another item is practised today, and drops one retried today", async () => {
    const { guideReturns } = await import("./guide-progress");
    const now = T0 + 2 * DAY;
    const w = attempt(attempt(imported(), "Q2", false, T0), "Q1", true, now - 1000);
    expect(guideReturns(w, now)).toMatchObject([{ missed: 1, firstMissed: "Q2" }]);
    // Q1 comes first in the guide but was only missed today, so Q2 is the one to return to.
    const both = attempt(attempt(imported(), "Q2", false, T0), "Q1", false, now - 1000);
    expect(guideRows(both)[0]).toMatchObject({ missed: 2, firstMissed: "Q1" });
    expect(guideReturns(both, now)).toMatchObject([{ missed: 1, firstMissed: "Q2", last: T0, misses: [{ id: "Q2", last: T0 }] }]);
    const Today = (await import("./TodayPage")).default;
    const html = renderToStaticMarkup(<Today w={both} now={now} openGuide={noop} {...props} />);
    expect(html).toContain("last missed " + new Date(T0).toLocaleDateString());
    expect(guideReturns(attempt(both, "Q2", false, now - 500), now)).toEqual([]);
  });
  // Edits a guide the way a re-import does: same sheet id, new content.
  const edit = (w: Workspace, change: (sheet: StudySheet) => void) => {
    const sheet: StudySheet = structuredClone(currentRevision(w.guides![0]).sheet);
    change(sheet);
    const r = importGuide(w, sheet, { now: T0 + DAY });
    expect(r.status).toBe("revised");
    return r.workspace;
  };
  it("keeps a miss when the guide gains an item, and lets a later right answer clear it", async () => {
    const { guideReturns } = await import("./guide-progress");
    const now = T0 + 2 * DAY;
    const w = edit(attempt(imported(), "Q2", false, T0), (sheet) => { sheet.questions.push({ ...sheet.questions[0], id: "Q99" }); });
    expect(guideReturns(w, now)).toMatchObject([{ missed: 1, firstMissed: "Q2" }]);
    expect(guideReturns(attempt(w, "Q2", true, T0 + DAY + 1), now)).toEqual([]);
    // The saved attempt still says which revision was answered.
    expect(w.guideAttempts![0].revisionId).not.toBe(w.guides![0].current);
  });
  it("lets go of a miss when that item itself changed, and picks it up if the edit is undone", async () => {
    const { guideReturns } = await import("./guide-progress");
    const now = T0 + 2 * DAY;
    const before = attempt(imported(), "Q2", false, T0);
    const prompt = currentRevision(before.guides![0]).sheet.questions.find((q) => q.id === "Q2")!.prompt;
    const set = (text: string) => (sheet: StudySheet) => { sheet.questions.find((q) => q.id === "Q2")!.prompt = text; };
    const changed = edit(before, set("A different problem."));
    expect(guideReturns(changed, now)).toEqual([]);
    expect(guideRows(changed)).toEqual([]);
    const undone = edit(changed, (sheet) => { set(prompt)(sheet); sheet.title += " (again)"; });
    expect(guideReturns(undone, now)).toMatchObject([{ missed: 1, firstMissed: "Q2" }]);
  });
  it("counts an answer to a disputed item only under the reading it was given for", async () => {
    const { currentAttempts, saveProgress, itemKey } = await import("./guide");
    let w = imported();
    const choose = (reading: number) => { const g = w.guides![0]; w = saveProgress(w, g, (p) => ({ resolved: { ...p.resolved, [itemKey(g.current, "Q7")]: reading } })); };
    choose(0);
    w = edit(attempt(w, "Q7", false, T0), (sheet) => { sheet.title += " (new)"; });
    expect(currentAttempts(w, w.guides![0])).toEqual([]);
    choose(1);
    expect(currentAttempts(w, w.guides![0])).toEqual([]);
    // Answering the other reading right does not clear this reading's miss.
    choose(1);
    w = attempt(w, "Q7", true, T0 + DAY);
    expect(guideRows(w)[0]).toMatchObject({ missed: 0, correct: 1 });
    choose(0);
    expect(currentAttempts(w, w.guides![0])).toHaveLength(1);
    expect(guideRows(w)[0]).toMatchObject({ missed: 1, correct: 0, firstMissed: "Q7" });
  });
});
