import { aiContextRef, requireAIContext } from "./ai-policy";
import { readStudyFileProposal } from "./db";
import type { Workspace } from "./model";
import { decodeBase64 } from "./agent-backup-import";
import {
  parseStudyFile, stageStudyFile, studyFileProposalId, studyFileRequestId,
  MAX_STUDY_FILE_BYTES, type StudyFileProposal,
} from "./study-files";
import { toHash } from "./routes";

export const studyFileRequestKinds = ["queue-study-file", "study-file-receipt"] as const;

function receipt(proposal: StudyFileProposal) {
  const { courseId, requestId, status } = proposal;
  return {
    ok: true, kind: "study-file-receipt", courseId, requestId, status,
    ...(proposal.status === "accepted" ? {
      fileId: proposal.fileId,
      revisionId: proposal.revisionId,
      openHash: toHash({ page: "sources", courseId, studyFileId: proposal.fileId, studyFileRevisionId: proposal.revisionId }),
    } : {}),
  };
}

export async function handleStudyFileRequest(request: Record<string, unknown>, context: {
  workspace: Workspace | null;
  change: (fn: (current: Workspace) => Workspace) => void;
  notify: (message: string) => void;
}) {
  const { kind, courseId, requestId, name, bytes, locator } = request;
  if (typeof courseId !== "string" || !context.workspace?.courses.some((course) => course.id === courseId))
    throw new Error("The configured course is unavailable.");
  if (typeof requestId !== "string" || !studyFileRequestId.test(requestId))
    throw new Error("Use a request ID of 1 to 64 letters, digits or hyphens.");
  const id = studyFileProposalId(courseId, requestId);
  const stored = await readStudyFileProposal(id);
  if (kind === "study-file-receipt")
    return stored ? receipt(stored) : { ok: true, kind: "study-file-receipt", courseId, requestId, status: "unknown" };
  if (kind !== "queue-study-file" || typeof name !== "string" || typeof bytes !== "string" ||
      bytes.length > Math.ceil(MAX_STUDY_FILE_BYTES / 3) * 4 ||
      (locator !== undefined && typeof locator !== "string"))
    throw new Error("Choose a study file under 5 MB.");
  const data = decodeBase64(bytes);
  if (data.byteLength > MAX_STUDY_FILE_BYTES) throw new Error("Study files must be under 5 MB.");
  const body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  const content = await parseStudyFile(name, body, locator);
  let added = false;
  let refused: unknown;
  context.change((current) => {
    try {
      requireAIContext(current, [aiContextRef("course", courseId)]);
    } catch (error) {
      refused = error;
      return current;
    }
    const next = stageStudyFile(current, courseId, requestId, content);
    added = next !== current;
    return next;
  });
  if (refused) throw refused;
  if (added) context.notify("A study file is ready to review in Sources & notes.");
  const deadline = Date.now() + 12000;
  do {
    const confirmed = await readStudyFileProposal(id);
    if (confirmed?.digest === content.digest && confirmed.name === content.name && confirmed.locator === content.locator)
      return receipt(confirmed);
    await new Promise((done) => setTimeout(done, 150));
  } while (Date.now() < deadline);
  return { ok: true, kind: "study-file-receipt", courseId, requestId, status: "unconfirmed" };
}
