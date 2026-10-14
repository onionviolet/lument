import type { Attempt, Review, Workspace } from "./model";

export interface WorkspaceStats {
  allAttempts: Attempt[];
  checked: Attempt[];
  correct: number;
  known: number;
  activeCards: Workspace["sets"][number]["cards"];
  reviews: Review[];
  due: Review[];
  today: Attempt[];
}
// Dashboard and activity figures. One pass over attempts; the local day is
// computed once rather than formatting a date per attempt.
export function workspaceStats(w: Workspace, now = Date.now()): WorkspaceStats {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const from = start.getTime(),
    to = end.getTime();
  const allAttempts: Attempt[] = [],
    checked: Attempt[] = [],
    today: Attempt[] = [];
  let correct = 0,
    known = 0;
  for (const s of w.sessions)
    for (const a of s.attempts) {
      allAttempts.push(a);
      if (a.correct !== null) {
        checked.push(a);
        if (a.correct || a.override) correct++;
      } else if (a.response === "known") known++;
      if (a.time >= from && a.time < to) today.push(a);
    }
  const activeCards = w.sets.filter((s) => !s.archived).flatMap((s) => s.cards);
  const activeRevisions = new Set(
    activeCards.map((c) => c.id + ":" + c.revision),
  );
  const reviews = w.reviews.filter((r) =>
    activeRevisions.has(r.cardId + ":" + r.revision),
  );
  return {
    allAttempts,
    checked,
    correct,
    known,
    activeCards,
    reviews,
    due: reviews.filter((r) => r.due <= now),
    today,
  };
}
export const noStats: WorkspaceStats = {
  allAttempts: [],
  checked: [],
  correct: 0,
  known: 0,
  activeCards: [],
  reviews: [],
  due: [],
  today: [],
};
