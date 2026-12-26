// The one place the library is changed and saved. It holds a single library in memory: the last save plus everything
// waiting. Each write stores all of it in one transaction, so waiting work keeps its order and an Undo can't come back.
import type { Workspace } from "./model";
import { READS_ONLY, readsOnly } from "./owner";
import { fence, mixesTwins, places, takeBack, whatChanged } from "./saving";
import { noticeChange } from "./slow-jobs";
import { handInTyping } from "./typing";

/** What a change does to Undo: join quick edits of the same thing, always be its own step, clear Undo, or leave it be. */
export type UndoRule = "join" | "separate" | "end" | "leave";
export interface ChangeOptions { undo?: UndoRule; /** Write at once, for work that already kept someone waiting. */ now?: boolean }
type Step = { id: number; before: Workspace; after: Workspace; separate: boolean; at: number };
/** done; gone: another change took its place; touched: later work changed or uses the same thing. */
export type UndoResult = "done" | "gone" | "touched";
export interface LibraryView {
  w: Workspace | null;
  undo: Workspace | null;
  undoId: number | undefined;
  status: string;
  storageError: string;
  /** This window won't save again. */
  stopped: boolean;
}

export const NEWER_ELSEWHERE = "Another Lumen window saved newer work, so this one has stopped saving. Export the draft or copy what you need from here, then reload.";
export const STOPPED = "Nothing was changed, because this window has stopped saving. Export the draft if you need it, then reload.";
export const TWINS = "Not saved: two items in this library share an ID, so Lumen can't tell which one you mean. Nothing was changed.";
const JOIN = 1500, RETRIES = [5_000, 15_000, 60_000];

export function createLibrary({ save, show, say, behind, wait = 250 }: {
  save: (w: Workspace) => Promise<void>;
  show: (view: LibraryView) => void;
  say: (message: string) => void;
  /** Whether a failed save means another window has saved since. */
  behind: (e: unknown) => boolean;
  wait?: number;
}) {
  let now: Workspace | null = null, kept: Workspace | null = null, step: Step | null = null, steps = 0;
  let status = "Opening local workspace…", error = "", stopped = false, tries = 0;
  // Counts every change, Undo included. The library is saved when the last count on the disk is the current one.
  let count = 0, onDisk = 0, refused = false;
  const unsaved = () => onDisk !== count;
  let timer: ReturnType<typeof setTimeout> | undefined, chain = Promise.resolve();
  const view = (): LibraryView => ({ w: now, undo: step?.before ?? null, undoId: step?.id, status, storageError: error, stopped });
  let shown: LibraryView | undefined;
  // Showing draws every page again, so it waits for something to show. A save that starts while it already says "Saving…" has nothing.
  const refresh = () => {
    const next = view(), last = shown;
    if (last && (Object.keys(next) as (keyof LibraryView)[]).every((k) => Object.is(last[k], next[k]))) return;
    show(shown = next);
  };
  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(write, ms); };

  function write() {
    clearTimeout(timer);
    if (!now || stopped || readsOnly()) return chain;
    status = "Saving…";
    refresh();
    chain = chain.then(async () => {
      // By its turn, a write takes the newest library. One that has nothing left to do is skipped.
      const state = now!, mine = count;
      if (stopped) return;
      if (onDisk === mine && !error) { status = "Saved on this device"; refresh(); return; }
      try {
        await save(state);
        tries = 0;
        onDisk = mine;
        kept = state;
        if (!unsaved()) { error = ""; status = "Saved on this device"; refresh(); }
      } catch (e) {
        // Words still being typed go into the draft first. After that nothing more is taken.
        if (behind(e)) { handInTyping(); stopped = true; error = NEWER_ELSEWHERE; status = "Not saved · newer work in another window"; clearTimeout(timer); refresh(); return; }
        error = (e as Error).message;
        status = "Not saved · draft kept in this tab";
        // Whatever is in memory by then is written, so nothing old can come back.
        later(RETRIES[Math.min(tries++, RETRIES.length - 1)]);
        refresh();
      }
    });
    return chain;
  }
  function put(next: Workspace, { undo = "join", now: atOnce }: ChangeOptions): number | undefined {
    const before = now!, at = Date.now();
    noticeChange(before, next);
    now = next;
    if (undo === "end") step = null;
    else if (undo !== "leave") {
      const joins = undo === "join" && step && !step.separate && step.after === before && at - step.at <= JOIN && places(step.before, step.after) === places(before, next);
      step = joins ? { ...step!, after: next, at } : { id: ++steps, before, after: next, separate: undo === "separate", at };
    }
    count++;
    if (!stopped) { status = error ? status : "Saving…"; if (atOnce) void write(); else later(wait); }
    refresh();
    return undo === "end" || undo === "leave" ? undefined : step?.id;
  }
  /** Changes the newest library. Throws whatever `fn` throws, and then nothing has changed. */
  function change(fn: (current: Workspace) => Workspace, options: ChangeOptions = {}): number | undefined {
    if (!now) return undefined;
    if (readsOnly()) { say(READS_ONLY); return undefined; }
    if (stopped) { say(STOPPED); return undefined; }
    const next = fn(now);
    if (next === now) return undefined;
    if (mixesTwins(now, next)) { refused = true; say(TWINS); return undefined; }
    return put(next, options);
  }
  return {
    view,
    /** The library as it was read. A failed read starts empty and never saves over what is stored. */
    start(w: Workspace, failed?: string) {
      now = kept = w; step = null; onDisk = count; stopped = failed !== undefined; error = failed ?? "";
      status = failed !== undefined ? "Storage unavailable" : readsOnly() ? "Reading only" : "Saved on this device";
      refresh();
    },
    change,
    /** One action from a converted screen. When it doesn't fit the newest library, nothing changes and the reason is shown. */
    act(fn: (current: Workspace) => Workspace, options?: ChangeOptions): number | undefined {
      try { return change(fn, options); } catch (e) { say((e as Error).message); return undefined; }
    },
    /** A whole library from a screen that isn't converted yet, made from the one it was drawn with. `went` says whether it was taken. */
    fromScreen(seen: Workspace, next: Workspace, options?: ChangeOptions): { went: boolean; undoId?: number } {
      if (next === seen) return { went: true };
      refused = false;
      let went = !!now && !readsOnly() && !stopped;
      const undoId = change((current) => {
        const joined = fence(seen, next, current);
        if ("value" in joined) return joined.value;
        went = false;
        say(`Not saved: something else just changed ${joined.refused}, so this edit was left out. Check it and try again.`);
        return current;
      }, options);
      return { went: went && !refused, undoId };
    },
    /** Takes back the named step and keeps everything saved since. */
    revert(id: number): UndoResult {
      if (!step || !now || step.id !== id || readsOnly() || stopped) return "gone";
      const back = takeBack(step.before, step.after, now);
      if (!back) { step = null; refresh(); return "touched"; }
      put(back, { undo: "end" });
      return "done";
    },
    write,
    unsaved,
    /** What isn't on the disk yet, in words. */
    lost: () => (now && kept && unsaved() ? whatChanged(kept, now) : ""),
    close: () => clearTimeout(timer),
  };
}
