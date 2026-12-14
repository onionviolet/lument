import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { exportBackup, readBackup } from "../backup";
import { blank } from "../model";
import { merge } from "../storage";
import {
  acceptRevision, fileCourse, latestRevision, manuscript, openSession, prepareRevision, recallOf,
  saveSession, sessionSelection, useLatestSort, vocabularyEvidence, type FileCourse, type SortSession, type VocabularySession,
} from "./course-file";
import { observe, tally } from "./lesson";
import fixture from "../../studio/examples/rehearsal/study-lab.course.json";

const body = (name: string) => readFileSync(new URL("../../studio/examples/rehearsal/" + name, import.meta.url), "utf8");
const sourceFiles = { "tickets.md": body("tickets.md"), "train-station.md": body("train-station.md"), "dispatch-handoff.md": body("dispatch-handoff.md") };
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

it("pins an unfinished draft to its original passage and rejects changing a saved lesson's type", async () => {
  const start = await fresh();
  const selected = sessionSelection(start).session as VocabularySession;
  const draft = { ...selected, progress: { ...selected.progress, mode: "recall" as const }, draft: "reserve" };
  const saved = saveSession(start, draft);
  const edit = await prepareRevision(fixture, { ...sourceFiles,
    "train-station.md": sourceFiles["train-station.md"].replace("book in advance", "book in advance (verb)") });
  const accepted = acceptRevision(saved, edit, start.latest);
  expect(sessionSelection(accepted).session).toEqual(draft);
  const lesson = latestRevision(start).file.lessons[0];
  if (lesson.kind !== "vocabulary") throw Error("Expected vocabulary");
  const word = lesson.items[0];
  const progress = observe(draft.progress, word, "match", vocabularyEvidence(word, latestRevision(start)));
  const checked = saveSession(accepted, { ...draft, draft: "", progress });
  expect(sessionSelection(checked).revision.id).toBe(start.latest);
  expect((sessionSelection(checked).session as VocabularySession).progress.result).toBe("match");
  const moved = saveSession(checked, { ...draft, draft: "", progress: { ...progress, result: null } });
  expect(sessionSelection(moved).revision.id).toBe(edit.id);
  const incompatible = await prepareRevision({ ...fixture, lessons: [{ ...fixture.lessons[1], id: selected.lesson }] }, sourceFiles);
  expect(() => acceptRevision(saved, incompatible, start.latest)).toThrow(/new lesson ID/);
});

it("keeps a pending choice and its key through an edit and a private backup", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "timing");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const pending = { ...session, setting: 2, phase: "drill" as const, answer: "jiu", assisted: true };
  const edit = structuredClone(fixture);
  edit.lessons[2].questions![0].key = "cai";
  const next = await prepareRevision(edit, sourceFiles);
  const saved = acceptRevision(saveSession(start, pending), next, start.latest);
  const w = { ...blank(), fileCourses: [saved] };
  const restored = await readBackup((await exportBackup(w, async () => undefined)).blob);
  expect(sessionSelection(restored.workspace.fileCourses![0])).toMatchObject({
    session: pending, revision: { id: start.latest },
  });
  edit.lessons[2].questions![0].key = "missing";
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow(/valid answer key/);
  edit.lessons[2].questions![0].key = "jiu";
  edit.lessons[3].model!.seed = 0;
  await expect(prepareRevision(edit, sourceFiles)).rejects.toThrow();
});

it("labels a repeat across revisions as seen before and never independent", async () => {
  const start = await fresh();
  const { session } = sessionSelection(start, "timing");
  if (session.kind !== "choice") throw Error("Expected multiple choice");
  const q = session.question;
  const helped = [{ revision: start.latest, question: q, answer: "jiu", assisted: true }];
  expect(recallOf([], q, false)).toEqual({ seen: 0, earlierAssisted: false });
  expect(recallOf(helped, q, true)).toEqual({ seen: 0, earlierAssisted: false });
  const edit = structuredClone(fixture);
  edit.title = "Edited title";
  const next = await prepareRevision(edit, sourceFiles);
  const saved = acceptRevision(saveSession(start, { ...session, attempts: helped }), next, start.latest);
  const latest = saved.revisions.find((r) => r.id === saved.latest)!;
  expect(latest.id).not.toBe(start.latest);
  const lesson = latest.file.lessons.find((l) => l.id === session.lesson)!;
  const adopted = openSession(latest, lesson);
  if (adopted.kind !== "choice") throw Error("Expected multiple choice");
  const kept = { ...adopted, attempts: session.attempts.concat(helped) };
  const repeat = [...kept.attempts, { revision: latest.id, question: q, answer: "jiu", assisted: false }];
  expect(recallOf(kept.attempts, q, false)).toEqual({ seen: 1, earlierAssisted: true });
  expect(recallOf(repeat, q, true)).toEqual({ seen: 1, earlierAssisted: true });
  const solo = [{ revision: start.latest, question: q, answer: "jiu", assisted: false },
    { revision: latest.id, question: q, answer: "jiu", assisted: false }];
  expect(recallOf(solo, q, true)).toEqual({ seen: 1, earlierAssisted: false });
  expect(recallOf(repeat, "other", true).seen).toBe(0);
});
