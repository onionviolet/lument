import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { load, save } from "./db";
import { MOCK_MAX, MOCK_MINUTES } from "./emt";
import {
  EMT_CHOICE, NO_PROFILE, isKnown, newExamProfile, removeExamProfile, saveExamProfile, validExamProfile, type ExamProfile,
} from "./exam-profile";
import { emtPreset, examProfiles, profileForChoice } from "./exam-profile-emt";
import { blank, type Workspace } from "./model";
import { readQuizHubSetup } from "./quiz-hub-setup";
import { merge } from "./storage";
import { buildZip } from "./zip";

const noMedia = async () => undefined;
const T0 = Date.UTC(2026, 11, 4, 12);

function withProfile(w: Workspace = blank()): { w: Workspace; p: ExamProfile } {
  const course = { id: "course-x", title: "Synthetic course", subject: "Fixture", description: "", objectives: [] };
  const base: Workspace = { ...w, courses: [...w.courses, course] };
  const p: ExamProfile = {
    ...newExamProfile("Synthetic final", "course-x", T0, "exam-profile-final"),
    window: { value: { start: "2026-12-14", end: "2026-12-16" }, from: "Synthetic syllabus page 2" },
    parts: [
      { id: "part-1", label: "Multiple choice", format: { value: "single-choice", from: "Synthetic syllabus page 2" }, count: { value: 40, from: "Synthetic syllabus page 2" }, points: { unknown: true } },
      { id: "part-2", label: "Essay", format: { value: "essay", from: "Synthetic announcement" }, count: { unknown: true }, points: { unknown: true } },
    ],
  };
  return { w: saveExamProfile(base, p, T0), p: { ...p, updated: T0 } };
}

