import { FORMATS } from "./formats";
import type { Workspace } from "./model";
import {
  type ChoiceItem,
  type ChoiceFormat,
} from "./assessment";
import { keepCases, pool, type Built, type Rng } from "./emt";
import { courseResources } from "./course-workspace";

import { matchesPracticeHistory, type PracticeHistory } from "./quiz-history";
export { matchesPracticeHistory, practiceProgress } from "./quiz-history";

export const HOME_MIXED_COUNT = 5;
export const HOME_MIXED_ID = "quiz:home-mixed";

export interface PracticeSelection {
  courseId?: string;
  collectionId?: string;
  query?: string;
  format?: ChoiceFormat;
  history?: PracticeHistory;
  starred?: boolean;
  shuffle?: boolean;
}

export function matchingPractice(w: Workspace, selection: PracticeSelection, available = pool(w)) {
  const course = selection.courseId ? w.courses.find(c => c.id === selection.courseId) : undefined;
  if (selection.courseId && !course) return [];
  const includesQuestion = course && courseResources(w, course).includesQuestion;
  const query = selection.query?.trim().toLocaleLowerCase();
  return available.filter(p =>
    (!includesQuestion || includesQuestion(p.q)) &&
    (!selection.collectionId || p.collectionId === selection.collectionId) &&
    (!selection.format || p.q.format === selection.format) &&
    (!selection.starred || !!p.q.meta?.starred) &&
    matchesPracticeHistory(w, p.q, selection.history) &&
    (!query || [p.collection, p.q.prompt, p.q.source.title, p.q.case?.text || ""]
      .some(text => text.toLocaleLowerCase().includes(query)))
  );
}

export function buildLearnerPractice(
  w: Workspace,
  selection: PracticeSelection,
  count: number,
  rng: Rng = Math.random,
): Built {
  const available = matchingPractice(w, selection);
  // matchingPractice returns a fresh selection, so shuffling never reorders
  // the learner's collection. Older saved setups use random order by default.
  for (let i = selection.shuffle === false ? 0 : available.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [available[i], available[j]] = [available[j], available[i]];
  }
  const limit = Number.isFinite(count)
    ? Math.max(1, Math.min(100, Math.round(count)))
    : 10;
  const items = keepCases(w, available.slice(0, limit));
  return {
    items,
    short: Math.max(0, limit - items.length),
    notes: [],
    profile: {
      kind: "custom",
      scored: false,
      reviewedFallbacks: items.filter((p) => p.status !== "verified").length,
    },
  };
}
// Completion is about response shape, never correctness. Do not reveal a build-list key's length.
export const responseComplete = (q: ChoiceItem, response: string[]) =>
  FORMATS[q.format].complete(q, response);
