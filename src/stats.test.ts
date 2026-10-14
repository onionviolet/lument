import { describe, it, expect } from "vitest";
import { workspaceStats } from "./stats";
import { remainingSeconds } from "./useCountdown";
import { createSession, attempt } from "./engine";
import { demo } from "./demo";
import { defaults } from "./model";

describe("workspace stats", () => {
  it("counts checked, correct, known and today's attempts in one pass", () => {
    const w = demo();
    const s = createSession(w, [w.sets[0].id], "Write", defaults);
    const noon = new Date(2026, 9, 14, 12).getTime();
    const yesterday = new Date(2026, 9, 13, 23, 59).getTime();
    const q = s.questions[0];
    s.attempts = [
      { ...attempt(q, q.expected, defaults), time: noon },
      { ...attempt(q, "miss", defaults), time: noon, override: true },
      { ...attempt(q, "miss", defaults), time: yesterday },
      { ...attempt(q, "known", defaults, "flash"), time: noon },
    ];
    w.sessions = [s];
    const stats = workspaceStats(w, noon);
    expect(stats.allAttempts).toHaveLength(4);
    expect(stats.checked).toHaveLength(3);
    expect(stats.correct).toBe(2);
    expect(stats.known).toBe(1);
    expect(stats.today).toHaveLength(3);
    // Midnight belongs to the new day.
    expect(
      workspaceStats(w, new Date(2026, 9, 14, 0, 0).getTime()).today,
    ).toHaveLength(3);
  });
  it("excludes reviews of archived or revised cards", () => {
    const w = demo();
    const card = w.sets[0].cards[0];
    w.reviews = [
      {
        cardId: card.id,
        revision: card.revision,
        correct: 1,
        wrong: 0,
        known: 0,
        streak: 1,
        due: 0,
        last: 0,
        interval: 1,
      },
      {
        cardId: card.id,
        revision: card.revision + 1,
        correct: 1,
        wrong: 0,
        known: 0,
        streak: 1,
        due: 0,
        last: 0,
        interval: 1,
      },
    ];
    expect(workspaceStats(w, 1).reviews).toHaveLength(1);
    expect(workspaceStats(w, 1).due).toHaveLength(1);
    w.sets[0].archived = true;
    expect(workspaceStats(w, 1).reviews).toHaveLength(0);
  });
});
describe("countdown", () => {
  it("rounds up partial seconds and never goes negative", () => {
    expect(remainingSeconds(10000, 0)).toBe(10);
    expect(remainingSeconds(10000, 9001)).toBe(1);
    expect(remainingSeconds(10000, 10000)).toBe(0);
    expect(remainingSeconds(10000, 20000)).toBe(0);
  });
});
