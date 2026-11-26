import { demand, questionReviewFromHistory, type ChoiceItem, type ChoiceAttempt } from "./assessment";
import type { Workspace } from "./model";

export type PracticeHistory = "any" | "new" | "seen" | "missed" | "correct";

type PracticeRecord = {
  attempts: number;
  correct: number;
  independentCorrect: number;
  misses: number;
  lastCorrect?: boolean;
  lastRunId?: string;
  lastTime: number;
};
const historyIndexes = new WeakMap<
  NonNullable<Workspace["questionAttempts"]>,
  {
    length: number;
    index: Map<string, Map<string, PracticeRecord>>;
    byId: Map<string, Map<string, ChoiceAttempt[]>>;
    reviews: Map<string, Map<string, ReturnType<typeof questionReviewFromHistory>>>;
  }
>();
const emptyRecord: PracticeRecord = { attempts: 0, correct: 0, independentCorrect: 0, misses: 0, lastTime: 0 };
const emptyAttempts: NonNullable<Workspace["questionAttempts"]> = [];

// New workspaces from typing share immutable attempt arrays. Reuse their index;
// still detect append-in-place callers by length.
function practiceHistoryIndex(w: Workspace) {
  const attempts = w.questionAttempts || emptyAttempts;
  const cached = historyIndexes.get(attempts);
  if (
    cached &&
    cached.length === attempts.length
  )
    return cached;
  const index = new Map<string, Map<string, PracticeRecord>>();
  const byId = new Map<string, Map<string, ChoiceAttempt[]>>();
  for (const a of attempts) {
    const snapshot = a.snapshot;
    const versions =
      index.get(snapshot.id) || new Map<string, PracticeRecord>();
    const key = demand(snapshot);
    const demands = byId.get(snapshot.id) || new Map<string, ChoiceAttempt[]>();
    const group = demands.get(key);
    if (group) group.push(a); else demands.set(key, [a]);
    byId.set(snapshot.id, demands);
    const record = versions.get(key) || {
      attempts: 0,
      correct: 0,
      independentCorrect: 0,
      misses: 0,
      lastTime: -Infinity,
    };
    record.attempts++;
    if (a.correct) record.correct++;
    else record.misses++;
    if (a.correct && a.assistance === "none") record.independentCorrect++;
    if (a.time >= record.lastTime) {
      record.lastTime = a.time;
      record.lastCorrect = a.correct;
      record.lastRunId = a.runId;
    }
    versions.set(key, record);
    index.set(snapshot.id, versions);
  }
  const result = { length: attempts.length, index, byId,
    reviews: new Map<string, Map<string, ReturnType<typeof questionReviewFromHistory>>>() };
  historyIndexes.set(attempts, result);
  return result;
}

export function practiceRecord(w: Workspace, q: ChoiceItem) {
  return practiceHistoryIndex(w).index.get(q.id)?.get(demand(q)) || emptyRecord;
}
// Stable stored order within this exact question ID and scored demand. Consumers
// must not mutate the shared immutable-history group.
export function matchingQuestionAttempts(w: Workspace, q: ChoiceItem): readonly ChoiceAttempt[] {
  return practiceHistoryIndex(w).byId.get(q.id)?.get(demand(q)) ?? [];
}
// Scheduling replay is invariant with the observation clock. Keep it beside the
// same immutable history index; only the due comparison changes as time passes.
export function indexedQuestionReview(w: Workspace, q: ChoiceItem, time = Date.now()) {
  const index = practiceHistoryIndex(w);
  const demands = index.byId.get(q.id);
  if (!demands) return questionReviewFromHistory(q, [], false, time);
  const key = demand(q);
  const matching = demands.get(key);
  if (!matching) return questionReviewFromHistory(q, [], true, time);
  let versions = index.reviews.get(q.id);
  if (!versions) { versions = new Map(); index.reviews.set(q.id, versions); }
  let review = versions.get(key);
  if (!review) {
    const history = [...matching].sort((a, b) => a.time - b.time);
    review = questionReviewFromHistory(q, history, true, 0);
    versions.set(key, review);
  }
  return { ...review, isDue: review.due <= time };
}

export function matchesPracticeHistory(
  w: Workspace,
  q: ChoiceItem,
  history?: PracticeHistory,
) {
  if (!history || history === "any") return true;
  const h = practiceRecord(w, q);
  switch (history) {
    case "missed": return h.lastCorrect === false;
    case "correct": return h.lastCorrect === true;
    case "new": return h.attempts === 0;
    case "seen": return h.attempts > 0;
  }
}

// Summarize only the current runnable questions, with matching answer demands.
// A corrected latest answer leaves the missed count; old revisions stay in history.
export function practiceProgress(
  w: Workspace,
  items: readonly { q: ChoiceItem }[],
) {
  const unique = [...new Map(items.map((p) => [p.q.id, p])).values()];
  let tried = 0, missed = 0, latestCorrect = 0, attempts = 0, correct = 0;
  for (const { q } of unique) {
    const record = practiceRecord(w, q);
    if (record.attempts) tried++;
    if (record.lastCorrect === false) missed++;
    if (record.lastCorrect === true) latestCorrect++;
    attempts += record.attempts;
    correct += record.correct;
  }
  return {
    items: unique.length,
    tried,
    missed,
    // Latest correctness includes assisted answers; it is not retrieval mastery.
    latestCorrect,
    latestAccuracy: tried ? latestCorrect / tried * 100 : null,
    attempts,
    // Preserve the existing all-attempt scoring count for historical reports.
    correct,
  };
}
