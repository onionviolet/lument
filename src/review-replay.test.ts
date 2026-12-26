import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { attempt, createSession, filtered, withSession } from "./engine";
import { blank, defaults, newCard, newSet, type Review, type Workspace } from "./model";
import { backup, setExport } from "./storage";

const minute = 60_000;
const day = 24 * 60 * minute;
const firstReview = Date.UTC(2026, 0, 1, 12);
const firstDue = firstReview + day;
const card = { ...newCard(), id: "greeting", term: "greeting", definition: "hello" };
const first = { ...newSet("A"), id: "set-a", updated: firstReview, cards: [card] };
const second = {
  ...newSet("B"), id: "set-b", updated: firstReview,
  cards: [{ ...newCard(), id: "color", term: "color", definition: "blue" }],
};

function answer(w: Workspace, id: string, time: number, response: string, mixed = false) {
  const session = createSession(w, mixed ? [first.id, second.id] : [first.id], "Write", defaults);
  const questions = session.questions.map((q) => ({ ...q, id: `${id}-${q.card.id}` }));
  const question = questions.find((q) => q.card.id === card.id)!;
  return withSession(w, {
    ...session, id, started: time, questions,
    attempts: [{ ...attempt(question, response, defaults), id: `${id}-answer`, time }],
  });
}

function correct(w: Workspace) {
  const session = w.sessions.find((s) => s.id === "mistake")!;
  return withSession(w, { ...session, attempts: session.attempts.map((a) => ({ ...a, override: true })) });
}

function review(w: Workspace) {
  return w.reviews.find((r) => r.cardId === card.id && r.revision === card.revision)!;
}

// A save from before the engine carried any replay metadata still has its totals and dates.
function olderRow({ cardId, revision, correct, wrong, known, streak, interval, due, last }: Review): Review {
  return { cardId, revision, correct, wrong, known, streak, interval, due, last };
}

async function reopenFull(w: Workspace) {
  const saved = await exportBackup(w);
  return (await readBackup(saved.blob)).workspace;
}

async function reopenSet(w: Workspace, older: boolean) {
  const exported = setExport(w, first);
  const workspace = older ? { ...exported, reviews: exported.reviews.map(olderRow) } : exported;
  const json = { ...backup(workspace), exported: new Date(firstReview).toISOString() };
  return (await readBackup(new Blob([JSON.stringify(json)]))).workspace;
}

function bothOrders(w: Workspace, retryAt: number) {
  const retry = (state: Workspace) => answer(state, "retry", retryAt, "hello");
  return [retry(correct(w)), correct(retry(w))];
}

function expectRecall(w: Workspace, due: number) {
  expect(new Date(review(w).due).toISOString()).toBe(new Date(due).toISOString());
  const dueCards = (now: number) => filtered(w, [first.id], { ...defaults, filter: "due" }, now);
  expect(dueCards(due - 1)).toEqual([]);
  expect(dueCards(due).map((c) => c.id)).toEqual([card.id]);
}

const retryOffsets = [0, 5 * minute, 10 * minute - 1, 10 * minute, 10 * minute + 1, day / 2];
const timings = [firstDue - 5 * minute, firstDue].flatMap((missAt) =>
  retryOffsets.map((offset) => ({ missAt, offset, retryAt: missAt + offset })),
);

function startingReview() {
  return answer({ ...blank(), sets: [first, second] }, "first-right", firstReview, "hello");
}

describe("complete review history", () => {
  it.each(timings)("replays a correction at $missAt and retry +$offset ms", async ({ missAt, retryAt }) => {
    const restored = await reopenFull(answer(startingReview(), "mistake", missAt, "helo"));
    // The first eligible right answer earns three days. Earlier answers are practice.
    const eligibleRight = missAt >= firstDue ? missAt : retryAt >= firstDue ? retryAt : undefined;
    const due = eligibleRight === undefined ? firstDue : eligibleRight + 3 * day;
    for (const result of bothOrders(restored, retryAt)) {
      expect(olderRow(review(result))).toMatchObject({
        correct: 3, wrong: 0, known: 0, last: retryAt,
        streak: eligibleRight === undefined ? 1 : 2,
        interval: eligibleRight === undefined ? 1 : 3,
      });
      expectRecall(result, due);
    }
  });
});

const tiedMisses = timings.flatMap((timing) =>
  (["before", "after"] as const).map((hidden) => ({ ...timing, hidden })),
);

describe("review history with a tied miss omitted by a single-set export", () => {
  describe.each([false, true])("older save = %s", (older) => {
    it.each(tiedMisses)("omits a miss $hidden the correction at $missAt, retry +$offset ms", async ({
      missAt, retryAt, hidden,
    }) => {
      const mistake = (w: Workspace) => answer(w, "mistake", missAt, "helo");
      const mixedMiss = (w: Workspace) => answer(w, "mixed-miss", missAt, "no", true);
      const start = startingReview();
      const saved = hidden === "before" ? mistake(mixedMiss(start)) : mixedMiss(mistake(start));
      const full = await reopenFull(saved);
      const partial = await reopenSet(saved, older);
      expect(full.sessions).toHaveLength(3);
      expect(partial.sessions.map((s) => s.id)).toEqual(["first-right", "mistake"]);
      expect(olderRow(review(partial))).toEqual(olderRow(review(full)));

      // One real miss survives the correction in either tie order. A retry at
      // its due time earns a day. One a millisecond earlier is still practice.
      const missDue = missAt + 10 * minute;
      const fullDue = retryAt < missDue ? missDue : retryAt + day;
      for (const result of bothOrders(full, retryAt)) {
        expect(review(result)).toMatchObject({ correct: 3, wrong: 1, known: 0, last: retryAt });
        expectRecall(result, fullDue);
      }

      const [correctThenRetry, retryThenCorrect] = bothOrders(partial, retryAt);
      for (const result of [correctThenRetry, retryThenCorrect]) {
        expect(review(result)).toMatchObject({ correct: 3, wrong: 1, known: 0, last: retryAt });
      }
      const correctedFirstDue = review(correctThenRetry).due;
      const retriedFirstDue = review(retryThenCorrect).due;
      const date = (time: number) => new Date(time).toISOString();
      const context = `correct then retry ${date(correctedFirstDue)}, retry then correct ${date(retriedFirstDue)}, full recall ${date(fullDue)}`;
      // A partial file can be cautious about recall. It should never wait
      // longer than the intact history or depend on when the learner corrects it.
      expect(date(correctedFirstDue), context).toBe(date(retriedFirstDue));
      expect(correctedFirstDue, context).toBeLessThanOrEqual(fullDue);
    });
  });
});
