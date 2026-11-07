import { REF, sha256 } from "./media";
import type { Source } from "./model";

export type FolderStatus = "new" | "changed" | "unchanged";

export interface FolderEntry {
  path: string;
  status: FolderStatus;
  sourceId?: string;
}

export interface FolderCompare {
  entries: FolderEntry[];
  absent: { sourceId: string; path: string }[];
}

export interface FolderFile {
  path: string;
  bytes: ArrayBuffer | Uint8Array;
}

const root = (path: string) => path.split("/")[0] || "";

/**
 * Compare a selected folder with existing sources by relative path and exact
 * original bytes. Read-only: it never alters sources or the folder.
 */
export async function compareFolder(
  files: FolderFile[],
  sources: Source[],
): Promise<FolderCompare> {
  const byPath = new Map<string, Source>();
  for (const s of sources)
    if (s.location && !byPath.has(s.location)) byPath.set(s.location, s);
  const entries: FolderEntry[] = [];
  for (const f of files) {
    const source = byPath.get(f.path);
    if (!source) {
      entries.push({ path: f.path, status: "new" });
      continue;
    }
    const current = source.revisions.find((r) => r.id === source.current);
    const same = current?.original === REF + (await sha256(f.bytes));
    entries.push({
      path: f.path,
      status: same ? "unchanged" : "changed",
      sourceId: source.id,
    });
  }
  const seen = new Set(files.map((f) => f.path));
  const roots = new Set(files.map((f) => root(f.path)));
  const absent = sources
    .filter(
      (s) =>
        s.location.includes("/") &&
        roots.has(root(s.location)) &&
        !seen.has(s.location),
    )
    .map((s) => ({ sourceId: s.id, path: s.location }));
  return { entries, absent };
}
