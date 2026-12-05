import { expect, it } from "vitest";
import { blank, newCard, newSet, type Card, type Review } from "./model";
import { dueForecast } from "./due-forecast";

const now = new Date(2026, 11, 5, 15, 30).getTime();
const at = (dayOffset: number, h = 0, m = 0) => new Date(2026, 11, 5 + dayOffset, h, m).getTime();
const rv = (c: Card, due: number, revision = c.revision): Review => ({ cardId: c.id, revision, correct: 0, wrong: 0, known: 0, streak: 0, due, last: now, interval: 1 });

function setup(n: number) {
  const cards = Array.from({ length: n }, (_, i) => ({ ...newCard(), id: "c" + i + "-" + Math.random(), term: "t" + i }));
  return { ...newSet("Synthetic set"), cards };
}

it("returns seven local days and a zero total for an empty workspace", () => {
  const f = dueForecast(blank(), now);
  expect(f.days).toHaveLength(7);
  expect(f.total).toBe(0);
  expect(f.days[0].start).toBe(at(0));
  expect(f.days[6].start).toBe(at(6));
});

it("folds overdue into today and buckets by local-day boundaries", () => {
  const s = setup(7);
  const c = s.cards;
  const reviews = [
    rv(c[0], at(-30, 9)), // long overdue
    rv(c[1], at(0, 0, 0)), // exactly local midnight today
    rv(c[2], at(1, 0, 0) - 1), // last ms of today
    rv(c[3], at(1, 0, 0)), // first ms of tomorrow
    rv(c[4], at(6, 23, 59)), // last day shown
    rv(c[5], at(7, 0, 0)), // beyond the window
    rv(c[6], now + 1000), // later today
  ];
  const f = dueForecast({ ...blank(), sets: [s], reviews }, now);
  expect(f.days.map((d) => d.count)).toEqual([4, 1, 0, 0, 0, 0, 1]);
  expect(f.total).toBe(6);
});

it("excludes archived sets and stale revisions", () => {
  const live = setup(2);
  const gone = { ...setup(1), archived: true };
  const stale = live.cards[1];
  const reviews = [
    rv(live.cards[0], at(0, 18)),
    rv(stale, at(0, 18), stale.revision - 1),
    rv(gone.cards[0], at(0, 18)),
    rv({ ...newCard(), id: "orphan" }, at(0, 18)),
  ];
  const f = dueForecast({ ...blank(), sets: [live, gone], reviews }, now);
  expect(f.total).toBe(1);
  expect(f.days[0].count).toBe(1);
});