describe("exam profiles (XR1)", () => {
  it("starts every fact unknown and keeps unknown distinct from a value", () => {
    const p = newExamProfile("  ", undefined, T0, "exam-profile-a");
    expect(p.title).toBe("Untitled exam");
    expect(([p.window, p.durationMinutes, p.aids, p.parts[0].format, p.parts[0].count, p.parts[0].points] as Parameters<typeof isKnown>[0][]).every((k) => !isKnown(k))).toBe(true);
    expect(validExamProfile(p)).toBe(true);
  });

  it("refuses a known value without a source, and unknown with a value", () => {
    const p = newExamProfile("Final", undefined, T0, "exam-profile-a");
    expect(validExamProfile({ ...p, durationMinutes: { value: 90, from: "" } })).toBe(false);
    expect(validExamProfile({ ...p, durationMinutes: { value: 90 } })).toBe(false);
    expect(validExamProfile({ ...p, durationMinutes: { unknown: true, value: 90 } })).toBe(false);
    expect(validExamProfile({ ...p, window: { value: { start: "2026-12-16", end: "2026-12-14" }, from: "x" } })).toBe(false);
    expect(validExamProfile({ ...p, parts: [] })).toBe(false);
    expect(validExamProfile({ ...p, parts: [{ ...p.parts[0], format: { value: "oral", from: "x" } }] })).toBe(false);
  });

  it("models the EMT preset exactly as the old Practice target encoded it", () => {
    const emt = emtPreset();
    expect(emt.preset).toBe("emt-nremt");
    expect(emt.durationMinutes).toMatchObject({ value: MOCK_MINUTES });
    expect(emt.parts).toHaveLength(1);
    expect(emt.parts[0].count).toMatchObject({ value: MOCK_MAX });
    expect(emt.parts[0].format).toMatchObject({ value: "mixed-choice" });
    // Never recorded before, so never invented now.
    expect(isKnown(emt.window)).toBe(false);
    expect(isKnown(emt.aids)).toBe(false);
    expect(isKnown(emt.parts[0].points)).toBe(false);
    expect(validExamProfile(emt)).toBe(true);
  });

  it("lists the EMT preset first, replaced by a saved copy, and keeps the old choice values", () => {
    const { w } = withProfile();
    expect(examProfiles(blank()).map((p) => p.id)).toEqual(["exam-profile-emt-nremt"]);
    expect(examProfiles(w).map((p) => p.title)).toEqual(["EMT · AAOS chapters and NREMT exam tools", "Synthetic final"]);
    expect(profileForChoice(w, NO_PROFILE)).toBeUndefined();
    expect(profileForChoice(w, EMT_CHOICE)?.preset).toBe("emt-nremt");
    expect(profileForChoice(w, "exam-profile-final")?.title).toBe("Synthetic final");
    const edited = saveExamProfile(w, { ...emtPreset(), aids: { value: "None", from: "Synthetic handbook" } }, T0);
    expect(examProfiles(edited)).toHaveLength(2);
    expect(profileForChoice(edited, EMT_CHOICE)?.aids).toEqual({ value: "None", from: "Synthetic handbook" });
  });

  it("removing a profile changes nothing else in the workspace", () => {
    const { w } = withProfile();
    const runs = [{ id: "run" }] as unknown as Workspace["assessmentRuns"];
    const before = { ...w, assessmentRuns: runs };
    const after = removeExamProfile(before, "exam-profile-final");
    expect("examProfiles" in after).toBe(false);
    expect({ ...after, examProfiles: undefined }).toEqual({ ...before, examProfiles: undefined });
  });

  it("returns to the older envelope after the last profile is removed, and reads an empty list anywhere", async () => {
    const { w } = withProfile();
    const removed = removeExamProfile(w, "exam-profile-final");
    expect((await readBackup((await exportBackup(removed, noMedia)).blob)).version).toBeLessThan(10);
    expect((await readBackup((await exportBackup({ ...removed, examProfiles: [] }, noMedia)).blob)).version).toBeLessThan(10);
    const zip = await buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version: 9, exported: "x", media: [], missing: [], workspace: { ...removed, examProfiles: [] } })], { type: "application/json" }) }]);
    await expect(readBackup(zip)).resolves.toMatchObject({ version: 9 });
    await load();
    await save(removed);
    expect((await load())?.examProfiles ?? []).toEqual([]);
  });

  it("round-trips through IndexedDB with unknown fields intact", async () => {
    const { w, p } = withProfile();
    await load();
    await save(w);
    const back = await load();
    expect(back?.examProfiles).toEqual([p]);
    expect(back?.examProfiles?.[0].parts[1].count).toEqual({ unknown: true });
  });

  it("exports at envelope 10 and restores exactly, unknowns included", async () => {
    const { w, p } = withProfile();
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(10);
    const restored = merge(blank(), back.workspace);
    expect(restored.examProfiles).toEqual([p]);
    expect(restored.examProfiles?.[0].parts[0].points).toEqual({ unknown: true });
  });

  it("keeps older envelopes for workspaces without profiles and refuses profiles in them", async () => {
    const plain = await readBackup((await exportBackup(blank(), noMedia)).blob);
    expect(plain.version).toBeLessThan(10);
    expect(plain.workspace.examProfiles).toBeUndefined();
    const { w } = withProfile();
    for (const version of [2, 8, 9]) {
      const zip = await buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace: w })], { type: "application/json" }) }]);
      await expect(readBackup(zip)).rejects.toThrow(new RegExp(`not a valid Lumen v${version} backup`));
    }
  });

  it("refuses a restore whose profiles overlap existing ones, including a second EMT copy", () => {
    const { w } = withProfile();
    expect(() => merge(w, { ...blank(), examProfiles: w.examProfiles })).toThrow(/Exam profiles overlap/);
    const a = saveExamProfile(blank(), { ...emtPreset(), id: "exam-profile-emt-a" }, T0);
    const b = saveExamProfile(blank(), { ...emtPreset(), id: "exam-profile-emt-b" }, T0);
    expect(() => merge(a, b)).toThrow(/Exam profiles overlap/);
  });

  it("restores the tab's chosen profile only when it still exists", () => {
    const { w } = withProfile();
    const read = (target: string, ws = w) => readQuizHubSetup(ws, { getItem: () => JSON.stringify({ version: 1, target }) }).target;
    expect(read("emt")).toBe("emt");
    expect(read("exam-profile-final")).toBe("exam-profile-final");
    expect(read("exam-profile-final", blank())).toBe("course");
    expect(read("exam-profile-emt-nremt")).toBe("course");
  });
});
