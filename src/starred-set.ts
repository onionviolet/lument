import { newCard, type Card, type Session, type SetData, type Workspace } from "./model";
import type { StarredEntry } from "./starred-cards";

const readerTag = "starred in reader";

// Add starred words to the set with this title, or make one. Words already in the set are skipped.
export function addStarredSet(sets: SetData[], title: string, entries: StarredEntry[]) {
  const existing = sets.find((set) => set.title === title && !set.archived);
  const known = new Set(existing?.cards.map((card) => card.term.trim()) ?? []);
  const fresh = entries.filter((entry) => !known.has(entry.term)).map((entry) => ({
    ...newCard(), term: entry.term, definition: entry.definition, readerDefinition: entry.definition, tags: readerTag,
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

// Whether the definition is still the one the reader wrote. A card saved before that was
// recorded counts only while it is at revision 1 (a definition edit moves it), keeps the
// reader's tag and is the only card for its term (Duplicate restarts a copy at revision 1).
function untouched(card: Card, cards: Card[]) {
  if (card.readerDefinition !== undefined) return card.definition === card.readerDefinition;
  return card.revision === 1 && card.tags === readerTag &&
    cards.filter((other) => other.term.trim() === card.term.trim()).length === 1;
}

type Correction = { from: string; card: Card };

// An unfinished session holds copies of its cards and of the text it will ask. A question
// already answered keeps what was shown; its card copy is corrected for any repeat.
function refreshSession(session: Session, corrections: Map<string, Correction>): Session {
  // An old meaning that another card still has may be that card's distractor, so leave it.
  const stillUsed = new Set(session.questions.filter((q) => !corrections.has(q.card.id)).map((q) => q.card.definition));
  const renamed = new Map([...corrections.values()].filter((c) => !stillUsed.has(c.from)).map((c) => [c.from, c.card.definition]));
  let changed = false;
  const questions = session.questions.map((question) => {
    const correction = corrections.get(question.card.id);
    const next = correction ? { ...question, card: correction.card } : { ...question };
    if (!(question.id in session.responses)) {
      const own = (text: string) => correction && text === correction.from ? correction.card.definition : text;
      const any = (text: string) => own(renamed.get(text) ?? text);
      next.prompt = own(question.prompt);
      next.expected = own(question.expected);
      next.choices = [...new Set(question.choices.map(any))];
      if (question.statement !== undefined) next.statement = any(question.statement);
      if (question.accepted) next.accepted = [...new Set(question.accepted.map(own))];
    }
    if (JSON.stringify(next) === JSON.stringify(question)) return question;
    changed = true;
    return next;
  });
  return changed ? { ...session, questions } : session;
}

// A lesson meaning was corrected: carry it to the cards the reader made for this lesson.
// Revisions do not move, so each card keeps its review record. `define` returns the lesson's
// meaning for a term, or nothing when the lesson does not give one.
export function refreshStarredSet(w: Workspace, title: string, define: (term: string) => string | undefined): Workspace {
  const set = w.sets.find((other) => other.title === title && !other.archived);
  if (!set) return w;
  const corrections = new Map<string, Correction>();
  const cards = set.cards.map((card) => {
    const definition = define(card.term.trim());
    if (!definition || definition === card.definition || !untouched(card, set.cards)) return card;
    const next = { ...card, definition, readerDefinition: definition };
    corrections.set(card.id, { from: card.definition, card: next });
    return next;
  });
  if (!corrections.size) return w;
  return {
    ...w,
    sets: w.sets.map((other) => other === set ? { ...set, cards, updated: Math.max(Date.now(), set.updated + 1) } : other),
    sessions: w.sessions.map((session) =>
      session.done || !session.setIds.includes(set.id) ? session : refreshSession(session, corrections)),
  };
}
