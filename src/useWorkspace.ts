import { useCallback, useEffect, useRef, useState } from "react";
import { blank, type Session, type Workspace } from "./model";
import { demo } from "./demo";
import { loadOrSeed, save } from "./storage";
import { withSession } from "./engine";
import { expireTrash } from "./trash";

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

// One owner for workspace state: loading, debounced persistence, and the undo rule.
// Undo holds one snapshot per burst of edits. Anything that records learning
// evidence (attempts, assessment events, course evidence) clears it, so an older
// snapshot can never erase evidence.
export function useWorkspace(onLoaded?: (w: Workspace) => void) {
  const [w, setW] = useState<Workspace | null>(null),
    [undo, setUndo] = useState<Workspace | null>(null),
    [status, setStatus] = useState("Opening local workspace…"),
    [storageError, setStorageError] = useState("");
  const skipInitialSave = useRef(true),
    ready = useRef(false),
    pending = useRef(false),
    seq = useRef(0),
    chain = useRef(Promise.resolve()),
    latest = useRef<Workspace | null>(null),
    lastMutate = useRef(0),
    loaded = useRef(onLoaded);
  const immediateWrite = useRef<Workspace | null>(null);
  const replace = (next: Workspace) => {
    latest.current = next;
    setW(next);
  };
  loaded.current = onLoaded;
  useEffect(() => {
    let live = true;
    loadOrSeed(demo)
      .then((loadedState) => {
        if (!live) return;
        // Recently deleted entries past their time leave now; the next save removes them.
        const state = expireTrash(loadedState);
        ready.current = true;
        replace(state);
        loaded.current?.(state);
        setStatus("Saved on this device");
      })
      .catch((e) => {
        if (!live) return;
        replace(blank());
        ready.current = true;
        setStorageError((e as Error).message);
        setStatus("Storage unavailable");
      });
    return () => {
      live = false;
    };
  }, []);
  const persist = useCallback((state: Workspace) => {
    const n = ++seq.current;
    pending.current = true;
    setStatus("Saving…");
    chain.current = chain.current
      .catch(() => {})
      .then(() => save(state))
      .then(() => {
        if (n === seq.current && latest.current === state) {
          pending.current = false;
          setStorageError("");
          setStatus("Saved on this device");
        }
      })
      .catch((e) => {
        if (n === seq.current && latest.current === state) {
          setStorageError((e as Error).message);
          setStatus("Not saved · draft kept in this tab");
        }
      });
  }, []);
  useEffect(() => {
    if (!w || !ready.current) return;
    if (skipInitialSave.current) {
      skipInitialSave.current = false;
      return;
    }
    const alreadySaving = immediateWrite.current === w;
    immediateWrite.current = null;
    if (alreadySaving) return;
    const t = setTimeout(() => persist(w), 250);
    pending.current = true;
    setStatus("Saving…");
    return () => clearTimeout(t);
  }, [w, persist]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        e.preventDefault();
        e.returnValue = "Changes have not finished saving.";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, []);
  // An undoable edit. Edits within 1.5 s share one snapshot.
  const mutate = (next: Workspace, separateUndo = false) => {
    const now = Date.now();
    if (w && (separateUndo || !undo || now - lastMutate.current > 1500)) setUndo(w);
    lastMutate.current = now;
    replace(next);
  };
  // A change that records evidence. It cannot be undone, and older snapshots are dropped.
  const record = (next: Workspace) => {
    setUndo(null);
    replace(next);
  };
  // An undoable edit computed from the latest state, for changes that wait on the
  // learner (a confirmation) and must not overwrite anything saved meanwhile.
  const mutateLatest = (fn: (current: Workspace) => Workspace, separateUndo = true) => {
    applyLatestWorkspace(latest, fn, (next, previous) => {
      const now = Date.now();
      if (separateUndo || !undo || now - lastMutate.current > 1500) setUndo(previous);
      lastMutate.current = now;
      setW(next);
    });
  };
  // Apply a change from outside the editor, such as an agent-created set, to the
  // latest state. Undo is cleared so an older snapshot cannot erase it.
  const external = (fn: (current: Workspace) => Workspace, immediate = false) => {
    applyLatestWorkspace(latest, fn, (next) => {
      setUndo(null);
      pending.current = true;
      setStatus("Saving…");
      setW(next);
      if (immediate) {
        immediateWrite.current = next;
        persist(next);
      }
    });
  };
  // Apply a change to the latest state without touching undo (async results).
  const update = (fn: (current: Workspace) => Workspace) =>
    applyLatestWorkspace(latest, fn, (next) => setW(next));
  const changeSession = (s: Session) => {
    // A recorded or corrected attempt is evidence; draft responses and navigation are not.
    if (w?.sessions.find((x) => x.id === s.id)?.attempts !== s.attempts)
      setUndo(null);
    update((current) => withSession(current, s));
  };
  const revert = () => {
    if (!undo) return;
    replace(undo);
    setUndo(null);
  };
  return {
    w,
    undo,
    status,
    storageError,
    mutate,
    record,
    update,
    mutateLatest,
    external,
    changeSession,
    revert,
    persist,
  };
}
