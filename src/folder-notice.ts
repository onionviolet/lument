// Detection-only notice for a folder the learner linked to a course.
// Uses names and modification times only. Nothing here reads a file.
import type { Workspace } from "./model";

export type FolderEntry = { name: string; modified: number };
export type FolderNotice = { since: number; dismissed: string[] };

export const MAX_DISMISSED = 200;
export const MAX_NOTICE_NAME = 255;

const key = (name: string) => name.normalize("NFC").toLowerCase();

/** Names the workspace already holds: saved study files, every proposal (declined too) and source revisions. */
export function knownFileNames(w: Pick<Workspace, "studyFiles" | "studyFileProposals" | "sources">): Set<string> {
  const names = new Set<string>();
  for (const file of w.studyFiles ?? []) {
    names.add(key(file.name));
    for (const revision of file.revisions) names.add(key(revision.name));
  }
  for (const proposal of w.studyFileProposals ?? []) names.add(key(proposal.name));
  for (const source of w.sources ?? [])
    for (const revision of source.revisions ?? []) if (revision.name) names.add(key(revision.name));
  return names;
}

/**
 * Files in the folder that look new: modified after `since`, not already known, not dismissed.
 * Linking a folder never floods because older files fall before `since`.
 */
export function newFolderFiles(
  entries: readonly FolderEntry[],
  known: ReadonlySet<string>,
  notice: FolderNotice | undefined,
): FolderEntry[] {
  if (!notice) return [];
  const dismissed = new Set(notice.dismissed.map(key));
  return entries
    .filter((entry) =>
      Number.isFinite(entry.modified) && entry.modified > notice.since &&
      !known.has(key(entry.name)) && !dismissed.has(key(entry.name)))
    .sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name));
}

export function dismissFolderFile(notice: FolderNotice, name: string): FolderNotice {
  const clean = name.normalize("NFC");
  if (!clean || clean.length > MAX_NOTICE_NAME || notice.dismissed.some((item) => key(item) === key(clean))) return notice;
  return { ...notice, dismissed: [...notice.dismissed, clean].slice(-MAX_DISMISSED) };
}

export function readFolderNotices(value: unknown): Record<string, FolderNotice> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, FolderNotice> = {};
  for (const [courseId, raw] of Object.entries(value).slice(0, 200)) {
    if (!courseId || !raw || typeof raw !== "object") continue;
    const { since, dismissed } = raw as { since?: unknown; dismissed?: unknown };
    if (typeof since !== "number" || !Number.isFinite(since) || since < 0) continue;
    out[courseId] = {
      since,
      dismissed: Array.isArray(dismissed)
        ? dismissed.filter((n): n is string => typeof n === "string" && !!n && n.length <= MAX_NOTICE_NAME).slice(-MAX_DISMISSED)
        : [],
    };
  }
  return out;
}

export const folderNoticeLabel = (count: number, folder: string) =>
  `${count} new ${count === 1 ? "file" : "files"} in ${folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "your folder"}`;
