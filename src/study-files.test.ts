import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import sheet from "../studio/examples/counting-demo.sheet.json";
import { blank, type Course } from "./model";
import {
  createLessonStudySet, decideStudyFile, fileStandaloneStudyFile, parseStudyFile, saveStudyFile,
  stageStudyFile, studyFileCitation, studyFilePlan, studyFileProposalId,
} from "./study-files";
import { exportBackup, readBackup } from "./backup";
import { merge } from "./storage";
import { load, save } from "./db";
import { handleStudyFileRequest } from "./agent-study-files";

const course = (id: string): Course => ({ id, title: id, subject: "Fixture", description: "", objectives: [] });
const data = JSON.stringify(sheet);
const revised = JSON.stringify({ ...sheet, title: sheet.title + " revised" });

it("preserves exact sheet revisions, citations and identity across a move and offline restore", async () => {
  const fixture = blank();
  fixture.courses = [course("one"), course("two")];
  fixture.sources = [{
    id: "passage", title: "Source", author: "", kind: "Markdown", location: "", missing: false, current: "r1",
    revisions: [{ id: "r1", name: "source.md", text: "An exact source passage.", original: "An exact source passage.", created: 1, modified: 1 }],
  }];
  const content = await parseStudyFile("count.sheet.json", data, "first/count.sheet.json");
  expect(() => studyFileCitation(fixture, "passage", "r1", "missing passage")).toThrow(/exact passage/);
  const citation = studyFileCitation(fixture, "passage", "r1", "An exact source passage.");
  const initial = saveStudyFile(fixture, content, studyFilePlan(fixture, content), { citation });
  const same = saveStudyFile(initial.workspace, content, studyFilePlan(initial.workspace, content), { citation });
  expect(same.workspace).toBe(initial.workspace);

  const moved = await parseStudyFile("count.sheet.json", data, "second/count.sheet.json");
  const movedPlan = studyFilePlan(initial.workspace, moved, "one");
  expect(movedPlan.status).toBe("moved");
  const filed = saveStudyFile(initial.workspace, moved, movedPlan, { courseId: "one", citation });
  expect(filed.file.id).toBe(initial.file.id);
  expect(filed.file.revisions).toHaveLength(1);
  const changed = await parseStudyFile("count.sheet.json", revised, "second/count.sheet.json");
  expect(studyFilePlan(filed.workspace, changed, "two").status).toBe("conflict");
  const changedPlan = studyFilePlan(filed.workspace, changed, "one");
  expect(changedPlan.status).toBe("revision");
  const updated = saveStudyFile(filed.workspace, changed, changedPlan, { courseId: "one", citation });
  expect(() => saveStudyFile(updated.workspace, changed, changedPlan, { courseId: "one", citation })).toThrow(/updated preview/);
  expect(updated.file.revisions.map((item) => item.body)).toEqual([data, revised]);
  const backup = await readBackup((await exportBackup(updated.workspace)).blob);
  expect(backup.version).toBe(9);
  expect(merge(blank(), backup.workspace).studyFiles).toEqual([updated.file]);
  expect(() => merge(updated.workspace, backup.workspace)).toThrow(/overlaps|overlap/);
});

it("carries existing retrieval set identity on first filing, without overriding an explicit unlink", async () => {
  const initial = { ...blank(), courses: [course("one")] };
  const lesson = await parseStudyFile("symbols.md", "# Symbols\n\n## Terms\n- α | alpha");
  const standalone = saveStudyFile(initial, lesson, studyFilePlan(initial, lesson), {});
  const revision = standalone.file.revisions[0];
  const { workspace, set } = createLessonStudySet(standalone.workspace, standalone.file.id, revision.id);
  const filed = fileStandaloneStudyFile(workspace, standalone.file.id, "one");
  const reimported = saveStudyFile(workspace, lesson, studyFilePlan(workspace, lesson, "one"), { courseId: "one" }).workspace;
  expect(reimported).toEqual(filed);
  expect(filed.courses[0].studySetIds).toEqual([set.id]);
  expect(filed.sets).toBe(workspace.sets);
  const freshFile = saveStudyFile(initial, lesson, studyFilePlan(initial, lesson, "one"), { courseId: "one" });
  const fresh = createLessonStudySet(freshFile.workspace, freshFile.file.id, freshFile.file.revisions[0].id);
  expect(fresh.workspace.courses[0].studySetIds).toEqual([fresh.set.id]);
  const unlinked = { ...filed, courses: [{ ...filed.courses[0], studySetIds: [] }] };
  expect(createLessonStudySet(unlinked, standalone.file.id, revision.id).workspace).toBe(unlinked);
  expect(saveStudyFile(unlinked, lesson, studyFilePlan(unlinked, lesson, "one"), { courseId: "one" }).workspace).toBe(unlinked);
});

