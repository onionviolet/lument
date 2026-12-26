import { validRecall, type Recall } from "./lesson-recall";
import type { Source, Workspace } from "./model";
import { sha256 } from "./media";
import { validateStudySheet, type StudySheet } from "./study-sheet";
import { lessonTitle } from "./lesson-terms";
import { setFromLesson } from "./set-import";

export const MAX_STUDY_FILE_BYTES = 5_000_000;
export interface StudyFileCitation {
  sourceId: string;
  revisionId: string;
  excerpt: string;
}
export interface StudyFileContent {
  kind: "sheet" | "lesson";
  authorId: string;
  name: string;
  locator?: string;
  body: string;
  digest: string;
}
export interface StudyFileRevision extends StudyFileContent {
  id: string;
  saved: number;
  citation?: StudyFileCitation;
}
export interface SavedStudyFile {
  id: string;
  courseId?: string;
  name: string;
  locator?: string;
  revisions: StudyFileRevision[];
  recall?: Recall[];
}
type StudyFileProposalIdentity = {
  id: string;
  courseId: string;
  requestId: string;
  digest: string;
  name: string;
  locator?: string;
};
export type StudyFileProposal = StudyFileProposalIdentity & (
  | { status: "pending"; content: StudyFileContent }
  | { status: "accepted"; fileId: string; revisionId: string }
  | { status: "declined" }
);
export const studyFileProposalId = (courseId: string, requestId: string) => JSON.stringify([courseId, requestId]);
export const studyFileRequestId = /^[A-Za-z0-9-]{1,64}$/;

export function parseStudySheetDocument(body: string): StudySheet {
  let value: unknown;
  try { value = JSON.parse(body.replace(/^\uFEFF/, "")); }
  catch { throw new Error("That file is not valid JSON."); }
  const errors = validateStudySheet(value);
  if (errors.length) throw new Error("Invalid study sheet. " + errors.slice(0, 4).join(". "));
  return value as StudySheet;
}

export function studyFileSheet(content: StudyFileContent) {
  return parseStudySheetDocument(content.body);
}

export function studyFileTitle(content: StudyFileContent) {
  return content.kind === "sheet" ? studyFileSheet(content).title : lessonTitle(content.body, content.name);
}

function lessonId(body: string) {
  return /^\uFEFF?<!--\s*lumen-id:\s*([A-Za-z0-9_-]{1,100})\s*-->/.exec(body)?.[1];
}

export async function parseStudyFile(name: string, body: string, locator?: string): Promise<StudyFileContent> {
  const bytes = new TextEncoder().encode(body);
  if (!validName(name) || !bytes.length || bytes.length > MAX_STUDY_FILE_BYTES)
    throw new Error("Choose a study file under 5 MB.");
  if (locator !== undefined && !validLocator(locator)) throw new Error("The study file path is invalid.");
  const input = { name, body, ...(locator ? { locator } : {}) };
  const digest = await sha256(bytes);
  if (/\.(md|markdown)$/i.test(name)) {
    if (!body.trim()) throw new Error("This Markdown lesson is empty.");
    return { ...input, kind: "lesson", authorId: lessonId(body) ?? digest, digest };
  }
  if (!/\.json$/i.test(name)) throw new Error("Choose a study sheet JSON file or a Markdown lesson.");
  return { ...input, kind: "sheet", authorId: parseStudySheetDocument(body).id, digest };
}

export async function readStudyFile(file: File) {
  if (file.size > MAX_STUDY_FILE_BYTES) throw new Error("Study files must be under 5 MB.");
  const body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  return parseStudyFile(file.name, body, file.webkitRelativePath || undefined);
}

const validName = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 255 && !/[\\/\u0000-\u001f]/.test(value);
const validLocator = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 2048 &&
  value.split("/").every((part) => validName(part) && part !== "." && part !== "..");
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const identifier = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 8192;

function validCitation(value: unknown): value is StudyFileCitation {
  return record(value) && identifier(value.sourceId) && identifier(value.revisionId) &&
    typeof value.excerpt === "string" && !!value.excerpt.trim() && value.excerpt.length <= 12000;
}

