// Pictures take a moment to store, and the library can change meanwhile. Each job is on its way to one place, such
// as the front of one card. It ends for good at the next pick for that place, or as soon as anything there changes:
// the picture is removed, an Undo touches it, or the card is deleted. Putting the old state back doesn't revive it.
import { same } from "./saving";
import type { Workspace } from "./model";

export interface Place<T = unknown> {
  name: string;
  /** The item the picture belongs to. Undefined once it's gone. */
  find: (w: Workspace) => T | undefined;
  /** The part of the item this job will change. */
  part: (item: T) => unknown;
}
type Job = { place: Place<any>; live: boolean };
const running = new Set<Job>();

/** Called with every change to the library, before the next one can happen. */
export function noticeChange(before: Workspace, after: Workspace) {
  for (const job of running) {
    const a = job.place.find(before), b = job.place.find(after);
    if (a !== b && (a === undefined || b === undefined || !same(job.place.part(a), job.place.part(b)))) job.live = false;
  }
}
/** Whether something whose name starts this way is still waiting for its picture. */
export const storing = (name: string) => [...running].some((job) => job.live && job.place.name.startsWith(name));
export const slowJobsRunning = () => holding > 0 || [...running].some((job) => job.live);
let holding = 0;
/** Work that ends in a change to the library, such as a file being read. Lumen doesn't close quietly before it has made that change. */
export function holdsQuit<T>(work: Promise<T>): Promise<T> {
  holding++;
  const over = () => { setTimeout(() => { holding--; }); }; // After whoever waits for it has carried on.
  work.then(over, over);
  return work;
}

/**
 * Stores a file, then calls `land` with its reference if this is still the latest word on its place. Returns
 * whether it landed. A failure is thrown only when nobody has picked something else since.
 */
export async function storeFor<T>(place: Place<T>, store: () => Promise<string>, land: (ref: string) => void): Promise<boolean> {
  for (const job of running) if (job.place.name === place.name) job.live = false;
  const job: Job = { place, live: true };
  running.add(job);
  try {
    const ref = await store();
    if (!job.live) return false;
    running.delete(job);
    land(ref);
    return true;
  } catch (e) {
    if (job.live) throw e;
    return false;
  } finally {
    running.delete(job);
  }
}
