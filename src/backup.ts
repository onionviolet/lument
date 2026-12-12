import { prepareRevision } from "./rehearsal/course-file";
import type { Workspace } from "./model";
import type { StudyFileContent } from "./study-files";
import { validate } from "./storage";
import { hasGuideRecords, usesLateSheetFields } from "./guide";
import { hasExamProfiles } from "./exam-profile";
import { usesGuideRef, usesRunParts } from "./assessment";
import { hasFiledCollections } from "./collection-filing";
import { getBlob } from "./db";
import { buildZip, readZip, crcOf } from "./zip";
import {
  bytesToDataUrl,
  externalize,
  mapMedia,
  mediaRefs,
  refHash,
  sha256,
  type StoredBlob,
} from "./media";

// Backup v2: `manifest.json` (the workspace with media refs) plus one
// `media/<sha256>` file per stored image or original, in a store-only ZIP.
// v1 JSON backups still restore. See docs/SCHEMA-V2-DESIGN.md.
export const MANIFEST = "manifest.json";
const MAX_MANIFEST_CHARS = 400_000_000;
const MAX_V1_BYTES = 400 * 1024 * 1024;

// Content model 2 adds item metadata, new formats and quiz-runner run state. Backups
// that use it carry envelope version 3, so builds that read only version 2 refuse
// them visibly instead of dropping fields. Others stay version 2.
// Draft bodies are JSON strings, so their quotes arrive escaped.
const MODEL2 =
  /\\?"(meta|rows|flags|position|nav|origins|profile|notes|highlights|starred|case|image)\\?":|\\?"(category-sort|options-table|matching|build-list|ordering|fill-blank|exact-text|numeric|cloze|tiered-order|answer-reason|short-answer|number-line|hotspot|matrix|plot-points|polynomial)\\?"/;
export const needsModel2 = (w: Workspace) =>
  MODEL2.test(
    JSON.stringify([w.questionCollections, w.questionDrafts, w.assessmentRuns]),
  );
export interface MediaEntry {
  hash: string;
  type: string;
  size: number;
}
// Objective-link metadata is new to this build; older v3 readers must reject
// such backups rather than silently discarding their reviewed links.
export const needsObjectiveModel = (w: Workspace) =>
  /\\?"objectiveLinks\\?":/.test(JSON.stringify([w.questionCollections, w.questionDrafts, w.assessmentRuns, w.questionAttempts]));
// Older readers must reject personal elimination marks rather than restore a
// backup that cannot preserve them. Libraries without marks keep their envelope.
export const needsEliminationModel = (w: Workspace) =>
  (w.assessmentRuns || []).some((run) => run.eliminated !== undefined);
// A reader without underline support must refuse the newer envelope. Mark-free
// libraries continue exporting through their previous conditional version.
export const needsUnderlineModel = (w: Workspace) =>
  (w.assessmentRuns || []).some((run) => run.underlines !== undefined);
export const needsMarkOffsetModel = (w: Workspace) =>
  (w.assessmentRuns || []).some((run) => run.markOffsets !== undefined);
const needsDraftScopeModel = (w: Workspace) =>
  w.questionDrafts?.some((draft) => draft.agentCourseId !== undefined);
// Include stringified author drafts and frozen historical snapshots. Older
// readers must reject a permission they cannot represent, rather than lose it.
export const needsCalculatorModel = (w: Workspace) =>
  (w.questionCollections || []).some((c) => c.items.some((q) => q.calculator !== undefined)) ||
  (w.assessmentRuns || []).some((r) => r.items.some((q) => q.calculator !== undefined)) ||
  (w.questionAttempts || []).some((a) => a.snapshot.calculator !== undefined) ||
  (w.questionDrafts || []).some((draft) => {
    try {
      const body = JSON.parse(draft.body);
      return Array.isArray(body?.items) && body.items.some((q: unknown) =>
        !!q && typeof q === "object" && "calculator" in q && q.calculator !== undefined);
    } catch { return false; }
  });
export interface ExportBackupOptions {
  /** Checked between media files and between zip entries; throws its reason when aborted. */
  signal?: AbortSignal;
  /** "reading" while media is fetched from storage, "packing" while the zip is built. */
  onProgress?: (stage: "reading" | "packing", done: number, total: number) => void;
}
export async function exportBackup(w: Workspace, getMedia = getBlob, opts: ExportBackupOptions = {}) {
  const media: MediaEntry[] = [],
    missing: string[] = [],
    files: { name: string; blob: Blob }[] = [];
  const refs = [...mediaRefs(w)];
  let read = 0;
  for (const ref of refs) {
    opts.signal?.throwIfAborted();
    opts.onProgress?.("reading", read++, refs.length);
    const hash = refHash(ref);
    const b = await getMedia(hash);
    if (!b) {
      missing.push(hash);
      continue;
    }
    media.push({ hash, type: b.type, size: b.size });
    files.push({ name: "media/" + hash, blob: b.blob });
  }
  const json = JSON.stringify({
    format: "lumen-backup",
    version: w.fileCourses !== undefined ? 12 : usesLateSheetFields(w) ? 11 : hasExamProfiles(w) || usesGuideRef(w) || hasFiledCollections(w) || usesRunParts(w) ? 10 : w.studyFiles !== undefined || w.studyFileProposals !== undefined ? 9 : hasGuideRecords(w) || needsDraftScopeModel(w) ? 8 : needsUnderlineModel(w) || needsMarkOffsetModel(w) ? 7 : needsCalculatorModel(w) ? 6 : needsEliminationModel(w) ? 5 : needsObjectiveModel(w) ? 4 : needsModel2(w) ? 3 : 2,
    exported: new Date().toISOString(),
    media,
    missing,
    workspace: w,
  });
  if (json.length > MAX_MANIFEST_CHARS)
    throw new Error(
      "This library's text and history are too large for one backup manifest.",
    );
  opts.signal?.throwIfAborted();
  const blob = await buildZip(
    [
      { name: MANIFEST, blob: new Blob([json], { type: "application/json" }) },
      ...files,
    ],
    { signal: opts.signal, onFile: (done, total) => opts.onProgress?.("packing", done, total) },
  );
  opts.signal?.throwIfAborted();
  return {
    blob,
    missing,
    name: `lumen-backup-${new Date().toISOString().slice(0, 10)}.lumen.zip`,
  };
}