function validContent(value: Record<string, unknown>) {
  if ((value.kind !== "sheet" && value.kind !== "lesson") || !validName(value.name) || typeof value.body !== "string" ||
      (value.locator !== undefined && !validLocator(value.locator)) ||
      value.body.length > MAX_STUDY_FILE_BYTES || !identifier(value.authorId) ||
      typeof value.digest !== "string" || !/^[0-9a-f]{64}$/.test(value.digest)) return false;
  if (value.kind === "lesson")
    return /\.(md|markdown)$/i.test(value.name) && !!value.body.trim() && (value.authorId === (lessonId(value.body) ?? value.digest) ||
      (!!value.locator && value.authorId === "vault:" + value.locator));
  try { return /\.json$/i.test(value.name) && parseStudySheetDocument(value.body).id === value.authorId; }
  catch { return false; }
}

export function validSavedStudyFile(value: unknown): value is SavedStudyFile {
  if (!record(value) || !identifier(value.id) || !validName(value.name) ||
      (value.locator !== undefined && !validLocator(value.locator)) ||
      (value.courseId !== undefined && !identifier(value.courseId)) ||
      !Array.isArray(value.revisions) || !value.revisions.length) return false;
  const ids = new Set<string>();
  const first = value.revisions[0];
  const valid = value.revisions.every((revision) => {
    if (!record(revision) || !validContent(revision) || !identifier(revision.id) ||
        ids.has(revision.id) || revision.authorId !== first.authorId || revision.kind !== first.kind ||
        typeof revision.saved !== "number" || !Number.isFinite(revision.saved) ||
        (revision.citation !== undefined && !validCitation(revision.citation))) return false;
    ids.add(revision.id);
    return true;
  });
  return valid && (value.recall === undefined || validRecall(value.recall, ids));
}

export function validStudyFileProposal(value: unknown): value is StudyFileProposal {
  if (!record(value) || !identifier(value.courseId) || typeof value.requestId !== "string" ||
      !studyFileRequestId.test(value.requestId) || value.id !== studyFileProposalId(value.courseId, value.requestId) ||
      (value.locator !== undefined && !validLocator(value.locator)) ||
      !validName(value.name) || typeof value.digest !== "string" || !/^[0-9a-f]{64}$/.test(value.digest)) return false;
  if (value.status === "pending")
    return record(value.content) && validContent(value.content) &&
      value.content.name === value.name && value.content.digest === value.digest && value.content.locator === value.locator;
  if (value.status === "accepted") return identifier(value.fileId) && identifier(value.revisionId);
  return value.status === "declined";
}

export function stageStudyFile(w: Workspace, courseId: string, requestId: string, content: StudyFileContent) {
  if (!w.courses.some((course) => course.id === courseId)) throw new Error("The configured course is unavailable.");
  const id = studyFileProposalId(courseId, requestId);
  const existing = w.studyFileProposals?.find((entry) => entry.id === id);
  if (existing) {
    if (existing.digest !== content.digest || existing.name !== content.name || existing.locator !== content.locator)
      throw new Error("This request ID is already in use. Choose a new request ID for changed content.");
    return w;
  }
  const proposal: StudyFileProposal = {
    id, courseId, requestId, digest: content.digest, name: content.name,
    ...(content.locator ? { locator: content.locator } : {}), status: "pending", content,
  };
  return { ...w, studyFileProposals: [...(w.studyFileProposals || []), proposal] };
}

export function decideStudyFile(w: Workspace, proposalId: string, file?: SavedStudyFile): Workspace {
  const proposal = w.studyFileProposals?.find((entry) => entry.id === proposalId);
  if (proposal?.status !== "pending") throw new Error("This study file proposal is no longer pending.");
  const identity = {
    id: proposal.id, courseId: proposal.courseId, requestId: proposal.requestId, digest: proposal.digest, name: proposal.name,
    ...(proposal.locator ? { locator: proposal.locator } : {}),
  };
  const revision = file?.revisions.at(-1);
  if (file && (file.courseId !== proposal.courseId || revision?.digest !== proposal.digest))
    throw new Error("Save the proposed revision in its intended course.");
  const updated: StudyFileProposal = file && revision
    ? { ...identity, status: "accepted", fileId: file.id, revisionId: revision.id }
    : { ...identity, status: "declined" };
  return { ...w, studyFileProposals: w.studyFileProposals!.map((entry) => entry.id === proposalId ? updated : entry) };
}

