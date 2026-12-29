import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ActivityPage from "./ActivityPage";
import { retentionTable, spacedReviews } from "./retention";
import { blank, type Attempt } from "./model";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 5, 15).getTime();
let n = 0;
const a = (cardId: string, daysAgo: number, correct: boolean | null, extra: Partial<Attempt> = {}): Attempt => ({
  id: "a" + n++, cardId, revision: 1, prompt: "p", expected: "e", response: "r", correct, kind: "type",
  time: NOW - daysAgo * DAY, latency: 1000, ...extra,
});

describe("card retention", () => {
  it.each([2, 10])("uses local midnight at the seven-day boundary, month %i", (month) => {
    const start = new Date(2026, month, month === 2 ? 6 : 1);
    const now = new Date(2026, month, start.getDate() + 6, 15).getTime();
    const midnight = start.getTime();
    const reviews = [
      a("before", 0, true, { time: midnight - 3 * DAY }),
      a("before", 0, false, { time: midnight - 1 }),
      a("inside", 0, true, { time: midnight - 3 * DAY }),
      a("inside", 0, true, { time: midnight }),
    ];
    expect(retentionTable(reviews, now)[0].all).toEqual({ right: 1, total: 1 });
  });

  it("counts only answers that return on a later day, split young and mature", () => {
    const attempts = [
      a("c1", 40, true), a("c1", 40, false), a("c1", 10, true), // same-day repeat dropped; 30-day gap: mature
      a("c2", 3, true), a("c2", 1, false), // 2-day gap: young miss
      a("c3", 2, null), a("c3", 1, true), // unchecked answer is not a previous answer
    ];
    const reviews = spacedReviews(attempts);
    expect(reviews.map((r) => [r.gap, r.correct])).toEqual([[30, true], [2, false]]);
    const [week, month, all] = retentionTable(attempts, NOW);
    expect(week.mature).toEqual({ right: 0, total: 0 });
    expect(week.young).toEqual({ right: 0, total: 1 });
    expect(month.mature).toEqual({ right: 1, total: 1 });
    expect(all.all).toEqual({ right: 1, total: 2 });
  });

  it("treats a new card revision as a new card and honours a marked-right override", () => {
    const attempts = [a("c1", 5, true), a("c1", 2, false, { revision: 2 }), a("c1", 1, false, { revision: 2, override: true })];
    expect(retentionTable(attempts, NOW)[2].all).toEqual({ right: 1, total: 1 });
  });

  it("renders on Progress only once a spaced answer exists", () => {
    const props = { w: blank(), checked: [], correct: 0, known: 0, due: [], reviews: [], activeCards: [], resumeStudy: () => {}, go: () => {} };
    expect(renderToStaticMarkup(<ActivityPage {...props} allAttempts={[a("c1", 1, true)]} />)).not.toContain("Card retention");
    const html = renderToStaticMarkup(<ActivityPage {...props} allAttempts={[a("c1", 3, true), a("c1", 1, true)]} />);
    expect(html).toContain("<h2>Card retention</h2>");
    expect(html).toContain("100% (1 of 1)");
  });
});
