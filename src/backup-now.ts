import type { Workspace } from "./model";
import { exportBackup } from "./backup";
import { recordBackup } from "./backup-reminder";
import { download } from "./storage";

export interface BackupDeps {
  exportBackup: typeof exportBackup;
  download: typeof download;
  recordBackup: () => void;
}
const live: BackupDeps = { exportBackup, download, recordBackup };

// The one complete-backup download used by Settings and the save bar: same file
// name, same save path (browser download or desktop save dialog), and the backup
// is recorded only after the file was actually saved.
export async function downloadCompleteBackup(
  w: Workspace,
  notify: (message: string) => void,
  deps: BackupDeps = live,
): Promise<boolean> {
  try {
    notify("Preparing backup…");
    const b = await deps.exportBackup(w);
    if (!(await deps.download(b.name, b.blob))) {
      notify("Backup save cancelled or failed. No new backup was confirmed.");
      return false;
    }
    deps.recordBackup();
    notify(
      b.missing.length
        ? `Backup downloaded. ${b.missing.length} media files were already missing from this device and are listed in the backup.`
        : "Backup downloaded with all media.",
    );
    return true;
  } catch (e) {
    notify((e as Error).message);
    return false;
  }
}
