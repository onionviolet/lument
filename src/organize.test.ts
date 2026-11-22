import { describe, expect, it } from "vitest";
import { groupSets, manualOrder, placeSets } from "./SetLibrary";
import { explicitlyInCourse, groupNotes } from "./NoteLibrary";
import { newSet, type Course, type Folder, type Note } from "./model";
import { dateGroup } from "./organize";

const day = 86400000;
const now = Date.UTC(2026, 10, 9);
const folders: Folder[] = [
  { id: "f1", title: "CHIN 3101" },
  { id: "f2", title: "Old", archived: true },
];
const set = (title: string, patch: object = {}) => ({ ...newSet(title), updated: now, ...patch });

describe("set sections", () => {
  it("groups by live folder, then unfiled, then samples", () => {
    const sets = [
      set("Unit 3", { folderId: "f1" }),
      set("Loose"),
      set("In archived folder", { folderId: "f2" }),
      set("Demo", { demo: true }),
    ];
    expect(groupSets(sets, folders, "folder").map((g) => [g.title, g.sets.map((s) => s.title)])).toEqual([
      ["CHIN 3101", ["Unit 3"]],
      ["Not in a folder", ["Loose", "In archived folder"]],
      ["Samples", ["Demo"]],
    ]);
    expect(groupSets(sets, folders, "folder")[0].drop).toBe("folder:f1");
  });
  it("groups by date and can show one list", () => {
    const sets = [set("New"), set("Old", { updated: now - 40 * day })];
    expect(groupSets(sets, [], "date", now).map((g) => g.title)).toEqual(["This week", "Earlier"]);
    expect(groupSets(sets, [], "none")).toHaveLength(1);
    expect(dateGroup(now - 10 * day, now)).toBe("This month");
  });
});

describe("note sections", () => {
  const pol: Course = { id: "pol", title: "POL 1005", subject: "", description: "", objectives: [{ id: "o", title: "", sourceId: "src" } as never] };
  const chin: Course = { id: "chin", title: "CHIN 3101", subject: "", description: "", objectives: [] };
  const note = (title: string, body: string, patch: Partial<Note> = {}): Note => ({
    id: title, title, body, created: now, updated: now, authorship: "learner", reviewed: true, ...patch,
  });
  const both = note("Both", "[Course: POL](#course=pol)\n[Course: CHIN](#course=chin)");
  const derived = note("Derived", "text", { sourceId: "src" });
  const inbox = note("Loose", "text");
  const draft = note("Draft", "text", { authorship: "AI draft", reviewed: false });

  it("puts a note in every course it belongs to, and the rest in Inbox", () => {
    const groups = groupNotes([both, derived, inbox, draft], [pol, chin], "course");
    expect(groups.map((g) => [g.title, g.notes.map((n) => n.title)])).toEqual([
      ["POL 1005", ["Both", "Derived"]],
      ["CHIN 3101", ["Both"]],
      ["Inbox · no course", ["Loose", "Draft"]],
    ]);
  });
  it("tells explicit links from source-derived membership", () => {
    expect(explicitlyInCourse(both, pol)).toBe(true);
    expect(explicitlyInCourse(derived, pol)).toBe(false);
  });
  it("groups by type", () => {
    expect(groupNotes([inbox, draft], [], "type").map((g) => g.title)).toEqual(["Your notes", "AI drafts to review"]);
  });
});

describe("your own set order", () => {
  const make = (title: string, updated: number, folderId?: string) => ({ ...newSet(title), updated, folderId });
  it("ranks placed sets first, then the rest newest first", () => {
    const a = { ...make("A", 1), order: 1 },
      b = { ...make("B", 2), order: 0 },
      c = make("C", 5),
      d = make("D", 9);
    expect([a, b, c, d].sort(manualOrder).map((s) => s.title)).toEqual(["B", "A", "D", "C"]);
  });
  it("places sets before or after a target, adopting its folder, and keeps untouched sets", () => {
    const a = make("A", 4, "f1"),
      b = make("B", 3, "f1"),
      c = make("C", 2),
      d = make("D", 1);
    const after = placeSets([a, b, c, d], [d.id, a.id], b.id, "after");
    expect([...after].sort(manualOrder).map((s) => s.title)).toEqual(["B", "A", "D", "C"]);
    expect(after.find((s) => s.title === "D")!.folderId).toBe("f1");
    const again = placeSets(after, [c.id], b.id, "before");
    expect([...again].sort(manualOrder).map((s) => s.title)).toEqual(["C", "B", "A", "D"]);
    expect(again.find((s) => s.title === "C")!.folderId).toBe("f1");
    // Dropping onto a set that is itself being moved does nothing.
    expect(placeSets(again, [b.id], b.id, "after")).toBe(again);
  });
});
