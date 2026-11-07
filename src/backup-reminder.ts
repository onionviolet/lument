import type { Workspace } from "./model";

// Records when a complete backup was last saved from this browser or desktop profile.
// Small per-device convenience in localStorage, like course navigation; it never leaves
// the device and is not part of the portable workspace or backups.
const KEY = "lumen.lastBackup.v1";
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

export function recordBackup(now = Date.now(), store = defaultStore()) {
  try {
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
): BackupStatus {
  if (last === undefined)
    return {
      stale: hasOwnContent(w),
      label: "No backup recorded from this device yet",
    };
  const days = Math.floor(Math.max(0, now - last) / DAY);
  return {
    stale: days >= STALE_DAYS && hasOwnContent(w),
    label:
      days === 0
        ? "Last backup today"
        : `Last backup ${days} day${days === 1 ? "" : "s"} ago`,
  };
}
