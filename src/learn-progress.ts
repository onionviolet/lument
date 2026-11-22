// Learn-mode progress within one session: rounds of a fixed size and a
// per-card mastery state taken from that session's attempts in order.
import type { Attempt, Session } from "./model";

export const LEARN_ROUND = 7;

export type LearnState = "new" | "learning" | "familiar" | "mastered";

const missed = (a: Attempt) =>
  (a.correct === false && !a.override) || (a.correct === null && a.response === "learning");
const right = (a: Attempt) => a.correct === true || !!a.override || (a.correct === null && a.response === "known");

// A card is mastered once it has been typed correctly with no miss after that;
// familiar when its latest answer was right but it has not been typed right yet;
// learning when its latest answer was a miss or "still learning".
export function cardState(attempts: Attempt[]): LearnState {
  if (!attempts.length) return "new";
  const last = attempts[attempts.length - 1];
  if (missed(last)) return "learning";
  let lastMiss = -1;
  attempts.forEach((a, i) => {
    if (missed(a)) lastMiss = i;
  });
  const typedRight = attempts.some((a, i) => i > lastMiss && a.kind === "typed" && right(a));
  return typedRight ? "mastered" : right(last) ? "familiar" : "learning";
}

export type LearnProgress = {
  counts: Record<LearnState, number>;
  total: number;
  round: number;
  rounds: number;
  // True when the question just answered closes a round and more remain.
  roundEnd: boolean;
};

export function learnProgress(s: Session, answered: boolean): LearnProgress {
  const ids = [...new Set(s.questions.map((q) => q.card.id))];
  const byCard = new Map<string, Attempt[]>();
  for (const a of s.attempts) byCard.set(a.cardId, [...(byCard.get(a.cardId) ?? []), a]);
  const counts: Record<LearnState, number> = { new: 0, learning: 0, familiar: 0, mastered: 0 };
  for (const id of ids) counts[cardState(byCard.get(id) ?? [])]++;
  const rounds = Math.max(1, Math.ceil(s.questions.length / LEARN_ROUND));
  const round = Math.min(rounds, Math.floor(s.index / LEARN_ROUND) + 1);
  const roundEnd = answered && (s.index + 1) % LEARN_ROUND === 0 && s.index + 1 < s.questions.length;
  return { counts, total: ids.length, round, rounds, roundEnd };
}
