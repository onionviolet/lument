import { describe, expect, it } from "vitest";
import { blank, newSet, type Note, type Workspace } from "./model";
import { daysLeft, expireTrash, purgeTrash, restoreTrash, trashNotes, trashSets, TRASH_DAYS } from "./trash";
import { mediaRefs } from "./media";
import { merge, validate } from "./storage";

const DAY = 86400000;
const note = (title: string): Note => ({
  id: crypto.randomUUID(),
  title,
  body: "",
  created: 1,
  updated: 1,
  authorship: "learner",
  reviewed: false,
});
function workspace(): Workspace {
  const w = blank();
  w.folders = [{ id: "f1", title: "Chinese" }];
  w.sets = [{ ...newSet("A"), folderId: "f1" }, newSet("B")];
  w.notes = [note("N1"), note("N2")];
  return w;
}

describe("recently deleted", () => {
  it("moves sets and notes to the shelf and back", () => {
    const w = workspace();
    const [a] = w.sets;
    const [n1] = w.notes;
    let next = trashSets(w, [a.id], 1000);
    next = trashNotes(next, [n1.id], 2000);
    expect(next.sets.map((s) => s.title)).toEqual(["B"]);
    expect(next.notes.map((n) => n.title)).toEqual(["N2"]);
    expect(next.trash!.map((t) => [t.kind, t.id, t.deletedAt])).toEqual([
      ["set", a.id, 1000],
      ["note", n1.id, 2000],
    ]);
    const back = restoreTrash(next, [a.id, n1.id]);
    expect(back.restored).toHaveLength(2);
    expect(back.w.trash).toEqual([]);
    expect(back.w.sets.find((s) => s.id === a.id)).toBe(a);
    expect(back.w.notes.some((n) => n.id === n1.id)).toBe(true);
  });

  it("restores a set outside its folder when the folder is gone", () => {
    const w = workspace();
    const gone = { ...trashSets(w, [w.sets[0].id]), folders: [] };
    expect(restoreTrash(gone, [w.sets[0].id]).w.sets.find((s) => s.title === "A")!.folderId).toBeUndefined();
  });

  it("keeps an entry on the shelf when its ID is already in use", () => {
    const w = workspace();
    const trashed = trashSets(w, [w.sets[1].id]);
    const clash = { ...trashed, sets: [...trashed.sets, w.sets[1]] };
    const result = restoreTrash(clash, [w.sets[1].id]);
    expect(result.restored).toEqual([]);
    expect(result.kept).toHaveLength(1);
    expect(result.w).toBe(clash);
  });

  it("purges by choice and expires after the shelf time", () => {
    const now = Date.now();
    const w = { ...workspace(), notes: [note("old"), note("new")] };
    const [o, n] = w.notes;
    expect(expireTrash(w, now)).toBe(w);
    let x = trashNotes(w, [o.id], now - TRASH_DAYS * DAY);
    x = trashNotes(x, [n.id], now - 2 * DAY);
    expect(daysLeft(x.trash![1], now)).toBe(TRASH_DAYS - 2);
    expect(expireTrash(x, now).trash!.map((t) => t.id)).toEqual([n.id]);
    expect(purgeTrash(x, [n.id]).trash!.map((t) => t.id)).toEqual([o.id]);
  });

  it("counts a deleted set's media as in use", () => {
    const w = workspace();
    const ref = "lumen-blob:" + "a".repeat(64);
    w.sets[0].cards[0].termImage = ref;
    expect([...mediaRefs(trashSets(w, [w.sets[0].id]))]).toContain(ref);
  });

  it("survives a backup round trip and refuses overlapping restores", () => {
    const w = workspace();
    const withTrash = trashSets(w, [w.sets[0].id], 5);
    expect(validate({ format: "lumen-backup", version: 1, workspace: withTrash }).trash).toHaveLength(1);
    // An entry's ID must match its item.
    expect(() =>
      validate({ format: "lumen-backup", version: 1, workspace: { ...withTrash, trash: [{ ...withTrash.trash![0], id: "other" }] } }),
    ).toThrow();
    // A deleted set's card IDs count against live ones.
    const twin = { ...withTrash, sets: [...withTrash.sets, { ...withTrash.trash![0].item, id: "copy" } as typeof w.sets[0]] };
    expect(() => validate({ format: "lumen-backup", version: 1, workspace: twin })).toThrow();
    expect(() => merge(withTrash, withTrash)).toThrow();
    expect(merge(blank(), withTrash).trash).toHaveLength(1);
  });
});
