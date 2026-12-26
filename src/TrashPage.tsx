import { RotateCcw, Trash2 } from "lucide-react";
import type { TrashEntry, Workspace } from "./model";
import { askConfirm } from "./confirm";
import { daysLeft, purgeTrash, restoreTrash, TRASH_DAYS } from "./trash";
import { date, Empty } from "./ui-core";

// Deleted sets and notes, newest first. Restoring is undoable from the save bar;
// Delete now and Empty ask first.
export function TrashPage({
  w,
  mutateLatest,
  notify,
}: {
  w: Workspace;
  /** Returns the undo step it made, for the Undo beside the notice. */
  mutateLatest: (fn: (current: Workspace) => Workspace) => number | undefined;
  notify: (message: string, undoes?: number) => void;
}) {
  const entries = [...(w.trash || [])].sort((a, b) => b.deletedAt - a.deletedAt);
  const name = (t: TrashEntry) => t.item.title || (t.kind === "set" ? "Untitled set" : "Untitled note");

  function restore(ids: string[]) {
    // Decide from the current workspace so the message matches what is written.
    const { restored, kept } = restoreTrash(w, ids);
    if (restored.length && mutateLatest((current) => restoreTrash(current, ids).w) === undefined) return;
    if (restored.length)
      notify(
        restored.length === 1 ? `Restored “${name(restored[0])}”.` : `Restored ${restored.length} items.`,
      );
    if (kept.length)
      notify(`${kept.length === 1 ? `“${name(kept[0])}” is` : `${kept.length} items are`} already in your library, so they stayed here.`);
  }
  async function purge(ids: string[]) {
    const one = ids.length === 1 ? entries.find((t) => t.id === ids[0]) : undefined;
    if (
      !(await askConfirm(
        one
          ? `Delete “${name(one)}” now instead of in ${daysLeft(one)} days? Saved responses stay in history.`
          : `Delete all ${ids.length} items in Recently deleted now? Saved responses stay in history.`,
        { title: one ? "Delete now" : "Empty Recently deleted", confirmLabel: one ? "Delete now" : "Empty", danger: true },
      ))
    )
      return;
    const step = mutateLatest((current) => purgeTrash(current, ids));
    if (step === undefined) return;
    if (one) notify(`Deleted “${name(one)}”.`, step);
    else notify("Recently deleted is empty.");
  }

  return (
    <>
      <div className="row between page-top">
        <div>
          <h1>Recently deleted</h1>
          <p className="muted">
            Deleted sets and notes stay here for {TRASH_DAYS} days, then leave for good. Their study history is
            kept either way.
          </p>
        </div>
        {entries.length > 0 && (
          <div className="row trash-actions">
            <button onClick={() => restore(entries.map((t) => t.id))}>
              <RotateCcw size={16} /> Restore all
            </button>
            <button className="danger" onClick={() => void purge(entries.map((t) => t.id))}>
              <Trash2 size={16} /> Empty
            </button>
          </div>
        )}
      </div>
      {entries.length ? (
        <ul className="trash-list" aria-label="Recently deleted items">
          {entries.map((t) => (
            <li className="trash-row" key={t.id} data-trash-id={t.id}>
              <div>
                <strong>{name(t)}</strong>
                <span className="muted small">
                  {t.kind === "set" ? `Set · ${t.item.cards.length} cards` : "Note"} · deleted {date(t.deletedAt)} ·{" "}
                  {daysLeft(t) === 1 ? "1 day left" : `${daysLeft(t)} days left`}
                </span>
              </div>
              <button onClick={() => restore([t.id])}>
                <RotateCcw size={16} /> Restore
              </button>
              <button className="quiet danger" onClick={() => void purge([t.id])}>
                Delete now
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Nothing here">Deleted sets and notes wait here for {TRASH_DAYS} days so you can bring them back.</Empty>
      )}
    </>
  );
}
