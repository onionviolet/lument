import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { courseIndex } from "./course-index";
import { courseResources } from "./course-workspace";
import {
  fileCollections, suggestCourse, unfileCollection, validateCollectionFilings,
} from "./collection-filing";
import { collectionGroups } from "./collection-groups";
import { blank, type Workspace } from "./model";
import { matchingPractice } from "./quiz-practice";
import { takeBack } from "./saving";
import { merge } from "./storage";
import { buildZip } from "./zip";

const noMedia = async () => undefined;
const q = (id: string) => ({ id, source: { id: "s-" + id, revision: "r", title: "Pamphlet", excerpt: "x" } }) as any;
const col = (id: string, title: string) => ({ id, title, items: [q(id + "q")], updated: 1 }) as any;
const course = (id: string, title: string, extra: object = {}) => ({ id, title, subject: "F", description: "", objectives: [], ...extra }) as any;

function ws(): Workspace {
  return { ...blank(), courses: [course("c1", "Synthetic course"), course("c2", "Other course")], questionCollections: [col("a", "EMT · Airway"), col("b", "EMT · Burns")] };
}
const manifest = (version: number, workspace: Workspace) =>
  buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version, exported: "x", media: [], missing: [], workspace })], { type: "application/json" }) }]);

describe("collection filing", () => {
  it("changes nothing until applied, then sets ids and undoes to a deep-equal workspace", () => {
    const w = ws(), copy = structuredClone(w);
    expect(courseResources(w, w.courses[0]).collections).toEqual([]);
    const filed = fileCollections(w, ["a", "b"], "c1");
    expect(w).toEqual(copy);
    expect(filed.courses[0].questionCollectionIds).toEqual(["a", "b"]);
    const later = { ...filed, folders: [{ id: "f", title: "Later" }] }, back = takeBack(w, filed, later)!;
    expect(back).toEqual({ ...copy, folders: later.folders });
    expect("questionCollectionIds" in back.courses[0]).toBe(false);
  });

  it("undo restores a prior non-empty list exactly", () => {
    const one = fileCollections(ws(), ["a"], "c1");
    const two = fileCollections(one, ["b"], "c1");
    expect(takeBack(one, two, { ...two, folders: [...two.folders] })).toEqual(one);
  });

  it("un-files only the explicit link", () => {
    const filed = fileCollections(ws(), ["a", "b"], "c1");
    const out = unfileCollection(filed, "a");
    expect(out.courses[0].questionCollectionIds).toEqual(["b"]);
    expect("questionCollectionIds" in unfileCollection(out, "b").courses[0]).toBe(false);
    expect(out.questionCollections).toEqual(filed.questionCollections);
  });

  it("keeps a collection in at most one course", () => {
    const moved = fileCollections(fileCollections(ws(), ["a"], "c1"), ["a"], "c2");
    expect(moved.courses[0].questionCollectionIds).toBeUndefined();
    expect(moved.courses[1].questionCollectionIds).toEqual(["a"]);
    expect(() => validateCollectionFilings(moved)).not.toThrow();
    const bad = { ...moved, courses: [{ ...moved.courses[0], questionCollectionIds: ["a"] }, moved.courses[1]] };
    expect(() => validateCollectionFilings(bad)).toThrow();
    expect(() => validateCollectionFilings({ courses: [course("c1", "x", { questionCollectionIds: ["a", "a"] })] })).toThrow();
  });

  it("shows filed collections in the course, its index, groups and course practice", () => {
    const w = fileCollections(ws(), ["a"], "c1");
    expect(courseResources(w, w.courses[0]).collections.map((c) => c.id)).toEqual(["a"]);
    expect(courseIndex(w).ofCollection.get("a")?.id).toBe("c1");
    expect(courseIndex(w).ofCollection.has("b")).toBe(false);
    expect(collectionGroups(w)[0]).toMatchObject({ kind: "course", courseId: "c1" });
    const available = w.questionCollections!.flatMap((c) => c.items.map((item) => ({ q: item, collectionId: c.id, collection: c.title }))) as any;
    expect(matchingPractice(w, { courseId: "c1" }, available).map((p: any) => p.collectionId)).toEqual(["a"]);
    expect(matchingPractice(w, { courseId: "c2" }, available)).toEqual([]);
  });

  it("explicit filing wins over a derived match, and deleted ids are ignored", () => {
    const base = ws();
    base.courses[1] = course("c2", "Other course", { objectives: [{ id: "o", title: "o", sourceId: "s-aq", setId: "", introduced: false, studied: false, activity: {} }] });
    expect(courseIndex(base).ofCollection.get("a")?.id).toBe("c2");
    const w = fileCollections(base, ["a", "gone"], "c1");
    expect(courseIndex(w).ofCollection.get("a")?.id).toBe("c1");
    expect(courseResources(w, w.courses[0]).collections.map((c) => c.id)).toEqual(["a"]);
  });

  it("suggests a course by label, either way, case-insensitively", () => {
    const cs = ws().courses;
    expect(suggestCourse("synthetic", cs)?.id).toBe("c1");
    expect(suggestCourse("My OTHER COURSE notes", cs)?.id).toBe("c2");
    expect(suggestCourse("EMT", cs)).toBeUndefined();
    expect(suggestCourse("Other", cs)).toBeUndefined();
  });
});

// Backups validate every collection, so these use courses with no stored collections (a filed id of a deleted collection is tolerated).
const bws = (): Workspace => ({ ...blank(), courses: [course("c1", "Synthetic course"), course("c2", "Other course")] });

describe("collection filing in backups", () => {
  it("exports filed ids at envelope 10 and restores them", async () => {
    const w = fileCollections(bws(), ["a"], "c1");
    const back = await readBackup((await exportBackup(w, noMedia)).blob);
    expect(back.version).toBe(10);
    expect(merge(blank(), back.workspace).courses.find((c) => c.id === "c1")?.questionCollectionIds).toEqual(["a"]);
  });

  it("refuses filed ids under envelopes below 10 and rejects duplicates", async () => {
    const w = fileCollections(bws(), ["a"], "c1");
    for (const version of [2, 8, 9]) await expect(readBackup(await manifest(version, w))).rejects.toThrow(/not a valid Lumen/);
    const dup = { ...w, courses: [w.courses[0], { ...w.courses[1], questionCollectionIds: ["a"] }] };
    await expect(readBackup(await manifest(10, dup))).rejects.toThrow(/not a valid Lumen v10/);
  });

  it("keeps the older envelope with no filings, and old backups restore unchanged", async () => {
    const plain = bws();
    expect((await readBackup((await exportBackup(plain, noMedia)).blob)).version).toBeLessThan(10);
    const cleared = unfileCollection(fileCollections(plain, ["a"], "c1"), "a");
    expect((await readBackup((await exportBackup(cleared, noMedia)).blob)).version).toBeLessThan(10);
    await expect(readBackup(await manifest(9, plain))).resolves.toMatchObject({ version: 9 });
  });

  it("refuses a merge that would file one collection into two courses", () => {
    const here = fileCollections(ws(), ["a"], "c1");
    const there: Workspace = { ...blank(), courses: [course("c3", "Third course", { questionCollectionIds: ["a"] })] };
    expect(() => merge(here, there)).toThrow();
  });
});