export function studyFileCitation(w: Workspace, sourceId: string, revisionId: string, excerpt: string) {
  const source = w.sources.find((item) => item.id === sourceId && !item.missing);
  const revision = source?.revisions.find((item) => item.id === revisionId);
  const citation = { sourceId, revisionId, excerpt: excerpt.trim() };
  if (!validCitation(citation) || !revision?.text.includes(citation.excerpt))
    throw new Error("Choose a saved source revision and paste an exact passage from it.");
  return citation;
}

export type StudyFilePlan = {
  file?: SavedStudyFile;
  status: "new" | "unchanged" | "moved" | "revision" | "conflict";
};

export function studyFilePlan(w: Workspace, content: StudyFileContent, courseId?: string): StudyFilePlan {
  const files = (w.studyFiles || []).filter((file) => {
    const latest = file.revisions.at(-1);
    return latest?.kind === content.kind && latest.authorId === content.authorId;
  });
  const file = files.find((entry) => entry.courseId === courseId) ??
    (courseId ? files.find((entry) => entry.courseId === undefined) : undefined);
  if (!file) return { status: files.length ? "conflict" : "new" };
  const latest = file.revisions.at(-1)!;
  const sameLocation = file.name === content.name &&
    (!file.locator || !content.locator || file.locator === content.locator);
  if (latest.digest === content.digest)
    return { file, status: sameLocation ? "unchanged" : "moved" };
  return { file, status: sameLocation ? "revision" : "conflict" };
}

export function saveStudyFile(
  w: Workspace,
  content: StudyFileContent,
  expected: StudyFilePlan,
  options: { courseId?: string; citation?: StudyFileCitation; resolveConflict?: boolean },
): { workspace: Workspace; file: SavedStudyFile } {
  const { courseId, citation, resolveConflict } = options;
  if (courseId && !w.courses.some((course) => course.id === courseId)) throw new Error("The course is unavailable.");
  const plan = studyFilePlan(w, content, courseId);
  if (plan.file !== expected.file || plan.status !== expected.status)
    throw new Error("The saved file changed. Review the updated preview before saving.");
  if (plan.status === "conflict" && !resolveConflict)
    throw new Error("Review the conflicting identity before saving.");
  if (citation) studyFileCitation(w, citation.sourceId, citation.revisionId, citation.excerpt);
  const existing = plan.file;
  const latest = existing?.revisions.at(-1);
  const sameContent = latest?.digest === content.digest;
  const sameCitation = latest?.citation?.sourceId === citation?.sourceId &&
    latest?.citation?.revisionId === citation?.revisionId && latest?.citation?.excerpt === citation?.excerpt;
  const revisions = existing?.revisions ?? [];
  const locator = content.locator ?? (existing?.name === content.name ? existing.locator : undefined);
  const file: SavedStudyFile = {
    id: existing?.id ?? crypto.randomUUID(),
    ...(existing?.recall ? { recall: existing.recall } : {}),
    name: content.name,
    ...(locator ? { locator } : {}),
    ...(courseId ? { courseId } : {}),
    revisions: sameContent && sameCitation ? revisions : [...revisions, {
      ...content, id: crypto.randomUUID(), saved: Date.now(), ...(citation ? { citation } : {}),
    }],
  };
  if (existing && existing.name === file.name && existing.locator === file.locator &&
      existing.courseId === file.courseId && revisions === file.revisions)
    return { workspace: w, file: existing };
  const workspace = { ...w, studyFiles: existing
    ? (w.studyFiles || []).map((entry) => entry.id === existing.id ? file : entry)
    : [...(w.studyFiles || []), file],
  };
  return {
    workspace: existing && !existing.courseId && courseId
      ? carryLessonPractice(workspace, file, courseId)
      : workspace,
    file,
  };
}

const retrievalSetId = (revisionId: string) => "lesson-retrieval:" + revisionId;

