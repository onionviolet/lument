import { expect, it } from "vitest";
import { blank, newCard, newSet, type Review, type Workspace } from "./model";
import { leechCards, LEECH_MISSES } from "./leech-cards";

const review = (c: { id: string; revision: number }, wrong: number, streak = 0): Review =>
  ({ cardId: c.id, revision: c.revision, correct: 0, wrong, known: 0, streak, due: 0, last: 0, interval: 0 });
function fixture(over: { archived?: boolean } = {}) {
  const cards = ["Alpha", "Beta", "Gamma", "Delta"].map((term, i) => ({ ...newCard(), id: "c" + i, term }));
  const set = { ...newSet(), id: "s1", title: "Synthetic set", cards, archived: !!over.archived };
  const w: Workspace = { ...blank(), sets: [set] };
  return { w, cards, set };
}

it("flags only cards at or past the miss threshold", () => {
  const { w, cards } = fixture();
  w.reviews = [review(cards[0], LEECH_MISSES - 1), review(cards[1], LEECH_MISSES)];
  expect(leechCards(w).map((l) => l.card.term)).toEqual(["Beta"]);
});

it("orders by misses, then term, and carries the set", () => {
  const { w, cards } = fixture();
  w.reviews = [review(cards[0], 5), review(cards[1], 9), review(cards[2], 5)];
  const rows = leechCards(w);
  expect(rows.map((l) => [l.card.term, l.misses])).toEqual([["Beta", 9], ["Alpha", 5], ["Gamma", 5]]);
  expect(rows[0]).toMatchObject({ setId: "s1", setTitle: "Synthetic set" });
});

it("ignores cards with no review and cards that have recovered", () => {
  const { w, cards } = fixture();
  w.reviews = [review(cards[0], 6, 3), review(cards[1], 6, 2)];
  expect(leechCards(w).map((l) => l.card.term)).toEqual(["Beta"]);
  expect(leechCards({ ...w, reviews: [] })).toEqual([]);
});

it("uses the current revision, so a rewritten card starts clean", () => {
  const { w, cards } = fixture();
  w.reviews = [review(cards[0], 7)];
  w.sets[0].cards[0] = { ...cards[0], revision: cards[0].revision + 1 };
  expect(leechCards(w)).toEqual([]);
});

it("excludes archived sets and sets in the trash", () => {
  const archived = fixture({ archived: true });
  archived.w.reviews = archived.cards.map((c) => review(c, 8));
  expect(leechCards(archived.w)).toEqual([]);
  const live = fixture();
  live.w.reviews = live.cards.map((c) => review(c, 8));
  expect(leechCards(live.w)).toHaveLength(4);
  expect(leechCards({ ...live.w, sets: [] })).toEqual([]);
});
