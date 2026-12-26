// Only one Lumen window may save. The browser hands out the right to do so, before anything is read, upgraded or
// repaired, and takes it back when the window closes, reloads or crashes.
const NAME = "lumen-library";
let reading = false;
let freed = false;
const waiting = new Set<() => void>();

/** Whether this window only shows the library, because another one is saving. */
export const readsOnly = () => reading;
export const READS_ONLY = "This window only shows your library, because Lumen is open in another window. Nothing was changed.";

/** Asks for the right to save. A page that is being reloaded gives it up a moment late, so this waits briefly. */
export async function claimLibrary(locks: LockManager | null | undefined = globalThis.navigator?.locks, desktop = !!globalThis.window?.lumenDesktop, patience = 1500): Promise<"saves" | "reads"> {
  // The desktop app opens one window and never a second copy. Any other browser without locks can't be sure.
  if (!locks) { reading = !desktop; return reading ? "reads" : "saves"; }
  const hold = () => new Promise<never>(() => {});
  const got = await new Promise<boolean>((answer) => {
    const giveUp = new AbortController(), timer = setTimeout(() => giveUp.abort(), patience);
    locks.request(NAME, { signal: giveUp.signal }, () => { clearTimeout(timer); answer(true); return hold(); }).catch(() => answer(false));
  });
  reading = !got;
  // The right is held once it arrives, but this window has already read an older library, so it has to start again.
  if (reading) void locks.request(NAME, () => { freed = true; waiting.forEach((tell) => tell()); return hold(); }).catch(() => {});
  return got ? "saves" : "reads";
}
/** Calls back once the other window is gone. Returns how to stop listening. */
export function whenFree(tell: () => void) {
  if (freed) tell();
  waiting.add(tell);
  return () => { waiting.delete(tell); };
}
