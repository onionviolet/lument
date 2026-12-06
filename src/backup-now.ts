import type { Workspace } from "./model";
import { exportBackup } from "./backup";
import { recordBackup } from "./backup-reminder";
import { browserDownload, saveFile } from "./storage";
import { createExportJob, isAbort, type ExportOutcome } from "./export-job";

export interface BackupDeps {
  exportBackup: typeof exportBackup;
  save: typeof saveFile;
  recordBackup: () => void;
}
const live: BackupDeps = { exportBackup, save: saveFile, recordBackup };

// Settings and the save bar start the same backup, so they share one job: a press on
// either does nothing while it runs, and the state survives moving between pages.
export const backupJob = createExportJob({
  cancelledMessage: "Backup cancelled. Nothing was saved and no new backup was recorded.",
});

// The file that was packed but could not be saved, kept so "Download instead" does not
// pack it again. Cleared once any save succeeds or a new backup starts.
let unsaved: { name: string; blob: Blob; missing: string[] } | undefined;

const doneMessage = (missing: string[]) =>
  missing.length
    ? `Backup downloaded. ${missing.length} media files were already missing from this device and are listed in the backup.`
    : "Backup downloaded with all media.";

// The one complete-backup download used by Settings and the save bar: same file
// name, same save path (browser download or desktop save dialog), and the backup
// is recorded only after the file was actually saved. Resolves true when it was.
export async function downloadCompleteBackup(
  w: Workspace,
  deps: BackupDeps = live,
): Promise<boolean> {
  const outcome = await backupJob.run(async (ctx): Promise<ExportOutcome> => {
    unsaved = undefined;
    let b: Awaited<ReturnType<typeof exportBackup>>;
    try {
      b = await deps.exportBackup(w, undefined, {
        signal: ctx.signal,
        onProgress: (stage, done, total) =>
          ctx.step(stage === "reading" ? `Reading media ${done + 1} of ${total}` : `Packing ${done + 1} of ${total} files`),
      });
    } catch (e) {
      if (isAbort(e) || ctx.signal.aborted) throw e;
      return {
        kind: "failed",
        message: `The backup could not be prepared: ${(e as Error).message} Your library is unchanged and no new backup was recorded.`,
      };
    }
    ctx.signal.throwIfAborted();
    ctx.saving();
    let saved: Awaited<ReturnType<typeof saveFile>>;
    try {
      saved = await deps.save(b.name, b.blob);
    } catch (e) {
      unsaved = b;
      return {
        kind: "failed",
        message: `The backup could not be saved: ${(e as Error).message} Your library is unchanged and no new backup was recorded.`,
      };
    }
    if (saved !== "saved")
      return { kind: "cancelled", message: "Backup save cancelled. No new backup was recorded." };
    deps.recordBackup();
    return { kind: "done", message: doneMessage(b.missing) };
  });
  return outcome === "done";
}

/** True after a save failure, while the packed backup is still held. */
export const canDownloadBackupInstead = () => unsaved !== undefined;

/**
 * Hands the already packed backup to the browser's own download when the desktop save
 * failed. The browser gives no sign the file was kept, so, as before, the backup is
 * recorded once the download starts.
 */
export function downloadBackupInstead(onRecorded: () => void = () => {}, deps: BackupDeps = live) {
  const b = unsaved;
  if (!b) return;
  void backupJob.run(async () => {
    browserDownload(b.name, b.blob);
    unsaved = undefined;
    // In the desktop app this fallback runs only after the native save failed, and an
    // anchor download in the app's web view is not confirmed to keep a file, so the
    // backup is not recorded there; the learner checks Downloads instead.
    if (typeof window !== "undefined" && window.lumenDesktop?.saveDownload)
      return {
        kind: "done",
        message: "Download started. Check your Downloads folder for the file. No new backup was recorded, because this download cannot be confirmed.",
      };
    deps.recordBackup();
    onRecorded();
    return { kind: "done", message: doneMessage(b.missing) };
  });
}
