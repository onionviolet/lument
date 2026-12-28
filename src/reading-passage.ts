// The words picked in a reading, and where kept words are. The page draws its text differently from how it is saved (Markdown
// signs, a printed page's broken lines), so each passage is known both as it is drawn and as the saved text has it.
import { useEffect, type RefObject } from "react";
import { findLike, quoteAt, type Quote } from "./board/anchor";
import { coveredBy, drawn, mark, rangeAt } from "./board/dom";
import { hideable, rawExcerpt, type Hideable } from "./board/questions";
import { linkNoteToCourse } from "./course-workspace";
import { id, type Course, type Note, type Source } from "./model";

// Words that already carry a note, and Chinese words with a card, are buttons here, and they are still part of the text.
const NOT_TEXT = ".katex-mathml, input, textarea, svg, rt, rp, [role=tooltip], .word-card, .sr-only, [data-not-text], button:not(.reading-mark > button)";
export interface Passage extends Quote { /** The saved text word for word, as a question has to quote it. */ excerpt: string; page?: number; hide?: Hideable; range: Range }

/** `same` says that the saved text is drawn as it is, without Markdown signs to leave out. */
export function pick(root: Element, range: Range, saved: string, same: boolean, page?: number): Passage | undefined {
  const d = drawn(root, NOT_TEXT), at = coveredBy(d, range);
  if (!at) return undefined;
  const words = quoteAt(d.text, at.start, at.end), own = same ? findLike(saved, words) : undefined;
  const text = own ? saved : d.text, here = own ?? at, kept = own ? quoteAt(saved, own.start, own.end) : words;
  return { ...kept, excerpt: own ? kept.quote : rawExcerpt(saved, words.quote) ?? words.quote, hide: hideable(text, here, saved), range, ...(page ? { page } : {}) };
}
const short = (text: string, most = 60) => { const line = text.trim().replace(/\s+/g, " "); return line.length > most ? line.slice(0, most - 1).trimEnd() + "…" : line; };
export const titleFor = (quote: string) => `“${short(quote)}”`;
/** What was written about the words, or a bare highlight. It is named by the words, so several from one reading can be told apart. */
export function noteOn(source: Source, revision: string, passage: Passage, text: string, course?: Course): Note {
  const now = Date.now();
  const note: Note = { id: id(), title: titleFor(passage.quote), body: text, sourceId: source.id, sourceRevision: revision, excerpt: passage.quote, before: passage.before, after: passage.after,
    ...(passage.page ? { sourcePage: passage.page } : {}), created: now, updated: now, authorship: "learner", reviewed: true };
  return course ? linkNoteToCourse(note, course) : note;
}

/** Marks the words of these notes on the page, without changing it. The page can draw its text late and in parts, so it is watched. */
export function useMarks(area: RefObject<HTMLElement | null>, notes: Pick<Note, "excerpt" | "before" | "after" | "sourcePage">[], pages: boolean, again: string) {
  const key = notes.map((n) => [n.excerpt, n.before, n.sourcePage].join("\u0000")).join("\u0001") + again;
  useEffect(() => {
    const root = area.current;
    if (!root || !notes.length) return;
    let frame = 0;
    const draw = () => {
      const ranges: Range[] = [];
      for (const page of new Set(notes.map((n) => (pages ? n.sourcePage : undefined)))) {
        const on = page ? root.querySelector(`.page[data-page-number="${page}"] .textLayer`) : pages ? null : root;
        if (!on) continue;
        const d = drawn(on, NOT_TEXT);
        for (const n of notes) {
          if (pages && n.sourcePage !== page) continue;
          const at = findLike(d.text, { quote: n.excerpt!, before: n.before, after: n.after }), range = at && rangeAt(d, at.start, at.end);
          if (range && !range.startContainer.parentElement?.closest(".reading-mark")) ranges.push(range);
        }
      }
      mark("own-notes", ranges);
    };
    const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
    const watch = new MutationObserver(soon);
    watch.observe(root, { childList: true, subtree: true });
    soon();
    return () => { cancelAnimationFrame(frame); watch.disconnect(); mark("own-notes", []); };
  }, [key]);
}
