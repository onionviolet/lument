import { aiContextRef, aiPolicyReason, requireAIContext } from "./ai-policy";
import { readReadingImport, storeMedia } from "./db";
import { readSourceFile } from "./documents";
import { dataUrlBytes, sha256 } from "./media";
import type { Source, Workspace } from "./model";
import {
  importReadingItem, requestIdPattern, scheduledReading, validReadingAssignments,
  type ReadingImport,
} from "./reading-intake";

export const readingRequestKinds = ["list-readings", "open-reading", "queue-reading-pdf", "reading-receipt"] as const;
const maxPdfBytes = 10 * 1024 * 1024;

export type ReadingLocation = {
  courseId: string;
  sourceId: string;
  revisionId: string;
  page: number;
  assignmentId: string;
};

type Context = {
  workspace: () => Workspace | null;
  queue: (draft: ReadingImport) => void;
  open: (location: ReadingLocation) => boolean;
};

function summarize(draft: ReadingImport) {
  const { id: requestId, courseId, status } = draft;
  return {
    ok: true as const, kind: "reading-receipt" as const, requestId, courseId, status,
    ...(draft.status === "saved" ? { sourceId: draft.sourceId, revisionId: draft.revisionId } : {}),
  };
}

export async function handleReadingRequest(request: Record<string, unknown>, context: Context) {
  const w = context.workspace();
  const { kind, courseId, date, requestId, assignmentId, page, assignments, pdf, name } = request;
  if (!w || typeof courseId !== "string" || !w.courses.some((course) => course.id === courseId))
    throw new Error("The configured course is unavailable.");

  if (kind === "list-readings") {
    if (date !== undefined && typeof date !== "string") throw new Error("Use a YYYY-MM-DD class date.");
    const schedule = scheduledReading(w, courseId, date);
    return { ok: true, kind: "readings", ...schedule, readings: schedule.readings.filter((reading) =>
      !reading.sourceId || !aiPolicyReason(w, [aiContextRef("source", reading.sourceId)])) };
  }
  if (kind === "open-reading") {
    const reading = scheduledReading(w, courseId).readings.find((row) => row.assignmentId === assignmentId);
    if (!reading?.sourceId || !reading.revisionId || !reading.page)
      throw new Error("The assignment has no available saved PDF.");
    requireAIContext(w, [aiContextRef("source", reading.sourceId)]);
    const target = page ?? reading.page;
    if (typeof target !== "number" || !Number.isSafeInteger(target) || target < 1 ||
        target > reading.pageCount! ||
        (reading.ranges && !reading.ranges.some(({ start, end }) => target >= start && target <= end)))
      throw new Error("Choose a PDF page within this assignment.");
    const location = { courseId, sourceId: reading.sourceId, revisionId: reading.revisionId, assignmentId: reading.assignmentId, page: target };
    if (!context.open(location))
      throw new Error("Finish the active test or close the open dialog before opening a reading.");
    return { ok: true, kind: "reading-opened", ...location };
  }
  if (typeof requestId !== "string" || !requestIdPattern.test(requestId))
    throw new Error("A request ID must contain 1 to 64 letters, digits or hyphens.");
  const previous = w.readingImports?.find((draft) => draft.id === requestId);
  if (kind === "reading-receipt") {
    const stored = await readReadingImport(requestId);
    return stored?.courseId === courseId ? summarize(stored) :
      { ok: true, kind: "reading-receipt", requestId, courseId, status: "unknown" };
  }

  if (previous && previous.courseId !== courseId) throw new Error("That request ID is already in use.");
  if (kind !== "queue-reading-pdf" || !validReadingAssignments(assignments) ||
      typeof name !== "string" || name.length > 255 || !/^[^/\\]+\.pdf$/i.test(name) ||
      typeof pdf !== "string" || pdf.length > Math.ceil(maxPdfBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(pdf))
    throw new Error("Choose a PDF up to 10 MiB and supply valid dated assignments.");
  const { bytes } = dataUrlBytes("data:application/pdf;base64," + pdf);
  if (bytes.length > maxPdfBytes) throw new Error("Choose a PDF up to 10 MiB.");
  const fingerprint = await sha256(new TextEncoder().encode(JSON.stringify([name, await sha256(bytes), assignments])));
  if (previous && previous.fingerprint !== fingerprint)
    throw new Error("That request ID already belongs to different content.");
  if (!previous) {
    const file = new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
    const result = await readSourceFile(file, new AbortController().signal, () => {});
    if (!result.extraction?.pages?.length) throw new Error("The PDF did not provide page numbers.");
    const id = crypto.randomUUID(), revisionId = crypto.randomUUID();
    const source: Source = {
      id, current: revisionId, title: result.title?.trim() || name.replace(/\.pdf$/i, ""),
      location: name, author: result.author || "", kind: "PDF", missing: false,
      revisions: [{ ...result, id: revisionId, created: Date.now() }],
    };
    assignments.forEach((assignment) => importReadingItem(assignment, source, revisionId));
    const current = context.workspace();
    if (!current) throw new Error("The workspace is unavailable.");
    requireAIContext(current, [aiContextRef("course", courseId)]);
    source.revisions[0].original = await storeMedia(result.original);
    context.queue({ id: requestId, courseId, fingerprint, status: "pending", source, assignments });
  }

  // Confirm persistence without changing the IndexedDB writer's diff base.
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const stored = await readReadingImport(requestId);
    if (stored?.fingerprint === fingerprint) return summarize(stored);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return { ok: true, kind: "reading-receipt", requestId, courseId, status: "unconfirmed" };
}

export type ReadingReceipt = Awaited<ReturnType<typeof handleReadingRequest>>;
