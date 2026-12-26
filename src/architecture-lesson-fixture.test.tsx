import "fake-indexeddb/auto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import {
  answerGuide, answerTime, applySourceCorrection, architectureFixture, correctedSource, lesson, studyTime,
} from "../scripts/fixtures/architecture-lesson";
import { StudyGuides } from "./StudyGuides";
import { load, save } from "./db";
import { currentRevision, gradeCheck, itemView, policyFor, progressFor, recordAttempt, saveProgress } from "./guide";
import type { Workspace } from "./model";

const openGuide = (w: Workspace, guideId: string) => renderToStaticMarkup(
  <StudyGuides w={w} guideId={guideId} onOpen={() => {}} change={() => false} record={() => false} changeLatest={() => undefined} />,
);

test("saves each guess, reopens with a corrected source and keeps the answer closed until midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(studyTime);
    await load();
    await save(architectureFixture());
    let reopened = (await load())!;
    const guide = reopened.guides!.find((entry) => entry.id === lesson.id)!;
    const firstRevision = currentRevision(guide);
    const guesses = ["on", "on"];
    for (const [index, question] of firstRevision.sheet.questions.entries()) {
      expect(openGuide(reopened, guide.id)).toContain("Your answer to " + question.id);
      const view = itemView(guide, firstRevision.id, question, policyFor(reopened, guide), progressFor(reopened, guide));
      const result = gradeCheck(view.check!, guesses[index]);
      await save(recordAttempt(reopened, guide, firstRevision.id, view, {
        part: "check", response: [guesses[index]], correct: result.correct, rule: result.rule, mark: "computed-key",
        now: studyTime + index + 1,
      }));
      reopened = (await load())!;
      expect(reopened.guideAttempts).toHaveLength(index + 1);
    }
    const attempts = reopened.guideAttempts!;
    expect(attempts.map((attempt) => [attempt.itemId, attempt.response[0], attempt.correct])).toEqual([
      ["Guess-1", "on", true], ["Guess-2", "on", false],
    ]);

    await save(applySourceCorrection(reopened));
    reopened = (await load())!;
    const corrected = reopened.guides!.find((entry) => entry.id === guide.id)!;
    expect(corrected.current).not.toBe(firstRevision.id);
    expect(reopened.guideAttempts).toEqual(attempts);
    expect(reopened.sources.find((source) => source.id === corrected.sourceId)?.revisions.at(-1)?.text).toBe(correctedSource);
    const correctedPage = openGuide(reopened, guide.id);
    expect(correctedPage).toContain("Changed in this revision");
    expect(correctedPage).toContain("2 attempts on earlier revisions kept");
    expect(correctedPage).toContain("The rest rule has not run");
    expect(correctedPage).not.toContain("21 simulated minutes");

    vi.setSystemTime(answerTime - 1);
    const locked = openGuide(reopened, answerGuide.id);
    expect(locked).toContain("the overnight answer hold");
    expect(locked).not.toContain(answerGuide.questions[0].steps[0]);

    vi.setSystemTime(answerTime);
    const answer = reopened.guides!.find((entry) => entry.id === answerGuide.id)!;
    const question = answerGuide.questions[0];
    expect(openGuide(reopened, answer.id)).toContain("Show all steps");
    const revealed = saveProgress(reopened, answer, () => ({
      revealed: { [answer.current + "/" + question.id]: question.steps.length },
    }));
    const explanation = openGuide(revealed, answer.id);
    for (const step of question.steps) expect(explanation).toContain(step);
  } finally {
    vi.useRealTimers();
  }
});
