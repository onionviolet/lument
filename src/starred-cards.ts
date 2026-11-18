import { pinyin } from "pinyin-pro";
import { chineseSense, rankSenses, type ChineseDictionary } from "./chinese-dictionary";
import type { LessonWordHelp } from "./chinese-lesson-help";
import { newCard, type SetData } from "./model";

export type StarredEntry = { term: string; definition: string };

const authored = /\{\{([^{}|\n]+)\|([^{}|\n]+)\|([^{}|\n]+)\}\}/gu;

// Turn reader stars into card text. The lesson's own glosses win over the dictionary.
export function starredEntries(
  words: string[],
  text: string,
  help?: ReadonlyMap<string, LessonWordHelp>,
  dictionary?: ChineseDictionary,
): StarredEntry[] {
  const notes = new Map<string, { reading: string; meaning: string }>();
  for (const [, term, reading, meaning] of text.matchAll(authored)) {
    if (!notes.has(term.trim())) notes.set(term.trim(), { reading: reading.trim(), meaning: meaning.trim() });
  }
  return words.map((term) => {
    const lesson = help?.get(term);
    const note = notes.get(term);
    let reading = lesson?.reading ?? note?.reading ?? "";
    let meaning = lesson?.meaning ?? note?.meaning ?? "";
    if (!meaning) {
      const fallback = reading || pinyin(term);
      const entries = dictionary?.get(term);
      if (entries?.length) {
        const senses = rankSenses(entries, fallback).slice(0, 2).map((line) => chineseSense(line, fallback));
        reading ||= senses[0].reading;
        meaning = senses.map((sense) => sense.text).join("; ");
      }
    }
    reading ||= pinyin(term);
    return { term, definition: meaning ? `${reading} · ${meaning}` : reading };
  });
}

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
