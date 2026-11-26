import type { ChoiceAttempt, ChoiceItem } from "./assessment";
import type { Workspace } from "./model";
import { matchingQuestionAttempts } from "./quiz-history";

// Cut off at the displayed scored attempt, including in historical result views.
// Timestamps define chronology; equal times use stable stored-array order.
export function earlierChoices(w: Workspace, item: ChoiceItem, attemptId?: string) {
  if (!attemptId || (item.format !== "single-choice" && item.format !== "multiple-response")) return;
  const history = matchingQuestionAttempts(w, item);
  const anchorIndex = history.findIndex(attempt => attempt.id === attemptId);
  if (anchorIndex < 0) return;
  const anchor = history[anchorIndex];
  const counts = new Map(item.options.map(option => [option.id, 0]));
  let answered = 0, blank = 0;
  let previous: ChoiceAttempt | undefined, previousIndex = -1;
  for (let index = 0; index < history.length; index++) {
    const attempt = history[index];
    if (attempt.time > anchor.time || (attempt.time === anchor.time && index >= anchorIndex)) continue;
    const selected = new Set(attempt.response.filter(id => counts.has(id)));
    if (!selected.size) {
      if (!attempt.response.length) blank++;
      continue;
    }
    answered++;
    if (!previous || attempt.time > previous.time || (attempt.time === previous.time && index > previousIndex)) {
      previous = attempt; previousIndex = index;
    }
    for (const id of selected) counts.set(id, counts.get(id)! + 1);
  }
  if (!answered) return;
  const currentPicks = new Set(anchor.response.filter(id => counts.has(id)));
  const priorPicks = new Set(previous?.response);
  const comparison = !anchor.correct && previous && !previous.correct && currentPicks.size > 0 ? {
    previous, current: anchor,
    changes: item.options.filter(option => currentPicks.has(option.id) || priorPicks.has(option.id)).map(option => ({
      id: option.id, text: option.text,
      change: currentPicks.has(option.id) ? priorPicks.has(option.id) ? "Kept selected" : "Added" : "Removed",
    })),
    sameSelections: currentPicks.size === priorPicks.size && [...currentPicks].every(id => priorPicks.has(id)),
  } : undefined;
  return { answered, blank, rows: item.options.map(option => ({ id: option.id, text: option.text, chosen: counts.get(option.id)! })), ...(comparison ? { comparison } : {}) };
}
