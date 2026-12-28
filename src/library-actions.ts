// Actions of the converted screens: sources, notes, and pictures on cards and draft questions. Each takes the newest
// library and gives back the next one, finding its items by ID. One that no longer fits throws, and nothing changes.
import type { ChoiceItem, QuestionCollection, QuestionDraft } from "./assessment";
import type { ImportedDocument } from "./documents";
import { blank, id, type Card, type Note, type Source, type Workspace } from "./model";
import { isRef, refHash } from "./media";
import { same } from "./saving";
import type { Place } from "./slow-jobs";
import { validate } from "./storage";

export type Action = (current: Workspace) => Workspace;

function restores(part: Partial<Workspace>) {
  const media = (part.sources ?? []).flatMap((s) => s.revisions.flatMap((r) => (isRef(r.original) ? [refHash(r.original)] : [])));
  try { validate({ format: "lumen-backup", version: 12, workspace: { ...blank(), ...part } }, { version: 12, media }); return true; } catch { return false; }
}
/** Checks one source or note with the rules a backup is restored by, so a fault elsewhere in the library doesn't matter. */
function keepable(kind: "sources" | "notes", item: Source | Note) {
  if (!restores({ [kind]: [item] })) {
    throw new Error(`“${item.title || "Untitled"}” wasn't saved, because a backup couldn't bring it back. Nothing was changed.`);
  }
}
const put = <T extends { id: string }>(all: T[], item: T) => (all.some((x) => x.id === item.id) ? all.map((x) => (x.id === item.id ? item : x)) : [...all, item]);

/** A note's page has to exist in its source, or the whole backup is refused. A note that already has that fault can still be edited. */
export function keepablePage(w: Workspace, note: Note, stored?: Note) {
  const source = w.sources.find((s) => s.id === note.sourceId);
  if (note.sourcePage === undefined || !source || !restores({ sources: [source] })) return;
  if (restores({ sources: [source], notes: [note] }) || (stored && !restores({ sources: [source], notes: [stored] }))) return;
  throw new Error(`Not saved: “${source.title}” has no page ${note.sourcePage}. Go to a page it has, then save the note again.`);
}

export const addSource = (source: Source): Action => (w) => {
  if (w.sources.some((s) => s.id === source.id)) return w;
  keepable("sources", source);
  return { ...w, sources: [...w.sources, source] };
};
/** A file that was read, as a source to keep. `original` is where its exact bytes are. */
export function sourceFrom(file: Omit<ImportedDocument, "original">, original: string, location = ""): Source {
  const revision = { id: id(), text: file.text, original, name: file.name, modified: file.modified, created: Date.now(), ...(file.extraction ? { extraction: file.extraction } : {}) };
  const kind = file.extraction?.adapter === "pdfjs" ? "PDF" : file.extraction?.adapter === "mammoth" ? "Word" : /\.(md|markdown)$/i.test(file.name) ? "Markdown" : "Plain text";
  return { id: id(), title: file.title?.trim() || file.name.replace(/\.(md|txt|markdown|pdf|docx)$/i, ""), location: location || file.name, author: file.author || "", kind, current: revision.id, missing: false, revisions: [revision] };
}
/** Changes the source as it is by now. */
export const editSource = (id: string, edit: (s: Source) => Partial<Source>): Action => (w) => {
  const source = w.sources.find((s) => s.id === id);
  if (!source) throw new Error("That source was removed. Nothing was changed.");
  const next = { ...source, ...edit(source) };
  keepable("sources", next);
  return { ...w, sources: put(w.sources, next) };
};
export const addRevision = (id: string, kind: string, revision: Source["revisions"][number]) =>
  editSource(id, (s) => ({ kind, current: revision.id, missing: false, revisions: [...s.revisions, revision] }));

/**
 * Saves a whole note from an editor. `seen` is the note as that editor last knew it, or nothing for a new one. If
 * the stored one is different by now, the words stay in the editor and nothing is saved over it.
 */
export const saveNote = (note: Note, seen: Note | undefined): Action => (w) => {
  const stored = w.notes.find((n) => n.id === note.id);
  if (seen && !stored) throw new Error(`Not saved: “${note.title || "Untitled note"}” was deleted meanwhile. Copy your words into a new note to keep them.`);
  if (stored && !same(stored, seen)) throw new Error(`Not saved: “${note.title || "Untitled note"}” was changed somewhere else meanwhile. Copy your words, then open it again.`);
  keepable("notes", note);
  keepablePage(w, note, stored);
  return { ...w, notes: put(w.notes, note) };
};

export type Side = "termImage" | "definitionImage";
export const cardPicture = (setId: string, cardId: string, side: Side): Place<Card> => ({
  name: `card/${setId}/${cardId}/${side}`,
  find: (w) => w.sets.find((s) => s.id === setId)?.cards.find((c) => c.id === cardId),
  part: (c) => c[side],
});
const bodyOf = (d: QuestionDraft) => JSON.parse(d.body) as QuestionCollection;
export const draftPicture = (draftId: string, itemId: string): Place<QuestionDraft> => ({
  name: `draft/${draftId}/${itemId}`,
  find: (w) => w.questionDrafts?.find((d) => d.id === draftId),
  // A removed question counts as a change there too.
  part: (d) => { const q = bodyOf(d).items.find((x) => x.id === itemId); return q ? [q.image?.src] : "gone"; },
});
/** Changes one question of a saved draft as it is by now. */
export const editDraftItem = (draftId: string, itemId: string, edit: (q: ChoiceItem) => Partial<ChoiceItem>): Action => (w) => {
  const draft = w.questionDrafts?.find((d) => d.id === draftId), body = draft && bodyOf(draft);
  if (!body?.items.some((q) => q.id === itemId)) throw new Error("That question was removed. Nothing was changed.");
  const next = { ...draft!, body: JSON.stringify({ ...body, items: body.items.map((q) => (q.id === itemId ? { ...q, ...edit(q) } : q)) }), updated: Date.now() };
  return { ...w, questionDrafts: w.questionDrafts!.map((d) => (d.id === draftId ? next : d)) };
};
