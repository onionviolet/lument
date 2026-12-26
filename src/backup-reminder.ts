import type { Workspace } from "./model";

// Records when a complete backup was last saved from this browser or desktop profile.
// Small per-device convenience in localStorage, like course navigation; it never leaves
// the device and is not part of the portable workspace or backups.
const KEY = "lumen.lastBackup.v1";
// The last backup that left files out, kept apart: it doesn't count as a backup of everything.
const PARTIAL = "lumen.lastPartialBackup.v1";
export const STALE_DAYS = 7;
const DAY = 86_400_000;

type Store = Pick<Storage, "getItem" | "setItem">;
const defaultStore = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function recordBackup(now = Date.now(), store = defaultStore(), missing: string[] = [], unsure?: PartialBackup["unsure"]) {
  try {
    if (missing.length || unsure) {
      const files = [...missing].sort().join();
      store?.setItem(PARTIAL, JSON.stringify({ at: now, missing: missing.length, files, unsure, repeat: partialBackup(store)?.files === files }));
      return;
    }
    store?.setItem(KEY, String(now));
  } catch {
    // Storage can be blocked; the reminder then simply stays on.
  }
}

export function lastBackupAt(store = defaultStore()): number | undefined {
  try {
    const n = Number(store?.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

export interface PartialBackup { at: number; missing: number; files: string; /** A browser download, which may not have been kept. */ unsure?: "unconfirmed" | /** Lumen opened it and it wouldn't restore. */ "rescue"; /** The one before left out the same files. */ repeat: boolean }
export function partialBackup(store = defaultStore()): PartialBackup | undefined {
  try {
    const p = JSON.parse(store?.getItem(PARTIAL) ?? "null");
    return p && p.at > 0 && (p.missing > 0 || p.unsure) ? p : undefined;
  } catch {
    return undefined;
  }
}

// Sample decks alone are not worth backing up; the reminder starts once the learner has
// added something of their own.
export const hasOwnContent = (w: Workspace) =>
  w.sets.some((s) => !s.demo) ||
  w.sources.length > 0 ||
  !!w.questionCollections?.length;

export interface BackupStatus {
  stale: boolean;
  label: string;
}

export function backupStatus(
  w: Workspace,
  now = Date.now(),
  last = lastBackupAt(),
  partial = partialBackup(),
): BackupStatus {
  const ago = (t: number) => { const n = Math.floor(Math.max(0, now - t) / DAY); return n === 0 ? "today" : `${n} day${n === 1 ? "" : "s"} ago`; };
  if (partial && partial.at > (last ?? 0))
    return {
      // An unconfirmed download doesn't count, but asking again the same day would only start another one.
      stale: hasOwnContent(w) && (last === undefined || now - last >= STALE_DAYS * DAY) && !(partial.unsure && now - partial.at < DAY),
      label: `${partial.unsure === "rescue" ? `The copy saved ${ago(partial.at)} is a rescue copy that won't restore normally` : partial.unsure ? `Backup download started ${ago(partial.at)}, but Lumen can't tell whether the file was kept` : `Last backup ${ago(partial.at)} left out ${partial.missing} file${partial.missing === 1 ? "" : "s"}`}. ${last === undefined ? "No complete backup recorded from this device yet" : `The last complete one was ${ago(last)}`}`,
    };
  if (last === undefined)
    return {
      stale: hasOwnContent(w),
      label: "No backup recorded from this device yet",
    };
  const days = Math.floor(Math.max(0, now - last) / DAY);
  return {
    stale: days >= STALE_DAYS && hasOwnContent(w),
    label: `Last backup ${ago(last)}`,
  };
}
