import { useState } from "react";
import { exportBackup, nameMissing } from "./backup";
import type { TwoCopies } from "./db";
import type { Workspace } from "./model";
import { saveFile } from "./storage";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
function about(w: Workspace) {
  const last = Math.max(0, ...[...w.sets, ...w.notes].map((x) => x.updated || 0), ...w.sessions.map((s) => s.ended || s.started || 0));
  return `${count(w.sets.length, "set")}, ${count(w.notes.length, "note")}, ${count(w.sources.length, "source")}${last ? `. Last changed ${new Date(last).toLocaleString()}` : ""}.`;
}

/** Shown in place of Lumen when an earlier version was cut off while it moved the library. It only reads. */
export function TwoCopiesFound({ older, newer }: TwoCopies) {
  const [said, setSaid] = useState<Record<string, string>>({}), [busy, setBusy] = useState("");
  async function save(name: string, w: Workspace) {
    if (busy) return;
    setBusy(name);
    const say = (text: string) => setSaid((all) => ({ ...all, [name]: text }));
    say("Preparing the file…");
    try {
      const b = await exportBackup(w), saved = await saveFile(`lumen-${name}-copy-${new Date().toISOString().slice(0, 10)}.lumen.zip`, b.blob);
      say(saved !== "saved" ? "Not saved." : (window.lumenDesktop?.saveDownload ? "Saved." : "Download started. Check your Downloads folder.") + (b.missing.length ? ` ${count(b.missing.length, "file")} could not be included: ${nameMissing(w, b.missing)}.` : ""));
    } catch (e) {
      say(`The file could not be saved: ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  }
  const copy = (name: string, title: string, w: Workspace) => (
    <section className="panel" key={name}>
      <h2>{title}</h2>
      <p>{about(w)}</p>
      <button aria-disabled={!!busy} onClick={() => void save(name, w)}>Save a file of this copy</button>
      {said[name] && <p role="status">{said[name]}</p>}
    </section>
  );
  return (
    <main className="two-copies">
      <h1>Your library is in two copies</h1>
      <p>
        An earlier version of Lumen was cut off while it moved your library to its new storage. Lumen can't tell which
        copy has all your work, so it opened neither and changed nothing.
      </p>
      <p>Save a file of each and keep both. The version of Lumen you used before still opens the second copy.</p>
      {copy("older", "First copy, on the older storage", older)}
      {copy("newer", "Second copy, on the current storage", newer)}
    </main>
  );
}
