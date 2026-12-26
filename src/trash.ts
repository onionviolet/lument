// Recently deleted: deleted sets and notes wait here for TRASH_DAYS before they are
// removed for good. Study history and reviews are never part of an entry; they stay
// where they were, as they did before this shelf existed.
import type { Note, SetData, TrashEntry, Workspace } from "./model";

export const TRASH_DAYS = 30;
const DAY = 86400000;

export const daysLeft = (entry: TrashEntry, now = Date.now()) =>
  Math.max(0, Math.ceil((entry.deletedAt + TRASH_DAYS * DAY - now) / DAY));

// Recently deleted holds one item per ID. A delete that would push out a different one is refused.
function free(w: Workspace, gone: readonly (SetData | Note)[]) {
  const taken = gone.find((item) => w.trash?.some((t) => t.id === item.id));
  if (taken) throw new Error(`“${taken.title || "Untitled"}” can't be deleted yet. Recently deleted already holds an older item with the same ID. Restore that one or delete it for good first.`);
}

export function trashSets(w: Workspace, ids: string[], now = Date.now()): Workspace {
  const gone = w.sets.filter((s) => ids.includes(s.id));
  if (!gone.length) return w;
  free(w, gone);
  return {
    ...w,
    sets: w.sets.filter((s) => !ids.includes(s.id)),
    trash: [
      ...(w.trash || []),
      ...gone.map((item): TrashEntry => ({ id: item.id, kind: "set", item, deletedAt: now })),
    ],
  };
}

export function trashNotes(w: Workspace, ids: string[], now = Date.now()): Workspace {
  const gone = w.notes.filter((n) => ids.includes(n.id));
  if (!gone.length) return w;
  free(w, gone);
  return {
    ...w,
    notes: w.notes.filter((n) => !ids.includes(n.id)),
    trash: [
      ...(w.trash || []),
      ...gone.map((item): TrashEntry => ({ id: item.id, kind: "note", item, deletedAt: now })),
    ],
  };
}

// Put entries back. A set whose folder is gone comes back outside any folder. An
// entry whose ID (or a card ID) is already in use stays on the shelf.
export function restoreTrash(w: Workspace, ids: string[]): { w: Workspace; restored: TrashEntry[]; kept: TrashEntry[] } {
  const chosen = (w.trash || []).filter((t) => ids.includes(t.id));
  const cards = new Set(w.sets.flatMap((s) => s.cards.map((c) => c.id)));
  const sets: SetData[] = [];
  const notes: Note[] = [];
  const restored: TrashEntry[] = [];
  const kept: TrashEntry[] = [];
  for (const t of chosen) {
    if (t.kind === "set") {
      const clash = w.sets.some((s) => s.id === t.id) || t.item.cards.some((c) => cards.has(c.id));
      if (clash) {
        kept.push(t);
        continue;
      }
      const folder = w.folders.some((f) => f.id === t.item.folderId);
      sets.push(folder ? t.item : { ...t.item, folderId: undefined });
      t.item.cards.forEach((c) => cards.add(c.id));
    } else {
      if (w.notes.some((n) => n.id === t.id)) {
        kept.push(t);
        continue;
      }
      notes.push(t.item);
    }
    restored.push(t);
  }
  if (!restored.length) return { w, restored, kept };
  const back = new Set(restored.map((t) => t.id));
  return {
    w: {
      ...w,
      sets: sets.length ? [...w.sets, ...sets] : w.sets,
      notes: notes.length ? [...w.notes, ...notes] : w.notes,
      trash: (w.trash || []).filter((t) => !back.has(t.id)),
    },
    restored,
    kept,
  };
}

export function purgeTrash(w: Workspace, ids: string[]): Workspace {
  if (!(w.trash || []).some((t) => ids.includes(t.id))) return w;
  return { ...w, trash: w.trash!.filter((t) => !ids.includes(t.id)) };
}

// Entries past their time leave on load. Returns the same workspace when none have.
export function expireTrash(w: Workspace, now = Date.now()): Workspace {
  const left = (w.trash || []).filter((t) => !(now - t.deletedAt >= TRASH_DAYS * DAY));
  return left.length < (w.trash?.length ?? 0) ? { ...w, trash: left } : w;
}
