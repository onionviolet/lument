import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { newItem } from "./assessment";
import { prepareQuestionDraftImport } from "./agent-question-drafts";
import { saveCourseGraph } from "./course-graph";
import { importGuide, policyFor, progressFor, recordAttempt, itemView, saveProgress, savePolicy } from "./guide";
import { blank, type Course, type Workspace } from "./model";
import { decideStudyFile, parseStudyFile, saveStudyFile, stageStudyFile, studyFileCitation, studyFilePlan, studyFileProposalId } from "./study-files";
import { merge } from "./storage";
import { buildZip } from "./zip";
import { demo } from "./demo";
import type { StudySheet } from "./study-sheet";

const T0 = Date.UTC(2026, 11, 4, 12);
const read = (p: string) => readFileSync(p, "utf8");
const sheet = (): StudySheet => JSON.parse(read("studio/examples/number-theory-review.sheet.json"));
const review = () => ({ name: "number-theory-review.md", text: read("studio/examples/number-theory-review.md") });
const noMedia = async () => undefined;
const course = (id: string): Course => ({ id, title: id, subject: "Fixture", description: "", objectives: [] });

function guideWorkspace(w = blank()): Workspace {
  const r = importGuide(w, sheet(), { now: T0, review: review() });
  let out = r.workspace;
  const g = out.guides![0];
  const rev = g.current;
  const s = g.revisions.find((x) => x.id === rev)!.sheet;
  const q1 = s.questions.find((x) => x.id === "Q1")!;
  out = recordAttempt(out, g, rev, itemView(g, rev, q1, policyFor(out, g), progressFor(out, g)), {
    part: "check", response: ["4"], correct: true, rule: "numeric-tolerance-v1", mark: "computed-key", now: T0,
  });
  out = saveProgress(out, g, () => ({ tryFirst: true, widgets: { [`${rev}/Q3`]: ["1", "54"] }, revealed: { [`${rev}/Q2`]: 1 } }), T0);
  out = savePolicy(out, { ...policyFor(out, g), aiHelp: "not-allowed" }, T0);
  return out;
}

// A course-scoped agent draft (agentCourseId set) built by the real import path.
function scopedDraftWorkspace(w = blank()): Workspace {
  const a = course("course-a");
  const text = "Exact synthetic line.";
  let out: Workspace = { ...w, courses: [...w.courses, a] };
  out.sources = [...out.sources, {
    id: "src", title: "Synthetic", location: "", author: "Fixture", kind: "text", current: "r1", missing: false,
    revisions: [{ id: "r1", text, original: text, name: "s.txt", created: 1, modified: 1 }],
  }];
  a.readingSchedule = [{ id: "day", date: "2026-11-25", topic: "Fixture", items: [{ kind: "source", target: "src", title: "Src", scope: "All" }] }];
  out.courses = out.courses.map((c) => (c.id === a.id ? a : c));
  out = saveCourseGraph(out, a, { units: [{ id: "unit", title: "Unit", objectiveIds: ["obj"] }], objectives: [{ id: "obj", title: "obj", sourceId: "src", sourceRevision: "r1" }], prerequisites: {}, artifacts: {} });
  const q = { ...newItem({ id: "src", revision: "r1", title: "Synthetic", excerpt: text }), id: "draft-q", prompt: "Synthetic choose A",
    options: [{ id: "a", text: "A", rationale: "Fixture" }, { id: "b", text: "B", rationale: "Fixture" }], key: ["a"] };
  return prepareQuestionDraftImport(out, { id: "draft", title: "Scoped draft", items: [q] }, 100, "course-a").workspace;
}

async function studyFileWorkspace() {
  const fixture: Workspace = { ...blank(), courses: [course("one"), course("agent-one")] };
  fixture.sources = [{
    id: "passage", title: "Source", author: "", kind: "Markdown", location: "", missing: false, current: "r1",
    revisions: [{ id: "r1", name: "source.md", text: "An exact source passage.", original: "An exact source passage.", created: 1, modified: 1 }],
  }];
  const first = JSON.stringify(sheet());
  const second = JSON.stringify({ ...sheet(), title: sheet().title + " revised" });
  const c1 = await parseStudyFile("count.sheet.json", first, "a/count.sheet.json");
  const citation = studyFileCitation(fixture, "passage", "r1", "An exact source passage.");
  const filed = saveStudyFile(fixture, c1, studyFilePlan(fixture, c1, "one"), { courseId: "one", citation });
  const c2 = await parseStudyFile("count.sheet.json", second, "a/count.sheet.json");
  const updated = saveStudyFile(filed.workspace, c2, studyFilePlan(filed.workspace, c2, "one"), { courseId: "one", citation });
  // An accepted agent proposal gives a receipt tied to a revision.
  const lesson = await parseStudyFile("lesson.md", "# Symbols\n\n## Terms\n- alpha | first letter | α\n");
  const requestId = "synthetic-request";
  const staged = stageStudyFile(updated.workspace, "agent-one", requestId, lesson);
  const accepted = saveStudyFile(staged, lesson, studyFilePlan(staged, lesson, "agent-one"), { courseId: "agent-one" });
  const workspace = decideStudyFile(accepted.workspace, studyFileProposalId("agent-one", requestId), accepted.file);
  return { workspace, first, second };
}

