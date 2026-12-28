// Puts a reading from the library on a board, with the notes already written on it.
import type { Source, SourceRevision, Workspace } from "../model";
import { noteText as words } from "../course-workspace";
import { readingOf } from "../pdf-text";
import { findLike, quoteAt } from "./anchor";
import { cardsOf, changeCards, newBoard, type Board, type CardChange, type Place } from "./model";
import { around, beside, freePlace, roughly, SIZE } from "./place";

const boards = (w: Workspace) => (w.boards ?? []).filter((b) => !b.gone);
const cardOf = (b: Board, source: string) => cardsOf(b).find((c) => c.kind === "reading" && c.source?.id === source);
/** The boards, those that hold this reading first. */
export const boardsFor = (w: Workspace, source: string) => boards(w).map((b) => ({ id: b.id, title: b.title, card: cardOf(b, source)?.id })).sort((a, b) => Number(!!b.card) - Number(!!a.card));

const rounded = (p: Place): Place => ({ x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h) });
/** `to` is a board's id, or nothing for a new one. The reading goes beside what is there, and its notes beside it, level with their words. */
export function sendReading(w: Workspace, source: Source, revision: SourceRevision, to: string | undefined, device: string, wide: boolean): { w: Workspace; board: string; card: string; printed: boolean } {
  const old = to ? boards(w).find((b) => b.id === to) : undefined;
  if (to && !old) throw new Error("That board is gone.");
  const there = old && cardOf(old, source.id);
  if (there) return { w, board: old.id, card: there.id, printed: false };
  const text = readingOf(revision);
  if (!text.trim()) throw new Error("This reading has no text to put on a board.");
  const printed = wide && revision.extraction?.adapter === "pdfjs", id = crypto.randomUUID(), taken = old ? cardsOf(old).map(roughly) : [], all = around(taken);
  const size = printed ? { ...SIZE.reading, w: 820 } : SIZE.reading, place = rounded(freePlace(taken, { x: all ? all.x + all.w + 90 : 0, y: all?.y ?? 0, ...size }));
  const home = roughly({ id, kind: "reading", place, text, at: {} }), pages = revision.extraction?.pages, changes: CardChange[] = [{ id, kind: "reading", set: { place, text, by: "you", title: source.title, source: { id: source.id, revision: revision.id } } }];
  taken.push(home);
  const notes = w.notes.filter((n) => n.sourceId === source.id && n.sourceRevision === revision.id && n.authorship === "learner" && words(n))
    .map((n) => ({ n, at: n.excerpt ? findLike(text, { quote: n.excerpt, before: n.before, after: n.after }) : undefined })).sort((a, b) => (a.at?.start ?? 0) - (b.at?.start ?? 0));
  for (const { n, at } of notes) {
    // On printed pages, by the page it is on. In text, by how far down the words are.
    const level = printed && n.sourcePage && pages ? (n.sourcePage - 1) * 1080 : ((at?.start ?? 0) / text.length) * home.h;
    const spot = beside(home, level, { w: SIZE.note.w, h: roughly({ id: "", kind: "note", place: { x: 0, y: 0, ...SIZE.note }, text: words(n), at: {} }).h }, taken);
    taken.push(spot);
    changes.push({ id: crypto.randomUUID(), kind: "note", set: { place: rounded(spot), by: "you", text: words(n), from: [{ card: id, ...(at ? quoteAt(text, at.start, at.end) : {}) }] } });
  }
  const board = changeCards(old ?? newBoard(source.title, device), changes, device);
  return { w: { ...w, boards: old ? w.boards!.map((b) => (b === old ? board : b)) : [...(w.boards ?? []), board] }, board: board.id, card: id, printed };
}
