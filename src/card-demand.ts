import type { Card } from "./model";

// Either side can be the prompt. Keep text exact for strict grading; alternative
// ordering and duplicates do not change which responses the grader accepts.
export function cardDemandChanged(previous: Card, next: Card): boolean {
  const before = new Set(previous.alternatives);
  const after = new Set(next.alternatives);
  return (
    previous.term !== next.term ||
    previous.definition !== next.definition ||
    (previous.termImage || "") !== (next.termImage || "") ||
    (previous.definitionImage || "") !== (next.definitionImage || "") ||
    previous.hotspot?.x !== next.hotspot?.x ||
    previous.hotspot?.y !== next.hotspot?.y ||
    before.size !== after.size ||
    [...before].some((value) => !after.has(value))
  );
}

export function editCard(previous: Card, patch: Partial<Card>): Card {
  const next = { ...previous, ...patch };
  return {
    ...next,
    revision: previous.revision + (cardDemandChanged(previous, next) ? 1 : 0),
  };
}
