import { pinyin } from "pinyin-pro";
import { chineseSense, rankSenses, type ChineseDictionary } from "./chinese-dictionary";
import type { LessonWordHelp } from "./chinese-lesson-help";
import { extractTerms, type TermIndex } from "./term-glossary";
export { addStarredSet, refreshStarredSet } from "./starred-set";

export type StarredEntry = { term: string; definition: string };

const authored = /\{\{([^{}|\n]+)\|([^{}|\n]+)\|([^{}|\n]+)\}\}/gu;

function authoredNotes(text: string) {
  const notes = new Map<string, { reading: string; meaning: string }>();
  for (const [, term, reading, meaning] of text.matchAll(authored)) {
    if (!notes.has(term.trim())) notes.set(term.trim(), { reading: reading.trim(), meaning: meaning.trim() });
  }
  return notes;
}

// The meaning a lesson itself gives each word, never the dictionary's. Its files (word list,
// passage, practice) share one card set, so `texts` holds all of them: where they give a word
// different meanings there is no telling which one a card should follow, and it gets none.
// The order matches the one cards are made in: hover term, then word list, then inline gloss.
export function lessonMeanings(texts: string[], help?: ReadonlyMap<string, LessonWordHelp>, shared?: TermIndex) {
  const files = texts.map((text) => ({ terms: extractTerms(text, ""), notes: authoredNotes(text) }));
  const only = (values: string[]) => new Set(values).size === 1 ? values[0] : undefined;
  return (term: string): string | undefined => {
    if (!texts.some((text) => text.includes(term))) return;
    const hover = files.flatMap((file) => file.terms.get(term.toLowerCase())?.summary ?? []);
    if (hover.length) return only(hover);
    const elsewhere = shared?.get(term.toLowerCase())?.summary;
    if (elsewhere) return elsewhere;
    const notes = files.flatMap((file) => file.notes.get(term) ?? []);
    const word = help?.get(term);
    const define = (reading: string | undefined, meaning: string) => `${reading || pinyin(term)} · ${meaning}`;
    if (word?.meaning) return define(word.reading || notes[0]?.reading, word.meaning);
    return only(notes.map((note) => define(note.reading, note.meaning)));
  };
}

// Turn reader stars into card text. The lesson's own glosses win over the dictionary.
export function starredEntries(
  words: string[],
  text: string,
  help?: ReadonlyMap<string, LessonWordHelp>,
  dictionary?: ChineseDictionary,
): StarredEntry[] {
  const notes = authoredNotes(text);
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