it("holds scoped proposals for approval and returns the durable, revision-pinned receipt only to the intended course", async () => {
  const initial = { ...blank(), courses: [course("agent-one"), course("agent-two")] };
  const content = await parseStudyFile("count.sheet.json", data);
  const requestId = "fixture-agent-request";
  const pending = stageStudyFile(initial, "agent-one", requestId, content);
  expect(stageStudyFile(pending, "agent-one", requestId, content)).toBe(pending);
  expect(() => stageStudyFile(pending, "agent-one", requestId, { ...content, name: "other.sheet.json" })).toThrow(/already in use/);
  expect(pending.studyFiles).toBeUndefined();
  const accepted = saveStudyFile(pending, content, studyFilePlan(pending, content, "agent-one"), { courseId: "agent-one" });
  const proposalId = studyFileProposalId("agent-one", requestId);
  expect(() => decideStudyFile(accepted.workspace, proposalId, { ...accepted.file, courseId: "agent-two" })).toThrow(/intended course/);
  await load();
  const workspace = decideStudyFile(accepted.workspace, proposalId, accepted.file);
  await save(workspace);
  const context = { workspace, change: () => {}, notify: () => {} };
  const request = { kind: "study-file-receipt", requestId };
  const saved = await handleStudyFileRequest({ ...request, courseId: "agent-one" }, context);
  expect(saved).toMatchObject({
    status: "accepted", fileId: accepted.file.id,
    openHash: expect.stringContaining("fileRevision=" + accepted.file.revisions[0].id),
  });
  expect(await handleStudyFileRequest({ ...request, courseId: "agent-two" }, context)).toMatchObject({ status: "unknown" });
  const backup = await readBackup((await exportBackup(workspace)).blob);
  expect(backup.workspace.studyFileProposals).toEqual(workspace.studyFileProposals);
  const detachedReceipt = { ...workspace, studyFiles: [] };
  await expect(readBackup((await exportBackup(detachedReceipt)).blob)).rejects.toThrow(/valid Lumen v9 backup/);
  const declined = decideStudyFile(pending, proposalId);
  expect(declined.studyFileProposals?.[0].status).toBe("declined");
  expect(stageStudyFile(declined, "agent-one", requestId, content)).toBe(declined);
});

it("accepts Markdown through the same path and produces one revision-linked retrieval set", async () => {
  const markdown = "<!-- lumen-id: example-lesson -->\n# Symbols\n\n## Terms\n- alpha | first letter | α\n";
  const content = await parseStudyFile("symbols.md", markdown);
  const fixture = { ...blank(), courses: [course("one")] };
  const first = saveStudyFile(fixture, content, studyFilePlan(fixture, content, "one"), { courseId: "one" });
  const revisionId = first.file.revisions[0].id;
  const result = createLessonStudySet(first.workspace, first.file.id, revisionId);
  expect(result.set.cards[0]).toMatchObject({ term: "alpha", definition: "first letter", alternatives: ["α"], sourceRevision: revisionId });
  expect(result.workspace.courses[0].studySetIds).toEqual([result.set.id]);
  expect(createLessonStudySet(result.workspace, first.file.id, revisionId).workspace).toBe(result.workspace);
  const edited = await parseStudyFile("symbols.md", markdown.replace("first letter", "first Greek letter"));
  const second = saveStudyFile(result.workspace, edited, studyFilePlan(result.workspace, edited, "one"), { courseId: "one" });
  expect(second.workspace.sets).toBe(result.workspace.sets);
  expect(second.file.revisions).toHaveLength(2);
});
