import { useEffect, useRef, useState } from "react";
import { exportBackup, whyNotRestorable } from "./backup";
import { isLatest } from "./db";
import { autoBackupMessage, RESCUE, rescueName } from "./backup-now";
import {
  autoBackupDue,
  autoBackupEnabled,
  autoBackupName,
  setAutoBackup,
} from "./auto-backup";
import { lastBackupAt, partialBackup, recordBackup } from "./backup-reminder";
import type { Workspace } from "./model";

// Desktop only: once a folder is chosen and the switch is on, save a complete backup there
// at most once a day, checking shortly after launch and then every 30 minutes while open.
export function useAutoBackup(
  w: Workspace | null | undefined,
  notify: (message: string) => void,
) {
  const latest = useRef(w);
  latest.current = w;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const busy = useRef(false);
  useEffect(() => {
    const d = window.lumenDesktop;
    if (!d?.saveToBackupFolder || !d.backupFolder) return;
    const tick = async () => {
      const current = latest.current;
      if (!current || busy.current || !autoBackupEnabled()) return;
      try {
        const folder = await d.backupFolder!();
        if (
          !autoBackupDue({
            enabled: true,
            folder,
            last: lastBackupAt(),
            tried: partialBackup(),
            now: Date.now(),
            busy: busy.current,
          })
        )
          return;
        // A window behind another one leaves the backup to that one.
        if (!(await isLatest())) return;
        busy.current = true;
        const b = await exportBackup(current);
        const rescue = await whyNotRestorable(b.blob), name = autoBackupName(Date.now());
        await d.saveToBackupFolder!(rescue ? rescueName(name) : name, b.blob);
        if (rescue) {
          recordBackup(Date.now(), undefined, b.missing, "rescue");
          notifyRef.current(`A copy was saved to ${folder}. ${RESCUE}`);
          return;
        }
        const newest = await isLatest();
        if (newest) recordBackup(Date.now(), undefined, b.missing);
        notifyRef.current(autoBackupMessage(current, b.missing, folder!) + (newest ? "" : " Another window saved while it was made, so it may not have your newest work."));
      } catch (e) {
        notifyRef.current(
          `Automatic backup failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      } finally {
        busy.current = false;
      }
    };
    const first = setTimeout(tick, 15_000);
    const every = setInterval(tick, 30 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);
}

export function AutoBackupSettings({ notify }: { notify: (m: string) => void }) {
  const d = window.lumenDesktop;
  const [folder, setFolder] = useState<string | null>(null);
  const [on, setOn] = useState(autoBackupEnabled());
  const [error, setError] = useState("");
  useEffect(() => {
    d?.backupFolder?.().then(setFolder).catch((e) => setError(String(e)));
  }, [d]);
  if (!d?.chooseBackupFolder) return null;
  return (
    <div role="group" aria-label="Automatic backups">
      <h3>Automatic backups</h3>
      <p>
        {folder
          ? `Backups go to ${folder}.`
          : "Choose a folder, ideally on another drive or a synced folder."}{" "}
        Lumen saves a new complete backup there at most once a day while the app
        is open. It never overwrites or deletes backups, so remove old ones
        yourself.
      </p>
      <div className="row wrap">
        <button
          onClick={async () => {
            try {
              setError("");
              const picked = await d.chooseBackupFolder!();
              if (picked) setFolder(picked);
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          {folder ? "Change backup folder" : "Choose backup folder"}
        </button>
        {folder && (
          <button
            onClick={async () => {
              try {
                await d.clearBackupFolder!();
                setFolder(null);
                setAutoBackup(false);
                setOn(false);
                notify("Backup folder forgotten. Files already there were left alone.");
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            Stop using this folder
          </button>
        )}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={on && !!folder}
          disabled={!folder}
          onChange={(e) => {
            setAutoBackup(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        Save a backup automatically once a day
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
