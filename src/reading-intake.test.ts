import { pageText } from "./document-contract";
import { expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { demo } from "./demo";
import { externalize } from "./media";
import type { Source } from "./model";
import { decideReadingImport, importReadingItem, scheduledReading, readingStart, setReadingDone, type ReadingImport } from "./reading-intake";

const original = "data:application/pdf;base64," + btoa("%PDF synthetic");
const pages = ["first", "second", "third", "fourth"].map((text, index) => ({ number: index + 1, text }));
const source: Source = {
  id: "reading-proof-source", title: "Reading", author: "", kind: "PDF",
  current: "reading-proof-revision", location: "Reading.pdf", missing: false,
  revisions: [{
    id: "reading-proof-revision", name: "Reading.pdf", modified: 0, created: 0, original,
    text: pageText(pages),
    extraction: { adapter: "pdfjs", version: "fixture", warnings: [], pages },
  }],
};
const assignments = [
  { date: "2026-01-05", topic: "First class", title: "Read intro", scope: "Printed pp. 5–6", pdfPages: "1–2" },
  { date: "2026-01-06", topic: "Second class", title: "Read later", scope: "Skip the appendix", pdfPages: "3–4" },
];
const pending = (courseId: string): ReadingImport => ({
  id: "reading-proof", courseId, fingerprint: "a".repeat(64), status: "pending", source, assignments,
});

it("adds two dated readings to one frozen PDF revision and reuses the same original on reimport", () => {
  const initial = demo();
  const courseId = initial.courses[0].id;
  const draft = pending(courseId);
  const w = { ...initial, readingImports: [draft] };
  const saved = decideReadingImport(w, draft.id, true);
  expect(saved.sources).toHaveLength(w.sources.length + 1);
  expect(saved.readingImports?.[0]).toMatchObject({ status: "saved", sourceId: source.id, revisionId: source.current });
  expect(decideReadingImport(saved, draft.id, true)).toBe(saved);
  const [first] = scheduledReading(saved, courseId, assignments[0].date).readings;
  const [second] = scheduledReading(saved, courseId, assignments[1].date).readings;
  expect([first.page, second.page]).toEqual([1, 3]);
  expect(first.sourceId).toBe(second.sourceId);
  expect(first.assignmentId).not.toBe(second.assignmentId);
  expect(second.ranges).toEqual([{ start: 3, end: 4 }]);
  const marked = setReadingDone(saved, courseId, second.assignmentId, true);
  expect(scheduledReading(marked, courseId).readings.map((reading) => reading.done)).toEqual([false, true]);
  expect(setReadingDone(marked, courseId, second.assignmentId, true)).toBe(marked);
  expect(scheduledReading(setReadingDone(marked, courseId, second.assignmentId, false), courseId)
    .readings.map((reading) => reading.done)).toEqual([false, false]);
  const updated = { ...source.revisions[0], id: "new-revision" };
  const revised = { ...saved, sources: saved.sources.map((item) => item === source
    ? { ...item, current: updated.id, revisions: [...item.revisions, updated] }
    : item) };
  expect(scheduledReading(revised, courseId, assignments[0].date).readings[0].revisionId).toBe(source.current);
  const secondDraft = { ...draft, id: "again" };
  const reimported = decideReadingImport({ ...revised, readingImports: [secondDraft] }, secondDraft.id, true);
  expect(reimported.sources).toBe(revised.sources);
  expect(scheduledReading(reimported, courseId, assignments[1].date).readings).toHaveLength(1);
  expect(() => importReadingItem({ ...assignments[0], pdfPages: "5" }, source, source.current)).toThrow(/page range/);
});

it("backs up a pending import and its original, and preserves the decline receipt", async () => {
  const initial = demo();
  const draft = pending(initial.courses[0].id);
  const { workspace, blobs } = await externalize({ ...initial, readingImports: [draft] });
  const zip = await exportBackup(workspace, (hash) => Promise.resolve(blobs.get(hash)));
  const restored = await readBackup(zip.blob);
  expect(restored.workspace.readingImports).toEqual(workspace.readingImports);
  expect(restored.blobs.size).toBe(blobs.size);
  const declined = decideReadingImport(restored.workspace, draft.id, false);
  expect(declined.sources).toHaveLength(initial.sources.length);
  expect(declined.readingImports?.[0]).toEqual({
    id: draft.id, fingerprint: draft.fingerprint, courseId: draft.courseId, status: "declined",
  });
});

it("starts a reading on its own start page, else on the first assigned page, else says nothing", () => {
  const item = (scope: string, page?: number) => ({ kind: "source" as const, target: "s", title: "t", scope, ...(page ? { page } : {}) });
  expect(readingStart(item("PDF pp. 7-9, 3"), 18)).toBe(7);
  expect(readingStart(item("PDF pp. 7-9", 8), 18)).toBe(8);
  expect(readingStart(item("pp. 2-6"), 18)).toBeUndefined();
  expect(readingStart(item("All"), 18)).toBeUndefined();
  expect(readingStart(item("PDF pp. 7-90"), 18)).toBeUndefined();
});
