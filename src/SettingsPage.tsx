import AISettings from "./AISettings";
import { Download, Upload } from "lucide-react";
import { blank, type Workspace, type Review, type Page } from "./model";
import { backup, download, validate } from "./storage";
export default function SettingsPage({
  w,
  due,
  estimate,
  persistent,
  sPersistent,
  mutate,
  sRestore,
  notify,
  go,
}: {
  w: Workspace;
  due: Review[];
  estimate: string;
  persistent: string;
  sPersistent: (v: string) => void;
  mutate: (w: Workspace) => void;
  sRestore: (w: Workspace | null) => void;
  notify: (s: string) => void;
  go: (p: Page) => void;
}) {
  return (
    <>
      <div className="page-top">
        <span className="eyebrow">YOUR WORK BELONGS TO YOU</span>
        <h1>Settings & backup</h1>
      </div>
      <div className="settings-grid">
        <section className="panel">
          <h2>Portable backups</h2>
          <p>
            Download all sets, exact images, sources, revisions, notes, courses,
            preferences, sessions, response history and review schedules.
          </p>
          <button
            className="primary"
            onClick={() =>
              download(
                "lumen-backup-" +
                  new Date().toISOString().slice(0, 10) +
                  ".json",
                JSON.stringify(backup(w), null, 2),
              )
            }
          >
            <Download size={18} />
            Download complete backup
          </button>
          <label className="file">
            <Upload size={18} />
            Open backup for validation
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                try {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 150 * 1024 * 1024)
                    throw new Error("Backup exceeds 150 MB.");
                  sRestore(validate(JSON.parse(await f.text())));
                } catch (e) {
                  notify((e as Error).message);
                }
                e.target.value = "";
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
        <section className="panel">
          <h2>Demonstration content</h2>
          <p>The sample courses and sets are original and removable.</p>
          <button
            onClick={() => {
              if (
                confirm(
                  "Remove demo sets, sources and courses? Your notes and saved history will be preserved.",
                )
              )
                mutate({
                  ...w,
                  sets: w.sets.filter((s) => !s.demo),
                  sources: w.sources.filter((s) => !s.demo),
                  courses: w.courses.filter((c) => !c.demo),
                });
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
              if (
                prompt(
                  "Type CLEAR to delete all local Lumen data. Export a backup first.",
                ) === "CLEAR"
              ) {
                mutate(blank());
                go("home");
              }
            }}
          >
            Clear local data
          </button>
        </section>
      </div>
    </>
  );
}
