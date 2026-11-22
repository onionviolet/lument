import { describe, expect, it } from "vitest";
import type { Attempt, Session } from "./model";
import { cardState, learnProgress, LEARN_ROUND } from "./learn-progress";

const at = (cardId: string, kind: string, correct: boolean | null, response = ""): Attempt => ({
  id: Math.random().toString(36),
  cardId,
  revision: 1,
  prompt: "",
  expected: "",
  response,
  correct,
  kind,
  time: 0,
  latency: 0,
});

describe("learn progress", () => {
  it("moves a card from new to mastered only after a correct typed answer", () => {
    expect(cardState([])).toBe("new");
    expect(cardState([at("a", "flash", null, "known")])).toBe("familiar");
    expect(cardState([at("a", "choice", true)])).toBe("familiar");
    expect(cardState([at("a", "choice", true), at("a", "typed", true)])).toBe("mastered");
  });

  it("drops back to learning on a miss and needs a fresh typed answer after it", () => {
    expect(cardState([at("a", "typed", true), at("a", "choice", false)])).toBe("learning");
    expect(cardState([at("a", "flash", null, "learning")])).toBe("learning");
    expect(cardState([at("a", "typed", true), at("a", "choice", false), at("a", "choice", true)])).toBe("familiar");
    expect(cardState([at("a", "typed", false), at("a", "typed", true)])).toBe("mastered");
  });

  it("counts an accepted override as right", () => {
    expect(cardState([{ ...at("a", "typed", false), override: true }])).toBe("mastered");
  });

  it("splits the session into rounds and flags a round's last answer", () => {
    const questions = Array.from({ length: 10 }, (_, i) => ({ card: { id: "c" + (i % 5) } }));
    const s = { questions, attempts: [at("c0", "typed", true)], index: LEARN_ROUND - 1 } as unknown as Session;
    const p = learnProgress(s, true);
    expect(p.total).toBe(5);
    expect(p.counts).toEqual({ new: 4, learning: 0, familiar: 0, mastered: 1 });
    expect(p.rounds).toBe(2);
    expect(p.round).toBe(1);
    expect(p.roundEnd).toBe(true);
    expect(learnProgress(s, false).roundEnd).toBe(false);
    expect(learnProgress({ ...s, index: 9 } as Session, true).roundEnd).toBe(false);
  });
});
