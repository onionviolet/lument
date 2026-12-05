import { historyOf, keepCases, pool, type Built, type Rng } from "./emt";
import type { Workspace } from "./model";
import type { ChoiceItem } from "./assessment";
import { indexedQuestionReview, practiceRecord } from "./quiz-history";

const WEEK = 7 * 86_400_000;

// The schedule belongs to the version of the question the learner answered.
export function scheduledQuestions(w: Workspace, nremtOnly = false) {
  return pool(w, { nremtOnly }).flatMap(p => {
    if (!practiceRecord(w, p.q).attempts) return [];
    const review = indexedQuestionReview(w, p.q);
    return review.due ? [{ p, due: review.due }] : [];
  }).sort((a, b) => a.due - b.due);
}

// One due rule for every surface (Today, Practice, collection tiles): a question is due
// only after it has been attempted and its review date has arrived. Untried questions
// are counted separately, never as due.
export function questionDueState(w: Workspace, items: readonly { id: string }[], now = Date.now()) {
  const dueIds = new Set(scheduledQuestions(w).filter((row) => row.due <= now).map((row) => row.p.q.id));
  const due = items.filter((q) => dueIds.has(q.id)).length;
  return { due, dueIds, tried: (q: ChoiceItem) => practiceRecord(w, q).attempts > 0 };
}

export function buildDueQuestions(w: Workspace, n = 10, now = Date.now(), nremtOnly = false): Built {
  const limit = Number.isFinite(n) ? Math.max(1, Math.min(100, Math.round(n))) : 10;
  const items = keepCases(w, scheduledQuestions(w, nremtOnly)
    .filter((row) => row.due <= now).slice(0, limit).map((row) => row.p));
  return {
    items, short: 0, notes: [],
    profile: { kind: "due", scored: false, reviewedFallbacks: items.filter((p) => p.status !== "verified").length },
  };
}

// Questions the learner's own history shows they missed last time, newest misses first.
// Works for any collection, not only EMT-tagged items, and runs only items that may run
// (reviewed or verified; drafts, disputed and retired never do). It is a selection rule
// from the learner's attempts, not an ability estimate.
export function missedQuestions(w: Workspace, now = Date.now(), rng: Rng = Math.random) {
  return pool(w)
    .map((p) => ({ p, h: historyOf(w, p.q, now), r: rng() }))
    .filter((x) => x.h.attempts > 0 && x.h.lastCorrect === false)
    .sort((a, b) => b.h.lastTime - a.h.lastTime || a.r - b.r);
}

export function buildMissed(
  w: Workspace,
  n: number,
  now = Date.now(),
  rng: Rng = Math.random,
): Built {
  const missed = missedQuestions(w, now, rng);
  const recent = missed.filter((x) => now - x.h.lastTime <= WEEK);
  const pick = missed.slice(0, n);
  const recentCount = pick.filter((x) => recent.includes(x)).length;
  return {
    items: keepCases(
      w,
      pick.map((x) => x.p),
    ),
    short: Math.max(0, n - pick.length),
    notes: [
      `${recentCount} of ${pick.length} were missed in the last 7 days. Chosen from your own attempts; this is not an ability estimate.`,
    ],
    profile: {
      kind: "weak",
      scored: false,
      reviewedFallbacks: pick.filter((x) => x.p.status !== "verified").length,
      note: "Missed recently",
    },
  };
}
