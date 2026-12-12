import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { exportBackup, readBackup } from "../backup";
import { blank } from "../model";
import { merge } from "../storage";
import {
  acceptRevision, fileCourse, latestRevision, manuscript, prepareRevision,
  saveSession, sessionSelection, useLatestSort, vocabularyEvidence, type FileCourse, type SortSession, type VocabularySession,
} from "./course-file";
import { observe, tally } from "./lesson";
import fixture from "../../studio/examples/rehearsal/study-lab.course.json";

const body = (name: string) => readFileSync(new URL("../../studio/examples/rehearsal/" + name, import.meta.url), "utf8");
const sourceFiles = { "train-station.md": body("train-station.md"), "dispatch-handoff.md": body("dispatch-handoff.md") };
const fresh = async () => fileCourse(await prepareRevision(fixture, sourceFiles), 1);
const selectedSort = (record: FileCourse) => sessionSelection(record, "tag-sort").session as SortSession;

it("refuses missing or duplicate citations, false anchors in snippets and invalid answer destinations", async () => {
  await expect(prepareRevision(fixture, { "train-station.md": sourceFiles["train-station.md"] })).rejects.toThrow(/Missing source/);
  const fenced = "# Source\n\n```md\n## Anchor {#tag-rule}\nText\n```";
  expect(manuscript(fenced).sections).toEqual([]);
  await expect(prepareRevision(fixture, { ...sourceFiles, "dispatch-handoff.md": fenced })).rejects.toThrow(/Missing source/);
  await expect(prepareRevision(fixture, { ...sourceFiles, "dispatch-handoff.md":
    sourceFiles["dispatch-handoff.md"] + "\n## Duplicate {#tag-rule}\nMore text." })).rejects.toThrow(/duplicate source anchors/);
  const broken = structuredClone(fixture);
  broken.lessons[1].challenge!.placements.case = "unknown";
  await expect(prepareRevision(broken, sourceFiles)).rejects.toThrow(/valid destination/);
});

it("preserves an unfinished sort and its earlier source through a changed key, then adopts the new revision explicitly", async () => {
  const start = await fresh();
  const session = { ...selectedSort(start), variant: "gold", phase: "drill" as const, placements: { case: "north" } };
  const saved = saveSession(start, session, 2);
  const edited = structuredClone(fixture);
  edited.lessons[1].challenge!.placements.case = "south";
  const next = await prepareRevision(edited, { ...sourceFiles, "dispatch-handoff.md": sourceFiles["dispatch-handoff.md"] + "\n\nRevision two." });
  const accepted = acceptRevision(saved, next, start.latest, 3);
  expect(sessionSelection(accepted)).toMatchObject({ revision: { id: start.latest }, session });
  expect(useLatestSort(accepted, session)).toEqual(session);
  expect(useLatestSort(accepted, { ...session, phase: "worked" })).toMatchObject({
    revision: next.id, variant: "gold", placements: {}, phase: "worked",
  });
  expect(acceptRevision(accepted, next, start.latest)).toBe(accepted);
  expect(() => acceptRevision(accepted, latestRevision(start), start.latest)).toThrow(/changed while/);
});

it("invalidates meaning results only for affected anchors and carries a sibling's draft and history forward", async () => {
  const start = await fresh();
  const revision = latestRevision(start);
  const lesson = revision.file.lessons[0];
  if (lesson.kind !== "vocabulary") throw new Error("Fixture requires vocabulary first.");
  const [first, second] = lesson.items;
  const initial = sessionSelection(start).session as VocabularySession;
  const firstKey = vocabularyEvidence(first, revision);
  const secondKey = vocabularyEvidence(second, revision);
  const attemptedFirst = observe(initial.progress, first, "match", firstKey);
  const attemptedBoth = observe({ ...attemptedFirst, current: second.id, result: null }, second, "match", secondKey);
  const saved = saveSession(start, { ...initial, progress: { ...attemptedBoth, result: null, mode: "recall" }, draft: "station" });
  const updatedSource = sourceFiles["train-station.md"].replace("I booked two train tickets yesterday.", "I reserved two train tickets yesterday.");
  const next = await prepareRevision(fixture, { ...sourceFiles, "train-station.md": updatedSource });
  const accepted = acceptRevision(saved, next, start.latest);
  const resumed = sessionSelection(accepted).session as VocabularySession;
  expect(resumed.draft).toBe("station");
  expect(resumed.progress.evidence).toEqual(attemptedBoth.evidence);
  expect(tally(lesson, resumed.progress, word => vocabularyEvidence(word, next))).toMatchObject({ matched: 1, attempted: 1 });
});

it("keeps import atomic and includes source snapshots, private progress and existing notes in a v12 backup", async () => {
  const start = await fresh();
  const saved = saveSession(start, { ...selectedSort(start), phase: "drill", placements: { case: "north" } }, 2);
  const w = blank();
  w.notes.push({ id: "note-existing", title: "Existing note", body: "Still here", created: 1, updated: 1, authorship: "learner", reviewed: true });
  w.fileCourses = [saved];
  const backup = await exportBackup(w, async () => undefined);
  const restored = await readBackup(backup.blob);
  expect(restored.version).toBe(12);
  expect(restored.workspace).toEqual(w);
  expect(merge(blank(), restored.workspace).fileCourses).toEqual([saved]);
  expect(() => merge({ ...blank(), fileCourses: [saved] }, restored.workspace)).toThrow(/File course IDs overlap/);
  const tampered = structuredClone(w);
  tampered.fileCourses![0].revisions[0].sources["dispatch-handoff.md"] += "\nContent swapped.";
  await expect(readBackup((await exportBackup(tampered, async () => undefined)).blob)).rejects.toThrow(/integrity check/);
});