function linkPracticeSets(w: Workspace, courseId: string, setIds: string[]): Workspace {
  const course = w.courses.find((entry) => entry.id === courseId);
  if (!course) return w;
  const links = course.studySetIds || [];
  const active = new Set(w.sets.filter((set) => !set.archived).map((set) => set.id));
  const additions = setIds.filter((id) => active.has(id) && !links.includes(id));
  if (!additions.length) return w;
  return {
    ...w,
    courses: w.courses.map((entry) =>
      entry === course ? { ...course, studySetIds: [...links, ...additions] } : entry),
  };
}

function carryLessonPractice(w: Workspace, file: SavedStudyFile, courseId: string) {
  const setIds = file.revisions.filter((revision) => revision.kind === "lesson")
    .map((revision) => retrievalSetId(revision.id));
  return setIds.length ? linkPracticeSets(w, courseId, setIds) : w;
}

export function createLessonStudySet(w: Workspace, fileId: string, revisionId: string) {
  const file = w.studyFiles?.find((item) => item.id === fileId);
  const revision = file?.revisions.find((item) => item.id === revisionId);
  if (!file || !revision || revision.kind !== "lesson") throw new Error("This saved lesson is unavailable.");
  const setId = retrievalSetId(revision.id);
  const existing = w.sets.find((set) => set.id === setId);
  if (existing) return { workspace: w, set: existing };
  if (w.trash?.some((item) => item.kind === "set" && item.item.id === setId))
    throw new Error("Restore this lesson’s set from Recently deleted.");
  const sourceId = "study-file-source:" + file.id;
  const source = w.sources.find((item) => item.id === sourceId);
  const sourceRevision = {
    id: revision.id, text: revision.body, original: revision.body,
    name: revision.name, created: revision.saved, modified: revision.saved,
  };
  const savedSource: Source = source ? {
    ...source,
    revisions: source.revisions.some((item) => item.id === revision.id) ? source.revisions : [...source.revisions, sourceRevision],
    current: revision.id === file.revisions.at(-1)?.id ? revision.id : source.current,
  } : {
    id: sourceId, title: studyFileTitle(revision), current: revision.id,
    location: "", author: "", kind: "Markdown", missing: false, revisions: [sourceRevision],
  };
  const built = setFromLesson(revision.body, revision.name);
  const set = { ...built, id: setId, cards: built.cards.map((card) => ({ ...card, sourceId, sourceRevision: revision.id })) };
  const workspace = {
    ...w,
    sources: source ? w.sources.map((item) => item.id === sourceId ? savedSource : item) : [...w.sources, savedSource],
    sets: [...w.sets, set],
  };
  return { set, workspace: file.courseId ? linkPracticeSets(workspace, file.courseId, [setId]) : workspace };
}

export function fileStandaloneStudyFile(w: Workspace, fileId: string, courseId: string): Workspace {
  const file = w.studyFiles?.find((item) => item.id === fileId);
  if (!file || file.courseId) throw new Error("Choose an available standalone study file.");
  if (!w.courses.some((item) => item.id === courseId)) throw new Error("The course is unavailable.");
  const revision = file.revisions.at(-1)!;
  const match = studyFilePlan(w, revision, courseId).file;
  if (match && match.id !== file.id)
    throw new Error("This course already has a study file with the same authoring ID.");
  const workspace = { ...w, studyFiles: w.studyFiles!.map((item) => item.id === fileId ? { ...item, courseId } : item) };
  return carryLessonPractice(workspace, file, courseId);
}

export async function readVaultNote(file: File) {
  const note = await readStudyFile(file);
  if (note.kind !== "lesson" || !note.locator || note.locator.split("/").some(s => s.startsWith(".")))
    throw Error("Choose a visible Markdown note inside a folder.");
  return { ...note, authorId: "vault:" + note.locator };
}

export async function editNote(file: SavedStudyFile, body: string) {
  const prior = file.revisions.at(-1)!;
  const next = await parseStudyFile(file.name, body, file.locator);
  if (prior.locator && prior.authorId === "vault:" + prior.locator)
    return { ...next, authorId: prior.authorId };
  if (prior.authorId !== next.authorId)
    throw Error("Keep the lesson ID on the first line. For plain notes, choose the Obsidian folder import.");
  return next;
}
