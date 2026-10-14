import { describe, it, expect } from "vitest";
import {
  attempt,
  createSession,
  makeQuestion,
  schedule,
  withSession,
} from "./engine";
import { blank, newSet, newCard, defaults, type Review } from "./model";

const card = { ...newCard(), term: "greeting", definition: "hello" };
const other = { ...newCard(), term: "farewell", definition: "goodbye" };

function setup() {
  const w = blank();
  const set = newSet();
  set.cards = [card, other];
  w.sets = [set];
  const s = createSession(w, [set.id], "Write", defaults);
  return { w: withSession(w, s), s };
}
const answer = (response: string, time: number, c = card) => ({
  ...attempt(makeQuestion(c, [c], defaults, "typed"), response, defaults),
  time,
});
// Progress for a card with no backing session, as after importing a set export.
const imported: Review = {
  ...schedule(undefined, answer("goodbye", 1, other)),
  streak: 4,
  interval: 24,
};

describe("session changes keep reviews consistent", () => {
  it("adds a session without touching existing reviews", () => {
    const { w, s } = setup();
    expect(w.sessions.map((x) => x.id)).toEqual([s.id]);
    expect(w.reviews).toEqual([]);
  });
  it("applies appended attempts and keeps reviews with no backing session", () => {
    const { w, s } = setup();
    const start = { ...w, reviews: [imported] };
    const next = withSession(start, {
      ...s,
      attempts: [answer("hello", 10)],
    });
    expect(next.reviews).toContainEqual(imported);
    expect(next.reviews.find((r) => r.cardId === card.id)?.streak).toBe(1);
  });
  it("rebuilds only the touched card after a correction", () => {
    const { w, s } = setup();
    const wrong = answer("hullo", 10);
    const first = withSession(
      { ...w, reviews: [imported] },
      { ...s, attempts: [wrong] },
    );
    expect(first.reviews.find((r) => r.cardId === card.id)?.streak).toBe(0);
    const corrected = withSession(first, {
      ...s,
      attempts: [{ ...wrong, override: true }],
    });
    expect(corrected.reviews.find((r) => r.cardId === card.id)?.streak).toBe(1);
    expect(corrected.reviews).toContainEqual(imported);
  });
  it("leaves reviews alone when only navigation state changes", () => {
    const { w, s } = setup();
    const answered = withSession(w, { ...s, attempts: [answer("hello", 10)] });
    const session = answered.sessions[0];
    const flipped = withSession(answered, { ...session, flipped: true });
    expect(flipped.reviews).toBe(answered.reviews);
  });
});
