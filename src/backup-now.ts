import type { Workspace } from "./model";
import { exportBackup, nameMissing, whyNotRestorable } from "./backup";
import { recordBackup, type PartialBackup } from "./backup-reminder";
import { isLatest } from "./db";
import { browserDownload, saveFile } from "./storage";
import { createExportJob, isAbort, type ExportOutcome } from "./export-job";

export interface BackupDeps {
  exportBackup: typeof exportBackup;
  save: typeof saveFile;
  recordBackup: (missing?: string[], unsure?: PartialBackup["unsure"]) => void;
  /** Whether a finished save means the file is there. A browser never says whether a download was kept. */
  confirmed: () => boolean;
  /** Whether this window has the newest saved work. */
  isLatest: () => Promise<boolean>;
  /** Opens the finished file as a restore would, and says why it wouldn't restore. */
  whyNot?: typeof whyNotRestorable;
}
const live: BackupDeps = { exportBackup, save: saveFile, recordBackup: (missing, unsure) => recordBackup(Date.now(), undefined, missing, unsure), confirmed: () => !!window.lumenDesktop?.saveDownload, isLatest, whyNot: whyNotRestorable };

// Settings and the save bar start the same backup, so they share one job: a press on
// either does nothing while it runs, and the state survives moving between pages.
export const backupJob = createExportJob({
  cancelledMessage: "Backup cancelled. Nothing was saved and no new backup was recorded.",
});

// The file that was packed but could not be saved, kept so "Download instead" does not
// pack it again. Cleared once any save succeeds or a new backup starts.
let unsaved: { name: string; blob: Blob; without: string } | undefined;

const omitted = (w: Workspace, missing: string[]) =>
  `${missing.length} ${missing.length === 1 ? "file" : "files"} could not be included: ${nameMissing(w, missing)}. Everything else is in it.`;
export const leftOut = (w: Workspace, missing: string[]) => ", but " + omitted(w, missing);
export const backupMessage = (w: Workspace, missing: string[]) =>
  missing.length ? `Backup downloaded${leftOut(w, missing)}` : "Backup downloaded with all media.";
export const autoBackupMessage = (w: Workspace, missing: string[], folder: string) =>
  `Automatic backup saved to ${folder}${missing.length ? leftOut(w, missing) : "."}`;

/** For a file that Lumen opened and couldn't restore. It still holds everything, so it's worth keeping. */
export const RESCUE = "This is a rescue copy, not a backup. Something in this library is damaged, so Lumen can't restore the file normally. Keep it, and keep your last good backup too.";
export const rescueName = (name: string) => name.replace(/^lumen-(backup|auto)-/, "lumen-rescue-");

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
    const rescue = await deps.whyNot?.(b.blob);
    ctx.signal.throwIfAborted();
    if (rescue) b = { ...b, name: rescueName(b.name) };
    ctx.saving();
    const without = (b.missing.length ? " " + omitted(w, b.missing) : "") + (rescue ? " " + RESCUE : "");
    let saved: Awaited<ReturnType<typeof saveFile>>;
    try {
      saved = await deps.save(b.name, b.blob);
    } catch (e) {
      unsaved = { ...b, without };
      return {
        kind: "failed",
        message: `The backup could not be saved: ${(e as Error).message} Your library is unchanged and no new backup was recorded.`,
      };
    }
    if (saved !== "saved")
      return { kind: "cancelled", message: "Backup save cancelled. No new backup was recorded." };
    if (!(await deps.isLatest().catch(() => false)))
      return { kind: "done", message: "Backup downloaded, but another window has saved since, so newer work may be missing from it. Reload this window and back up again. No new backup was recorded." + without };
    if (rescue) {
      deps.recordBackup(b.missing, "rescue");
      return { kind: "done", message: "Rescue copy saved." + without };
    }
    if (!deps.confirmed()) {
      deps.recordBackup(b.missing, "unconfirmed");
      return { kind: "done", message: "Download started. Lumen can't tell whether the file was kept, so check your Downloads folder." + without };
    }
    deps.recordBackup(b.missing);
    return { kind: "done", message: backupMessage(w, b.missing) };
  });
  return outcome === "done";
}

/** True after a save failure, while the packed backup is still held. */
export const canDownloadBackupInstead = () => unsaved !== undefined;

/**
 * Hands the already packed backup to the browser's own download when the desktop save
 * failed. Nothing gives a sign that the file was kept, so no backup is recorded.
 */
export function downloadBackupInstead() {
  const b = unsaved;
  if (!b) return;
  void backupJob.run(async () => {
    browserDownload(b.name, b.blob);
    unsaved = undefined;
    return {
      kind: "done",
      message: "Download started. Check your Downloads folder for the file. No new backup was recorded, because this download cannot be confirmed." + b.without,
    };
  });
}