const manifestZip = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("backup envelope version selection and round trips", () => {
  it("exports guides plus an agent-scoped draft at v8 and restores both exactly", async () => {
    const w = scopedDraftWorkspace(guideWorkspace());
    expect(w.guides?.length).toBeGreaterThan(0);
    expect(w.guideAttempts?.length).toBeGreaterThan(0);
    expect(w.guideProgress?.length).toBeGreaterThan(0);
    expect(w.questionDrafts?.[0].agentCourseId).toBe("course-a");
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(8);
    const merged = merge(blank(), back.workspace);
    for (const k of ["guides", "guideAttempts", "guideProgress", "coursePolicies", "questionDrafts", "sources", "courses"] as const)
      expect(merged[k]).toEqual(w[k]);
    expect(merged.studyFiles).toBeUndefined();
  });

  it("exports a guide-only workspace at v8 and restores it exactly", async () => {
    const w = guideWorkspace();
    expect(w.questionDrafts?.length ?? 0).toBe(0);
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(8);
    const merged = merge(blank(), back.workspace);
    for (const k of ["guides", "guideAttempts", "guideProgress", "coursePolicies", "sources"] as const) expect(merged[k]).toEqual(w[k]);
    expect(back.workspace.studyFiles).toBeUndefined();
    expect(back.workspace.studyFileProposals).toBeUndefined();
  });

  it("exports study files at v9 and restores files, revisions, citations and receipts exactly", async () => {
    const { workspace, first, second } = await studyFileWorkspace();
    expect(workspace.studyFiles!.length).toBe(2);
    expect(workspace.studyFileProposals?.[0].status).toBe("accepted");
    const back = await readBackup((await exportBackup(workspace, noMedia)).blob);
    expect(back.version).toBe(9);
    expect(back.workspace.studyFiles).toEqual(workspace.studyFiles);
    expect(back.workspace.studyFileProposals).toEqual(workspace.studyFileProposals);
    const sheetFile = back.workspace.studyFiles!.find((f) => f.revisions.length === 2)!;
    expect(sheetFile.revisions.map((r) => r.body)).toEqual([first, second]);
    expect(JSON.stringify(back.workspace.studyFiles)).toContain("An exact source passage.");
    expect(merge(blank(), back.workspace).studyFiles).toEqual(workspace.studyFiles);
  });

  it("verifies revision digests: a tampered study file body is refused", async () => {
    const { workspace } = await studyFileWorkspace();
    const bad = structuredClone(workspace);
    bad.studyFiles![0].revisions[0].body += " tampered";
    await expect(readBackup((await exportBackup(bad, noMedia)).blob)).rejects.toThrow(/damaged|not a valid Lumen v9 backup/);
  });

  it("still restores pre-v9 backups: plain v2, a v8 envelope, and the stored v1 and v2 fixtures", async () => {
    const plain = demo();
    const plainBack = await readBackup((await exportBackup(plain, noMedia)).blob);
    expect(plainBack.version).toBe(2);
    expect(merge(blank(), plainBack.workspace).sets).toEqual(plain.sets);

    const g = guideWorkspace();
    const v8 = await readBackup((await exportBackup(g, noMedia)).blob);
    expect(v8.version).toBe(8);
    expect(v8.workspace.studyFiles).toBeUndefined();
    expect(v8.workspace.studyFileProposals).toBeUndefined();
    expect(merge(blank(), v8.workspace).guides).toEqual(g.guides);

    // A hand-built v7 envelope with no new fields reads as v7.
    const v7 = await readBackup(await manifestZip(7, plain));
    expect(v7.version).toBe(7);
    expect(v7.workspace.studyFiles).toBeUndefined();

    const v1 = await readBackup(new Blob([readFileSync("src/fixtures/old-v1-backup.json")]));
    const v2 = await readBackup(new Blob([readFileSync("src/fixtures/old-v2-backup.lumen.zip")]));
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(v1.workspace.studyFiles).toBeUndefined();
    expect(v2.workspace.studyFiles).toBeUndefined();
    expect(merge(blank(), v1.workspace)).toBeDefined();
    expect(merge(blank(), v2.workspace).guides).toBeUndefined();
  });

  it("rejects study files under any pre-v9 envelope", async () => {
    const { workspace } = await studyFileWorkspace();
    for (const version of [2, 7, 8]) {
      await expect(readBackup(await manifestZip(version, workspace))).rejects.toThrow(new RegExp(`not a valid Lumen v${version} backup`));
    }
    const proposalsOnly = { ...blank(), studyFileProposals: [] } as Workspace;
    await expect(readBackup(await manifestZip(8, proposalsOnly))).rejects.toThrow(/not a valid Lumen v8 backup/);
  });
});
