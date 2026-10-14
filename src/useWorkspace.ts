import { useCallback, useEffect, useRef, useState } from "react";
import { blank, type Session, type Workspace } from "./model";
import { demo } from "./demo";
import { load, save } from "./storage";
import { withSession } from "./engine";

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
  latest.current = w;
  loaded.current = onLoaded;
  useEffect(() => {
    let live = true;
    load()
      .then(async (stored) => {
        if (!live) return;
        const state = stored || demo();
        if (!stored) await save(state);
        if (!live) return;
        ready.current = true;
        setW(state);
        loaded.current?.(state);
        setStatus("Saved on this device");
      })
      .catch((e) => {
        if (!live) return;
        setW(blank());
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
  const mutate = (next: Workspace) => {
    const now = Date.now();
    if (w && (!undo || now - lastMutate.current > 1500)) setUndo(w);
    lastMutate.current = now;
    setW(next);
  };
  // A change that records evidence. It cannot be undone, and older snapshots are dropped.
  const record = (next: Workspace) => {
    setUndo(null);
    setW(next);
  };
  // Apply a change to the latest state without touching undo (async results).
  const update = (fn: (current: Workspace) => Workspace) =>
    setW((current) => current && fn(current));
  const changeSession = (s: Session) => {
    // A recorded or corrected attempt is evidence; draft responses and navigation are not.
    if (w?.sessions.find((x) => x.id === s.id)?.attempts !== s.attempts)
      setUndo(null);
    update((current) => withSession(current, s));
  };
  const revert = () => {
    if (!undo) return;
    setW(undo);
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
    changeSession,
    revert,
    persist,
  };
}
