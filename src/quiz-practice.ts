import type { Workspace } from "./model";
import {
  isClassification,
  type ChoiceItem,
  type ChoiceFormat,
} from "./assessment";
import { keepCases, pool, type Built, type Rng } from "./emt";

export interface PracticeSelection {
  collectionId?: string;
  query?: string;
  format?: ChoiceFormat;
  history?: "any" | "new" | "seen";
  starred?: boolean;
}
export function matchingPractice(w: Workspace, selection: PracticeSelection) {
  const query = selection.query?.trim().toLocaleLowerCase();
  return pool(w, {
    ...selection,
    formats: selection.format ? [selection.format] : undefined,
  }).filter(
    (p) =>
      !query ||
      [p.collection, p.q.prompt, p.q.source.title, p.q.case?.text || ""].some(
        (text) => text.toLocaleLowerCase().includes(query),
      ),
  );
}
export function buildLearnerPractice(
  w: Workspace,
  selection: PracticeSelection,
  count: number,
  rng: Rng = Math.random,
): Built {
  const available = matchingPractice(w, selection);
  const shuffled = [...available];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const limit = Number.isFinite(count)
    ? Math.max(1, Math.min(100, Math.round(count)))
    : 10;
  const items = keepCases(w, shuffled.slice(0, limit));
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
export function responseComplete(q: ChoiceItem, response: string[]) {
  if (isClassification(q.format))
    return q.rows!.every((row) =>
      response.some((x) => x.startsWith(row.id + "=")),
    );
  if (q.format === "ordering") return response.length === q.options.length;
  if (q.format === "multiple-response") return response.length === q.key.length;
  if (q.format === "exact-text") return response.length === 1;
  return response.length > 0 && response.some((x) => x.trim().length > 0);
}
