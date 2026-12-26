// Scheduling for automatic backups into a folder the learner picked in the desktop app.
// The switch is a per-device preference in localStorage, like the backup reminder. The
// folder itself lives in the desktop shell, which refuses to overwrite or delete files.
const KEY = "lumen.autoBackup.v1";
export const AUTO_INTERVAL_HOURS = 24;
/** How soon to try again after a backup that left something out. Once the same files are missing twice, daily is enough. */
const RETRY_HOURS = 6;

type Store = Pick<Storage, "getItem" | "setItem">;
const defaultStore = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export const autoBackupEnabled = (store = defaultStore()): boolean => {
  try {
    return store?.getItem(KEY) === "on";
  } catch {
    return false;
  }
};

export function setAutoBackup(on: boolean, store = defaultStore()) {
  try {
    store?.setItem(KEY, on ? "on" : "off");
  } catch {
    // Blocked storage leaves the switch off.
  }
}

// Due when enabled, a folder is set, and the last backup (from any route, since Settings
// and the nudge share one timestamp) is missing or older than the interval.
export function autoBackupDue(input: {
  enabled: boolean;
  folder: string | null | undefined;
  last: number | undefined;
  /** The last backup that left files out. It doesn't count as the last backup. */
  tried?: { at: number; repeat: boolean };
  now: number;
  hours?: number;
  busy?: boolean;
}): boolean {
  if (!input.enabled || !input.folder || input.busy) return false;
  if (input.tried && input.now - input.tried.at < (input.tried.repeat ? AUTO_INTERVAL_HOURS : RETRY_HOURS) * 3_600_000) return false;
  if (input.last === undefined) return true;
  return input.now - input.last >= (input.hours ?? AUTO_INTERVAL_HOURS) * 3_600_000;
}

// A new, sortable name per backup so a later one never replaces an earlier one.
export const autoBackupName = (now: number) =>
  `lumen-auto-${new Date(now).toISOString().replace(/[:.]/g, "-")}.lumen.zip`;
