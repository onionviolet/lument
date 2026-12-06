import type { FolderEntry } from "./folder-notice";
import { folderNoticeLabel } from "./folder-notice";

// Lists files that appeared in the course's linked folder. Import opens the intake preview;
// the file is read only then. Dismiss hides one file on this device.
export function FolderNoticeRow({ folder, files, importFile, dismiss }: {
  folder: string;
  files: FolderEntry[];
  importFile: (name: string) => void;
  dismiss: (name: string) => void;
}) {
  if (!files.length) return null;
  return (
    <section className="panel folder-notice" aria-labelledby="folder-notice-title">
      <h2 id="folder-notice-title">{folderNoticeLabel(files.length, folder)}</h2>
      <p className="muted small">Lumen has not opened these files. Import shows a preview first.</p>
      <ul role="list">
        {files.map((file) => (
          <li key={file.name}>
            <span className="folder-notice-name">{file.name}</span>
            <span className="row wrap">
              <button className="primary small" onClick={() => importFile(file.name)}>Import {file.name}</button>
              <button className="quiet small" onClick={() => dismiss(file.name)}>Dismiss {file.name}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