export interface ReadBackup {
  workspace: Workspace;
  blobs: Map<string, StoredBlob>;
  missing: string[];
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
}
// Validates everything before returning; the caller writes nothing on failure.
export async function readBackup(file: Blob): Promise<ReadBackup> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const zip = head[0] === 0x50 && head[1] === 0x4b;
  if (!zip) {
    if (file.size > MAX_V1_BYTES)
      throw new Error(
        "This v1 backup is larger than 400 MB and cannot be read in a browser.",
      );
    const v1 = validate(JSON.parse(await file.text()));
    const { workspace, blobs } = await externalize(v1);
    return { workspace, blobs, missing: [], version: 1 };
  }
  const entries = await readZip(file);
  const m = entries.get(MANIFEST);
  if (!m) throw new Error("This backup has no manifest. Nothing was changed.");
  if ((await crcOf(m.blob)) !== m.crc)
    throw new Error("The backup manifest is damaged. Nothing was changed.");
  const manifest = JSON.parse(await m.blob.text());
  const media: MediaEntry[] = Array.isArray(manifest?.media)
    ? manifest.media
    : [];
  const missing: string[] = Array.isArray(manifest?.missing)
    ? manifest.missing
    : [];
  const hex = (h: unknown) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
  if (
    !media.every(
      (e) =>
        hex(e?.hash) &&
        typeof e.type === "string" &&
        Number.isSafeInteger(e.size),
    ) ||
    !missing.every(hex)
  )
    throw new Error(
      "The backup's media list is not valid. Nothing was changed.",
    );
  const envelope = manifest?.version === 12 ? 12 : manifest?.version === 11 ? 11 : manifest?.version === 10 ? 10 : manifest?.version === 9 ? 9 : manifest?.version === 8 ? 8 : manifest?.version === 7 ? 7 : manifest?.version === 6 ? 6 : manifest?.version === 5 ? 5 : manifest?.version === 4 ? 4 : manifest?.version === 3 ? 3 : 2;
  const workspace = validate(manifest, {
    version: envelope,
    media: [...media.map((e) => e.hash), ...missing],
  });
  for (const course of workspace.fileCourses ?? []) {
    for (const revision of course.revisions) {
      const checked = await prepareRevision(revision.file, revision.sources);
      if (checked.id !== revision.id || Object.keys(checked.sections).length !== Object.keys(revision.sections).length ||
          Object.entries(checked.sections).some(([ref, digest]) => revision.sections[ref] !== digest))
        throw new Error("A file course revision failed its integrity check. Nothing was changed.");
    }
  }
  const studyFileContents: StudyFileContent[] = (workspace.studyFiles || []).flatMap((file) => file.revisions);
  for (const proposal of workspace.studyFileProposals || []) {
    if (proposal.status === "pending") studyFileContents.push(proposal.content);
  }
  for (const content of studyFileContents)
    if (await sha256(new TextEncoder().encode(content.body)) !== content.digest)
      throw new Error("A study file in this backup is damaged. Nothing was changed.");
  const blobs = new Map<string, StoredBlob>();
  for (const e of media) {
    const entry = entries.get("media/" + e.hash);
    if (!entry || entry.blob.size !== e.size)
      throw new Error(
        `A media file is missing from this backup (${e.hash.slice(0, 12)}…). Nothing was changed.`,
      );
    const bytes = await entry.blob.arrayBuffer();
    if ((await sha256(bytes)) !== e.hash)
      throw new Error(
        `A media file in this backup is damaged (${e.hash.slice(0, 12)}…). Nothing was changed.`,
      );
    // Keep a lazy slice of the backup file, not a copy: large restores stay out of memory.
    blobs.set(e.hash, {
      blob: new Blob([entry.blob], { type: e.type }),
      type: e.type,
      size: e.size,
    });
  }
  return { workspace, blobs, missing, version: envelope };
}
// For v1-format outputs (single-set export, v1 fallback storage): put media back inline.
export async function inlineMedia(
  w: Workspace,
  blobs: Map<string, StoredBlob> = new Map(),
  getMedia = getBlob,
) {
  const urls = new Map<string, string>();
  for (const ref of mediaRefs(w)) {
    const hash = refHash(ref);
    const b = blobs.get(hash) || (await getMedia(hash).catch(() => undefined));
    if (b) urls.set(ref, await bytesToDataUrl(b.blob, b.type));
  }
  return mapMedia(w, (v) => (v && urls.get(v)) || v);
}
