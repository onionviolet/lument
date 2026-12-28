import { useEffect, useRef, useState } from "react";
import { FolderOpen } from "lucide-react";
import { getBlob, putBlobs } from "../db";
import type { Workspace } from "../model";
import { deviceId, keepSeen, seenOn } from "./device";
import type { Board } from "./model";
import { FolderSync, join, type Pass, type SharedFolder } from "./sync";

export interface SharedState { folder: string | null; pass?: Pass; at?: number; problem?: string; busy: boolean; choose: () => void; stop: () => void; check: () => void }
const folderBridge = (): SharedFolder | undefined => (import.meta.env.DEV ? (globalThis as { lumenTestFolder?: SharedFolder }).lumenTestFolder : undefined) ?? window.lumenDesktop?.board?.shared;

/** Keeps the boards in step with the shared folder while the board page is open. Undefined where there is no folder to be had. */
export function useShared(w: Workspace | null, update: (fn: (w: Workspace) => Workspace) => void, put: (w: Workspace, b: Board) => Workspace, off: boolean): SharedState | undefined {
  const [bridge] = useState(folderBridge), [state, setState] = useState<{ folder: string | null; pass?: Pass; at?: number; problem?: string; busy: boolean }>({ folder: null, busy: false });
  const boards = useRef<Board[]>([]), sync = useRef<FolderSync>(undefined), running = useRef(false), again = useRef(false), folder = useRef<string | null>(null), stopped = useRef(off);
  boards.current = w?.boards ?? [];
  stopped.current = off || !w;
  const check = useRef(async () => {});
  check.current = async () => {
    if (!bridge || !folder.current || stopped.current) return;
    if (running.current) { again.current = true; return; }
    running.current = true;
    const started = folder.current;
    setState((s) => ({ ...s, busy: true }));
    try {
      sync.current ??= new FolderSync(bridge, deviceId(), {
        boards: () => boards.current, seen: seenOn, keepSeen,
        take: (arrived) => {
          let after = boards.current, failed = "";
          const seen = new Map<string, Record<string, string>>();
          update((lib) => {
            const next = arrived.reduce((l, a) => {
              const mine = l.boards?.find((b) => b.id === a.board.id), both = mine ? join({ board: mine, seen: seen.get(mine.id) ?? seenOn(mine.id) }, a, deviceId()) : a;
              try { const done = both.board === mine ? l : put(l, both.board); seen.set(a.board.id, both.seen); return done; } catch (e) { failed = (e as Error).message; return l; }
            }, lib);
            after = next.boards ?? [];
            return next;
          });
          for (const [id, s] of seen) keepSeen(id, s);
          if (failed) throw new Error(failed);
          return (boards.current = after);
        },
        picture: getBlob, putPictures: (all) => putBlobs(all),
      });
      const pass = await sync.current.pass();
      if (folder.current === started) setState((s) => ({ ...s, pass, at: Date.now(), problem: pass.problem, busy: false }));
    } catch (e) { setState((s) => ({ ...s, problem: String((e as Error)?.message ?? e), busy: false })); }
    running.current = false;
    if (again.current) { again.current = false; void check.current(); }
  };
  const use = (path: string | null) => { folder.current = path; sync.current = undefined; setState({ folder: path, busy: false }); void check.current(); };
  const ready = !!w && !off;
  useEffect(() => {
    if (!bridge || !ready) return;
    let live = true;
    void bridge.get().then((path) => { if (live) use(path); }).catch(() => {});
    const look = () => { if (document.visibilityState === "visible") void check.current(); }, every = setInterval(look, 15_000);
    window.addEventListener("focus", look);
    return () => { live = false; clearInterval(every); window.removeEventListener("focus", look); };
  }, [bridge, ready]);
  // A change goes out a moment after it is made.
  useEffect(() => { if (!folder.current) return; const t = setTimeout(() => void check.current(), 1200); return () => clearTimeout(t); }, [w?.boards]);
  if (!bridge) return undefined;
  return { ...state, check: () => void check.current(),
    choose: () => void bridge.choose().then((path) => { if (path) use(path); }).catch((e) => setState((s) => ({ ...s, problem: String(e) }))),
    stop: () => void bridge.clear().then(() => use(null)).catch((e) => setState((s) => ({ ...s, problem: String(e) }))) };
}

export function SharedPart({ shared: s }: { shared: SharedState }) {
  const name = s.folder?.split(/[\\/]/).filter(Boolean).at(-1);
  return <><h3>On your other computers</h3>
    {s.folder ? <>
      <p className="bd-shared"><FolderOpen size={14} aria-hidden /> {name}</p>
      <p role="status">{s.problem ?? (s.busy && !s.at ? "Checking…" : s.pass?.devices ? `In step with ${s.pass.devices} other ${s.pass.devices === 1 ? "computer" : "computers"}.` : "Shared. No other computer has joined yet.")}</p>
      <div className="bd-row"><button className="bd-small" onClick={s.check} disabled={s.busy}>Check now</button><button className="bd-small" onClick={s.stop}>Stop sharing here</button></div>
    </> : <>
      <p>Choose a folder that iCloud Drive, Dropbox or a similar service already copies, then choose the same one on the other computer. All your boards go in it. Your answers and their timing stay on each computer.</p>
      {s.problem && <p role="alert">{s.problem}</p>}
      <div className="bd-row"><button className="bd-small" onClick={s.choose}><FolderOpen size={13} aria-hidden /> Choose a folder</button></div>
    </>}
  </>;
}
