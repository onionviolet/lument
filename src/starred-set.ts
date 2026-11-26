import { newCard, type SetData } from "./model";
import type { StarredEntry } from "./starred-cards";

// Add starred words to the set with this title, or make one. Words already in the set are skipped.
export function addStarredSet(sets: SetData[], title: string, entries: StarredEntry[]) {
  const existing = sets.find((set) => set.title === title && !set.archived);
  const known = new Set(existing?.cards.map((card) => card.term.trim()) ?? []);
  const fresh = entries.filter((entry) => !known.has(entry.term)).map((entry) => ({
    ...newCard(), term: entry.term, definition: entry.definition, tags: "starred in reader",
  }));
  if (existing) {
    const set = { ...existing, cards: [...existing.cards.filter((card) => card.term.trim() || card.definition.trim()), ...fresh], updated: Date.now() };
    return { sets: sets.map((other) => other.id === existing.id ? set : other), set, added: fresh.length };
  }
  const set: SetData = {
    id: crypto.randomUUID(), title, description: "Words starred in the lesson reader.", cards: fresh,
    favorite: false, archived: false, updated: Date.now(),
  };
  return { sets: [...sets, set], set, added: fresh.length };
}
