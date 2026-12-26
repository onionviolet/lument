import { useEffect, useRef, useState } from "react";
import { STALE } from "./db";
import { blank, type Session, type Workspace } from "./model";
import { demo } from "./demo";
import { createLibrary, type LibraryView } from "./library-store";
import { readsOnly, whenFree } from "./owner";
import { slowJobsRunning } from "./slow-jobs";
import { load, loadOrSeed, save } from "./storage";
import { withSession } from "./engine";
import { expireTrash } from "./trash";
import { onLeaving } from "./quit";
import { handInTyping } from "./typing";

// Evaluate fallible transforms before React schedules a render. Callers can
// catch validation errors, and failed changes never alter undo or current state.
export function applyLatestWorkspace(
  latest: { current: Workspace | null },
  change: (current: Workspace) => Workspace,
  commit: (next: Workspace, previous: Workspace) => void,
) {
  const previous = latest.current;
  if (!previous) return;
  const next = change(previous);
  if (next === previous) return;
  latest.current = next;
  commit(next, previous);
}

/** What a screen gets back from handing over a whole library. False: it was refused, and a message says why, so the screen must not move on. */
export type Refusable = number | boolean | undefined | void;
export type Act = ReturnType<typeof createLibrary>["act"];
const opening: LibraryView = { w: null, undo: null, undoId: undefined, status: "Opening local workspace…", storageError: "", stopped: false };

/**
 * The app's and the course desk's hold on the library. `library-store.ts` owns changing, saving and Undo.
 * `mutate` and `record` are for screens that still hand over a whole library. `act` is for the ones that hand over
 * one action, applied to the newest library.
 */
export function useWorkspace(onLoaded?: (w: Workspace) => void, { say, seed = true }: { say?: (message: string) => void; seed?: boolean } = {}) {
  const [view, setView] = useState(opening), [missing, setMissing] = useState(false), [free, setFree] = useState(false);
  const loaded = useRef(onLoaded), tell = useRef(say);
  loaded.current = onLoaded;
  tell.current = say;
  const [library] = useState(() => createLibrary({ save, show: setView, say: (m) => tell.current?.(m), behind: (e) => (e as Error)?.message === STALE }));
  useEffect(() => {
    let live = true;
    (seed ? loadOrSeed(readsOnly() ? blank : demo) : load())
      .then((state) => {
        if (!live) return;
        if (!state) return setMissing(true);
        // Recently deleted entries past their time leave now; the next save removes them.
        const w = expireTrash(state);
        library.start(w);
        loaded.current?.(w);
      })
      .catch((e) => {
        if (live) library.start(blank(), (e as Error).message);
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => readsOnly() ? whenFree(() => setFree(true)) : undefined, []);
  useEffect(() => {
    const look = (first: boolean) => {
      if (first) handInTyping();
      if (first && library.unsaved()) void library.write();
      const slow = slowJobsRunning();
      return { clear: !library.unsaved() && !slow, failed: library.view().storageError, lost: [library.lost(), slow ? "a file that is still being read or stored" : ""].filter(Boolean).join(", and ") };
    };
    const before = (e: BeforeUnloadEvent) => {
      if (look(true).clear) return;
      e.preventDefault();
      e.returnValue = "Changes have not finished saving.";
    };
    const stop = onLeaving(look);
    window.addEventListener("beforeunload", before);
    return () => { stop(); window.removeEventListener("beforeunload", before); };
  }, []);
  const { w } = view;
  /** An undoable edit from a screen that hands over a whole library. Edits of the same thing within 1.5 s share one Undo. */
  const mutate = (next: Workspace, separateUndo = false) => {
    if (!w) return false;
    const { went, undoId } = library.fromScreen(w, next, { undo: separateUndo ? "separate" : "join" });
    return went ? undoId : false;
  };
  /** A change that records evidence. It cannot be undone, and an earlier Undo goes too. False when it was refused. */
  const record = (next: Workspace, immediate = false) => !!w && library.fromScreen(w, next, { undo: "end", now: immediate }).went;
  /** An undoable edit of the newest library. Gives back its Undo step. */
  const mutateLatest = (fn: (current: Workspace) => Workspace, separateUndo = true) => library.change(fn, { undo: separateUndo ? "separate" : "join" });
  /** A change from outside the editor, such as a set another app created. Undo is cleared. */
  const external = (fn: (current: Workspace) => Workspace, immediate = false) => { library.change(fn, { undo: "end", now: immediate }); };
  /** A change that isn't undoable itself and leaves the last Undo alone. */
  const update = (fn: (current: Workspace) => Workspace) => { if (!readsOnly()) library.change(fn, { undo: "leave" }); };
  /** A switch the learner flips. It isn't an edit, so the Undo of the edit before it stays. False when it was refused. */
  const choose = (fn: (current: Workspace) => Workspace) => {
    const before = library.view().w;
    library.change(fn, { undo: "leave" });
    return library.view().w !== before;
  };
  const changeSession = (s: Session) => {
    // A recorded or corrected attempt is evidence; draft responses and navigation are not.
    const evidence = library.view().w?.sessions.find((x) => x.id === s.id)?.attempts !== s.attempts;
    library.change((current) => withSession(current, s), { undo: evidence ? "end" : "leave" });
  };
  return { ...view, missing, readOnly: readsOnly(), free, mutate, record, update, mutateLatest, choose, external, act: library.act, changeSession, revert: library.revert, persist: () => void library.write() };
}
