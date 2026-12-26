import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blank } from "./model";
import { answerRun, newItem, saveCollection, startRun, submitRun, type ChoiceItem } from "./assessment";
import QuizStarts, { quizStarts } from "./QuizStarts";
import QuizHub from "./QuizHub";
import Assessments from "./Assessments";
import { scheduledQuestions } from "./weak-spots";

const DAY = 86_400_000;
const src = { id: "s", revision: "r1", title: "Synthetic", excerpt: "SYNTHETIC passage." };
function bank(n = 4) {
  const w = blank();
  w.sources = [{
    id: "s", title: "Synthetic", location: "synthetic", author: "fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text: src.excerpt, original: "x", name: "s.txt", modified: 1, created: 1 }],
  }];
  const items: ChoiceItem[] = Array.from({ length: n }, (_, i) => ({
    ...newItem(src), id: "g" + i, prompt: `SYNTHETIC question ${i}?`,
    options: [{ id: "a", text: "Alpha", rationale: "x" }, { id: "b", text: "Beta", rationale: "y" }],
    key: ["b"], explanation: "synthetic", meta: { status: "reviewed" },
  }));
  return saveCollection(w, { id: "gen", title: "Synthetic basics", items, updated: 1 });
}
function sit(w: ReturnType<typeof bank>, answers: Record<string, string>, at: number) {
  const c = w.questionCollections![0];
  const items = c.items.filter((q) => q.id in answers);
  let next = startRun(w, c, "test", items, 0, at);
  const id = next.assessmentRuns!.at(-1)!.id;
  for (const q of items) next = answerRun(next, id, q.id, [answers[q.id]], at + 10);
  return submitRun(next, id, at + 20);
}
const noop = () => undefined;

describe("quiz starts", () => {
  it("counts each start with the rule its run uses", () => {
    const now = 100 * DAY;
    const w = sit(bank(), { g0: "a", g1: "b" }, now - 30 * DAY);
    const starts = Object.fromEntries(quizStarts(w, now).map((s) => [s.id, s]));
    expect(starts.missed.count).toBe(1);
    expect(starts.new.count).toBe(2);
    expect(starts.mixed.count).toBe(4);
    // Due agrees with Today, which reads the same schedule.
    expect(starts.due.count).toBe(scheduledQuestions(w).filter((r) => r.due <= now).length);
    expect(starts.missed.build!().items.map((p) => p.q.id)).toEqual(["g0"]);
    expect(starts.new.build!().items.map((p) => p.q.id).sort()).toEqual(["g2", "g3"]);
  });

  it("says what is missing instead of offering a disabled start", () => {
    const starts = quizStarts(bank(), Date.now());
    const missed = starts.find((s) => s.id === "missed")!;
    expect(missed.build).toBeUndefined();
    expect(missed.empty).toBe("Nothing missed yet.");
    const html = renderToStaticMarkup(<QuizStarts w={bank()} now={Date.now()} blocked={false} continueDue={noop}
      launch={noop} openQuestions={noop} browseSets={noop} />);
    expect(html).toContain("Nothing missed yet.");
    expect(html).toContain("Start new questions (4)");
    expect(html).not.toContain("disabled");
  });

  it("puts the starts before a closed Customize form in the quiz hub", () => {
    const html = renderToStaticMarkup(<QuizHub w={bank()} change={noop} openSource={noop}
      openQuestions={noop} generateChapter={noop} openCourse={noop} browseSets={noop} notify={noop} />);
    expect(html.indexOf("Start practice")).toBeLessThan(html.indexOf("Customize"));
    expect(html).toMatch(/<details class="panel quiz-customize"><summary>Customize/);
    expect(html).toContain('aria-label="Build a practice session"');
  });
});

describe("passage maker (F5)", () => {
  it("opens with the passage loaded even when collections exist", () => {
    const w = bank();
    const html = renderToStaticMarkup(<Assessments w={w} change={noop} act={noop} organizeLatest={noop} openSource={noop} assist={noop}
      seed={{ ...src, excerpt: "SYNTHETIC selected words." }} />);
    expect(html).toMatch(/<details open="" aria-label="Create from a source passage">/);
    expect(html).toContain("Passage loaded from Synthetic");
    expect(html).toContain("SYNTHETIC selected words.");
    const closed = renderToStaticMarkup(<Assessments w={w} change={noop} act={noop} organizeLatest={noop} openSource={noop} assist={noop} />);
    expect(closed).toMatch(/<details aria-label="Create from a source passage">/);
  });
});
