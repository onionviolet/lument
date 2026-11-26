import { Plus } from "lucide-react";
import type { SetData, Workspace } from "./model";
import { SetLibrary, type SetActions } from "./SetLibrary";
import { dropTarget } from "./organize";
import { Empty } from "./ui-core";

// The study-set library: scope tabs (all, favorites, archived or one folder),
// folder actions, sort, and the grouped set list.
export function SetsPage({
  w,
  sets,
  scope,
  setScope,
  sort,
  setSort,
  enabled,
  create,
  duplicateFolder,
  archiveFolder,
  deleteFolder,
  actions,
}: {
  w: Workspace;
  sets: SetData[];
  scope: string;
  setScope: (scope: string) => void;
  sort: string;
  setSort: (sort: string) => void;
  enabled: boolean;
  create: () => void;
  duplicateFolder: (folderId: string, initial: string) => void;
  archiveFolder: (folderId: string, archived: boolean) => void;
  deleteFolder: (folderId: string) => void;
  actions: SetActions;
}) {
  const folder = w.folders.find((f) => f.id === scope);
  return (
    <>
      <div className="page-top row between">
        <div>
          <h1>
            {scope === "favorite"
              ? "Favorites"
              : scope === "archived"
                ? "Archived sets"
                : folder?.title || "Study sets"}
          </h1>
          <p className="muted">
            {sets.length} {sets.length === 1 ? "set" : "sets"}
          </p>
        </div>
        <div className="row">
          <select aria-label="Sort sets" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="recent">Recently edited</option>
            <option value="title">Title A–Z</option>
            <option value="manual">Your order</option>
          </select>
          <button className="primary" aria-label="Create set" onClick={create}>
            <Plus size={18} />
            Create set
          </button>
        </div>
      </div>
      <div className="tabs">
        {[
          ["all", "All sets"],
          ["favorite", "Favorites"],
          ["archived", "Archived"],
        ].map(([k, label]) => (
          <button
            key={k}
            className={scope === k ? "active" : ""}
            onClick={() => setScope(k)}
            {...(k !== "all" ? dropTarget(k, "set") : {})}
          >
            {label}
          </button>
        ))}
        {folder && (
          <>
            <button onClick={() => duplicateFolder(folder.id, (folder.title || "Folder") + " (copy)")}>
              Duplicate folder
            </button>
            <button
              onClick={() => {
                archiveFolder(folder.id, true);
                setScope("archived");
              }}
            >
              Archive folder
            </button>
            <button className="danger" onClick={() => deleteFolder(folder.id)}>
              Delete folder
            </button>
          </>
        )}
      </div>
      {scope === "archived" &&
        w.folders
          .filter((f) => f.archived)
          .map((f) => (
            <div className="panel row between" key={f.id}>
              <span>Archived folder: {f.title}</span>
              <button
                onClick={() => {
                  archiveFolder(f.id, false);
                  setScope(f.id);
                }}
              >
                Unarchive folder
              </button>
            </div>
          ))}
      <SetLibrary
        sets={sets}
        folders={w.folders}
        grouped={!folder}
        enabled={enabled}
        manual={sort === "manual"}
        actions={actions}
      />
      {!sets.length && (
        <Empty title="No sets here yet">
          <button onClick={create}>Create a set</button>
        </Empty>
      )}
    </>
  );
}
