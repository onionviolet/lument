import type { Card, Workspace } from "./model";

// Leech cards, after Anki's idea: a card you keep missing is better rewritten or
// re-read at its source than drilled again. This is a derived, read-only signal
// computed from existing reviews; nothing is stored and nothing is suspended.
//
// Review.wrong counts every checked miss on that card revision, including misses
// while first learning it. Review has no separate lapse count, so wrong is the
// honest figure and the copy says "missed", not "lapsed".
//
// 4 misses is the threshold: Anki's default of 8 lapses suits thousands of cards,
// but a Lumen set is small and a learner who misses one card four times has
// already seen the same prompt fail repeatedly. A card that has since recovered
// (3 correct in a row) is not flagged. Editing a card bumps its revision, which
// starts a fresh review, so rewriting a card clears the flag by itself.
export const LEECH_MISSES = 4;
export const LEECH_RECOVERED_STREAK = 3;

export interface LeechCard {
  card: Card;
  setId: string;
  setTitle: string;
  misses: number;
}

export function leechCards(w: Workspace): LeechCard[] {
  const reviews = new Map(w.reviews.map((r) => [r.cardId + ":" + r.revision, r]));
  const rows: LeechCard[] = [];
  for (const set of w.sets) {
    if (set.archived) continue;
    for (const card of set.cards) {
      const r = reviews.get(card.id + ":" + card.revision);
      if (!r || r.wrong < LEECH_MISSES || r.streak >= LEECH_RECOVERED_STREAK) continue;
      rows.push({ card, setId: set.id, setTitle: set.title, misses: r.wrong });
    }
  }
  return rows.sort((a, b) => b.misses - a.misses || a.card.term.localeCompare(b.card.term));
}
