import { optionalJblCleanup, csRubricCleanup } from "./optional-jbl-cleanup";
import { Modal } from "./ui";
import { askConfirm } from "./confirm";
import AISettings from "./AISettings";
import { Download, Upload } from "lucide-react";
import { blank, defaultPalette, palettes, type Palette, type Workspace, type Review, type Page } from "./model";
import { useEffect, useRef, useState } from "react";
import { download } from "./storage";
import { deleteBlobs, listBlobs, storageMode } from "./db";
import { mediaRefs, refHash } from "./media";
import { exportBackup, readBackup, type ReadBackup } from "./backup";
import { backupStatus } from "./backup-reminder";
import { backupJob, canDownloadBackupInstead, downloadBackupInstead, downloadCompleteBackup } from "./backup-now";
import { ExportStatus, useExportBusy } from "./ExportStatus";
import { AutoBackupSettings } from "./AutoBackup";
export default function SettingsPage({
  w,
  due,
  estimate,
  persistent,
  sPersistent,
  mutate,
  mutateLatest,
  sRestore,
  notify,
  go,
  undo,
}: {
  w: Workspace;
  due: Review[];
  estimate: string;
  persistent: string;
  sPersistent: (v: string) => void;
  mutate: (w: Workspace) => void;
  mutateLatest: (fn: (w: Workspace) => Workspace) => void;
  sRestore: (r: ReadBackup | null) => void;
  notify: (s: string) => void;
  go: (p: Page) => void;
  undo: Workspace | null;
}) {
  const [desktop, setDesktop] = useState<{
    globalCapture: boolean;
    shortcutAvailable: boolean;
  } | null>(null);
  const [desktopError, setDesktopError] = useState("");
  const [, setBackupTick] = useState(0); // re-render the backup line after a save
  const [desktopBusy, setDesktopBusy] = useState(false);
  const backupBusy = useExportBusy(backupJob);
  const backupAgain = async () => {
    if (await downloadCompleteBackup(w)) setBackupTick((n) => n + 1);
  };
  const [clearing, setClearing] = useState(false),
    [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    window.lumenDesktop
      ?.info()
      .then(setDesktop)
      .catch((e) => setDesktopError(e.message));
  }, []);
  const [unused, setUnused] = useState<{ hash: string; size: number }[] | null>(
    null,
  );
  const latestMedia = useRef({ w, undo });
  latestMedia.current = { w, undo };
  function usedMedia() {
    const state = latestMedia.current;
    return new Set([...mediaRefs(state.w), ...(state.undo ? mediaRefs(state.undo) : [])].map(refHash));
  }
  // Media still used by the workspace or by the Undo snapshot is never offered.
  async function findUnused() {
    try {
      const blobs = await listBlobs();
      const used = usedMedia();
      setUnused(blobs.filter((b) => !used.has(b.hash)));
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const optionalWritten = optionalJblCleanup(w);
  const csRubrics = csRubricCleanup(w);
  return (
    <>
      <div className="page-top">
        <h1>Settings & backup</h1>
      </div>
      {window.lumenDesktop && (
        <section className="panel desktop-settings">
          <h2>Desktop workspace</h2>
          <p>
            This app keeps its own local profile. Electron, Tauri and the browser use separate profiles. To move work here,
            download a complete backup there and restore it here. Closing the
            window quits the app.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={desktop?.globalCapture || false}
              disabled={!desktop || desktopBusy}
              onChange={async (e) => {
                const previous = desktop,
                  enabled = e.target.checked;
                setDesktopBusy(true);
                setDesktopError("");
                if (desktop) setDesktop({ ...desktop, globalCapture: enabled });
                try {
                  setDesktop(
                    await window.lumenDesktop!.setGlobalCapture(enabled),
                  );
                } catch (error) {
                  setDesktop(previous);
                  setDesktopError((error as Error).message);
                } finally {
                  setDesktopBusy(false);
                }
              }}
            />
            Enable global quick capture (⌘/Ctrl + Shift + Space)
          </label>
          {desktop?.globalCapture && !desktop.shortcutAvailable && (
            <p role="alert">
              The shortcut is already in use. Disable it or free it in the other
              app.
            </p>
          )}
          {desktopError && <p role="alert">{desktopError}</p>}
          <AutoBackupSettings notify={notify} />
          <button
            onClick={() =>
              window
                .lumenDesktop!.revealData()
                .catch((e) => setDesktopError(e.message))
            }
          >
            Reveal desktop data folder
          </button>
        </section>
      )}
      <div className="settings-grid">
        <section className="panel">
          <h2>Portable backups</h2>
          <p>
            Download all sets, exact images, sources, revisions, notes, courses,
            preferences, sessions, response history and review schedules.
          </p>
          <p role="status">{backupStatus(w).label}. Keep a recent copy outside this device.</p>
          <button
            className="primary"
            aria-disabled={backupBusy}
            onClick={() => {
              if (!backupBusy) void backupAgain();
            }}
          >
            <Download size={18} />
            Download complete backup
          </button>
          <ExportStatus
            job={backupJob}
            label="backup"
            cancellable
            onRetry={backupAgain}
            onDownloadInstead={() => downloadBackupInstead(() => setBackupTick((n) => n + 1))}
            canDownloadInstead={canDownloadBackupInstead}
          />
          <label className="file">
            <Upload size={18} />
            Open backup for validation
            <input
              type="file"
              accept=".zip,.json"
              onChange={async (e) => {
                const input = e.target;
                try {
                  const f = input.files?.[0];
                  if (!f) return;
                  notify("Checking backup…");
                  sRestore(await readBackup(f));
                  notify("");
                } catch (e) {
                  notify((e as Error).message);
                }
                input.value = "";
              }}
            />
          </label>
          <p className="muted">
            Imports are validated before changing storage. Overlapping IDs are
            refused rather than replacing existing work. For an exact restore,
            use an empty browser profile.
          </p>
        </section>
        <section className="panel">
          <h2>Stored media</h2>
          <p>
            Images and source originals are stored once and shared by every
            card, session and revision that uses them. Media left behind by
            deleted work stays until you remove it here.
          </p>
          {storageMode() === "v1" ? (
            <p className="muted">
              This device is using the previous storage format, which keeps
              media inside the workspace.
            </p>
          ) : unused === null ? (
            <button onClick={findUnused}>Find unused media</button>
          ) : unused.length === 0 ? (
            <p>No unused media.</p>
          ) : (
            <>
              <p>
                {unused.length} unused files ·{" "}
                {(unused.reduce((n, b) => n + b.size, 0) / 1048576).toFixed(1)}{" "}
                MB
              </p>
              <button
                onClick={async () => {
                  if (
                    !(await askConfirm(
                      "Permanently delete these unused media files? This cannot be undone. Close other Lumen tabs first; a backup made earlier still contains them.",
                      { title: "Delete unused media", confirmLabel: "Delete permanently", danger: true },
                    ))
                  )
                    return;
                  const used = usedMedia();
                  const hashes = unused.filter((blob) => !used.has(blob.hash)).map((blob) => blob.hash);
                  try {
                    if (hashes.length) await deleteBlobs(hashes);
                    notify(hashes.length ? `Removed ${hashes.length} unused media files.` : "These media files are now in use.");
                    setUnused(null);
                  } catch (error) {
                    notify((error as Error).message);
                  }
                }}
              >
                Delete unused media
              </button>
            </>
          )}
        </section>
        <section className="panel">
          <h2>Browser storage</h2>
          <p>
            <b>Origin:</b> <code>{location.origin}</code>
          </p>
          <p>
            A different protocol, hostname or port opens a different browser
            store. Always use this same address for your workspace.
          </p>
          <p>
            {estimate}
            <br />
            Persistent storage: {persistent}
          </p>
          <button
            onClick={async () => {
              try {
                sPersistent(
                  (await navigator.storage.persist())
                    ? "Granted"
                    : "Not granted",
                );
              } catch {
                sPersistent("Unavailable");
              }
            }}
          >
            Request persistent storage
          </button>
          <p className="muted">
            Browser data can still be cleared by you or the browser. Keep
            downloadable backups. Offline caching is available in the production
            build, after its first online load.
          </p>
        </section>
        <section className="panel">
          <h2>Study preferences</h2>
          <label>
            Daily checked-response goal
            <input
              type="number"
              min="1"
              max="1000"
              value={w.preferences.goal}
              onChange={(e) =>
                mutate({
                  ...w,
                  preferences: {
                    ...w.preferences,
                    goal: Math.max(
                      1,
                      Math.min(1000, Number(e.target.value) || 1),
                    ),
                  },
                })
              }
            />
          </label>
          <label>
            Theme
            <select
              value={w.preferences.theme}
              onChange={(e) =>
                mutate({
                  ...w,
                  preferences: {
                    ...w.preferences,
                    theme: e.target.value as "light" | "dark",
                  },
                })
              }
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label>
            Color palette
            <select
              value={w.preferences.palette ?? defaultPalette}
              onChange={(e) =>
                mutate({
                  ...w,
                  preferences: { ...w.preferences, palette: e.target.value as Palette },
                })
              }
            >
              {palettes.map((palette) => (
                <option key={palette} value={palette}>
                  {palette[0].toUpperCase() + palette.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={async () => {
              if (!("Notification" in window)) {
                notify("This browser does not offer notifications.");
                return;
              }
              const permission = await Notification.requestPermission();
              if (permission === "granted") {
                new Notification("Lumen · review reminder", {
                  body: due.length
                    ? `${due.length} cards are due for review.`
                    : "A few minutes of retrieval is a good next step.",
                });
                notify(
                  "A local reminder was shown. Recurring reminders require the app to remain open; no background scheduler is installed.",
                );
              } else
                notify(
                  "Notifications were not granted. Your study queue remains available.",
                );
            }}
          >
            Show a local review reminder
          </button>
        </section>
        <AISettings w={w} change={mutate} notify={notify} />
        {(optionalWritten.courses > 0 || optionalWritten.decks > 0) && <section className="panel">
          <h2>Optional JBL written practice</h2>
          <p>{optionalWritten.courses} unstarted course entries with {optionalWritten.tasks} tasks can be removed; {optionalWritten.decks} rubric decks with {optionalWritten.cards} paragraph cards will be removed. Original sources and saved study history stay available. A short practice guide will replace the clutter. Undo is available immediately afterward.</p>
          {optionalWritten.protected > 0 && <p>{optionalWritten.protected} course entries have progress or linked work and will stay.</p>}
          <button onClick={() => {
            const cleanup = optionalJblCleanup(w);
            mutate(cleanup.workspace);
            notify(`Removed ${cleanup.courses} optional written course entries; removed ${cleanup.decks} rubric decks. History preserved. Undo is available.`);
          }}>Remove optional JBL written practice</button>
        </section>}
        {csRubrics.cards > 0 && <section className="panel">
          <h2>CS rubric cards</h2>
          <p>{csRubrics.cards} cards contain explanation and marking guidance. Move their exact useful text to one reference note. Coding activities, short recall cards and history stay available. Undo is available afterward.</p>
          <button onClick={() => {
            const cleanup = csRubricCleanup(w);
            mutate(cleanup.workspace);
            notify(`Moved ${cleanup.cards} CS rubric cards to a reference note. Coding exercises and history preserved. Undo is available.`);
          }}>Move CS rubrics to reference note</button>
        </section>}
        <section className="panel">
          <h2>Demonstration content</h2>
          <p>The sample courses and sets are original and removable.</p>
          <button
            onClick={async () => {
              if (
                await askConfirm(
                  "Remove demo sets, sources and courses? Your notes and saved history will be preserved.",
                  { title: "Remove demo content", confirmLabel: "Remove demo content", danger: true },
                )
              )
                mutateLatest((w) => ({
                  ...w,
                  sets: w.sets.filter((s) => !s.demo),
                  sources: w.sources.filter((s) => !s.demo),
                  courses: w.courses.filter((c) => !c.demo),
                }));
            }}
          >
            Remove demo content
          </button>
        </section>
        <section className="panel">
          <h2>Clear this workspace</h2>
          <p>
            Save a complete backup first. This deletes the browser workspace at
            this origin, including all study history.
          </p>
          <button
            className="danger"
            onClick={() => {
              setConfirmation("");
              setClearing(true);
            }}
          >
            Clear local data
          </button>
        </section>
      </div>
      {clearing && (
        <Modal title="Clear this workspace" close={() => setClearing(false)}>
          <p>
            Delete this profile's learning data and history? Export a complete
            backup first. Other profiles and downloaded backups are not changed.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmation !== "CLEAR") return;
              mutate(blank());
              setClearing(false);
              go("home");
            }}
          >
            <label>
              Type CLEAR
              <input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <div className="row">
              <button className="danger" disabled={confirmation !== "CLEAR"}>
                Delete workspace
              </button>
              <button type="button" onClick={() => setClearing(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
