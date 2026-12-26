import type { Source, Workspace } from "./model";
import {
  assignedPdfPages, dayKey, readingItemKey, validClassDate,
  type ReadingDay, type ReadingItem,
} from "./reading-schedule";

export type ReadingSelection = { courseId: string; assignmentId: string };
export type OpenSource = (sourceId?: string, revision?: string, page?: number, reading?: ReadingSelection) => void;

export type ReadingAssignmentInput = {
  date: string;
  topic: string;
  title: string;
  scope: string;
  pdfPages: string;
};

export type ReadingImport = {
  id: string;
  courseId: string;
  fingerprint: string;
} & (
  | { status: "pending"; source: Source; assignments: ReadingAssignmentInput[] }
  | { status: "saved"; sourceId: string; revisionId: string }
  | { status: "declined" }
);

export const requestIdPattern = /^[A-Za-z0-9-]{1,64}$/;
const boundedText = (text: unknown, max: number): text is string =>
  typeof text === "string" && !!text.trim() && text.length <= max;

export function validReadingAssignments(value: unknown): value is ReadingAssignmentInput[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 20 &&
    value.every((item) => item && boundedText(item.date, 10) && validClassDate(item.date) &&
      boundedText(item.topic, 200) && boundedText(item.title, 300) &&
      typeof item.scope === "string" && item.scope.length <= 1000 &&
      boundedText(item.pdfPages, 200));
}

export function readingRanges(item: ReadingItem, pageCount: number) {
  const assigned = assignedPdfPages(item.scope, pageCount);
  return assigned?.ranges.length ? assigned.ranges : assigned && [{ start: 1, end: pageCount }];
}

/** Where a reading opens when no page was left in it, or nothing when neither its start page nor its scope says. */
export function readingStart(item: ReadingItem, pageCount: number) {
  return item.page ?? readingRanges(item, pageCount)?.[0]?.start;
}

export function assignmentKey(day: ReadingDay, item: ReadingItem) {
  return JSON.stringify([day.id, readingItemKey(item)]);
}

export function setReadingDone(w: Workspace, courseId: string, assignmentId: string, done: boolean): Workspace {
  const course = w.courses.find((c) => c.id === courseId);
  const day = course?.readingSchedule?.find((d) =>
    d.items.some((item) => assignmentKey(d, item) === assignmentId));
  const item = day?.items.find((entry) => assignmentKey(day, entry) === assignmentId);
  if (!course || !day || !item || !!item.done === done) return w;
  const updated = { ...day, items: day.items.map((entry) => entry === item ? { ...entry, done } : entry) };
  return {
    ...w,
    courses: w.courses.map((entry) => entry === course
      ? { ...course, readingSchedule: course.readingSchedule!.map((d) => d === day ? updated : d) }
      : entry),
  };
}

export function scheduledReading(w: Workspace, courseId: string, date?: string) {
  const course = w.courses.find((item) => item.id === courseId);
  if (!course) throw new Error("The selected course is unavailable.");
  if (date !== undefined && (!date || !validClassDate(date))) throw new Error("Use a YYYY-MM-DD class date.");
  const readings = (course.readingSchedule ?? [])
    .filter((day) => date === undefined || day.date === date)
    .flatMap((day) => day.items.map((item) => {
      const source = item.kind === "source" ? w.sources.find((s) => s.id === item.target) : undefined;
      const revision = source?.revisions.find((r) => r.id === (item.revision ?? source.current));
      const pageCount = revision?.extraction?.pages?.length ?? 0;
      const ranges = readingRanges(item, pageCount);
      return {
        assignmentId: assignmentKey(day, item), date: day.date, topic: day.topic,
        title: item.title, scope: item.scope, kind: item.kind, done: !!item.done,
        ...(source && revision && !source.missing ? { sourceId: source.id, revisionId: revision.id } : {}),
        ...(pageCount ? { pageCount, page: readingStart(item, pageCount) ?? 1, ranges } : {}),
      };
    }));
  return { courseId, title: course.title, readings };
}

export function importReadingItem(input: ReadingAssignmentInput, source: Source, revisionId: string): ReadingItem {
  const pageCount = source.revisions.find((r) => r.id === revisionId)?.extraction?.pages?.length ?? 0;
  const amount = assignedPdfPages("PDF pp. " + input.pdfPages, pageCount);
  if (!amount?.ranges.length) throw new Error(`Check the PDF page range for “${input.title}”. This PDF has ${pageCount} pages.`);
  return {
    kind: "source", target: source.id, revision: revisionId, title: input.title.trim(),
    scope: [input.scope.trim(), "PDF pp. " + input.pdfPages.trim()].filter(Boolean).join(" · "),
    page: Math.min(...amount.ranges.map((range) => range.start)),
  };
}

export function decideReadingImport(w: Workspace, id: string, accept: boolean): Workspace {
  const draft = w.readingImports?.find((entry) => entry.id === id);
  if (!draft || draft.status !== "pending") return w;
  const { courseId, fingerprint } = draft;
  const course = w.courses.find((entry) => entry.id === courseId);
  if (accept && !course) return w;
  if (!accept || !course) {
    const receipt: ReadingImport = { id, courseId, fingerprint, status: "declined" };
    return { ...w, readingImports: w.readingImports!.map((entry) => entry.id === id ? receipt : entry) };
  }

  const staged = draft.source.revisions[0];
  const duplicate = w.sources.find((source) => !source.missing &&
    source.revisions.some((revision) => revision.original === staged.original && revision.extraction?.adapter === "pdfjs" &&
      revision.extraction.pages?.length === staged.extraction?.pages?.length));
  const source = duplicate ?? draft.source;
  const revision = source.revisions.find((entry) => entry.original === staged.original && entry.extraction?.adapter === "pdfjs" &&
    entry.extraction.pages?.length === staged.extraction?.pages?.length)!;
  const days = new Map((course.readingSchedule ?? []).map((day) => [dayKey(day), day]));
  for (const [at, assignment] of draft.assignments.entries()) {
    const day = { id: `reading-${id}-${at + 1}`, date: assignment.date, topic: assignment.topic.trim(), items: [] };
    const key = dayKey(day);
    const existing = days.get(key) ?? day;
    const item = importReadingItem(assignment, source, revision.id);
    if (!existing.items.some((entry) => readingItemKey(entry) === readingItemKey(item)))
      days.set(key, { ...existing, items: [...existing.items, item] });
  }
  const receipt: ReadingImport = { id, courseId, fingerprint, status: "saved", sourceId: source.id, revisionId: revision.id };
  return {
    ...w,
    sources: duplicate ? w.sources : [...w.sources, source],
    courses: w.courses.map((entry) => entry.id === courseId ? { ...entry, readingSchedule: [...days.values()] } : entry),
    readingImports: w.readingImports!.map((entry) => entry.id === id ? receipt : entry),
  };
}
