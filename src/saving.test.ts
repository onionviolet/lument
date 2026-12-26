import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type Note, type Workspace } from "./model";
import { fence, places, takeBack } from "./saving";

const note = (id: string, body = id): Note => ({ id, title: id, body, links: [], updated: 1 }) as unknown as Note;
const set = (id: string, title = id) => ({ ...newSet(title), id, cards: [{ ...newCard(), id: id + "-c1" }, { ...newCard(), id: id + "-c2" }] });
const start = (): Workspace => ({ ...blank(), sets: [set("a"), set("b")], notes: [note("n1"), note("n2")], folders: ["f1", "f2", "f3"].map((id) => ({ id, title: id })) as unknown as Workspace["folders"] });
const ids = (x: { id: string }[] | undefined) => x?.map((y) => y.id);
const saved = (r: ReturnType<typeof fence>) => { if ("refused" in r) throw new Error("refused: " + r.refused); return r.value; };

describe("a whole library handed over by an older screen", () => {
  it("is taken as it is when nothing was saved since", () => {
    const w = start(), next = { ...w, notes: [] };
    expect(saved(fence(w, next, w))).toBe(next);
  });
  it("keeps what was added meanwhile, after the screen's own order", () => {
    const w = start(), next = { ...w, notes: [w.notes[1], w.notes[0], note("mine")] }, now = { ...w, notes: [...w.notes, note("theirs")] };
    expect(ids(saved(fence(w, next, now)).notes)).toEqual(["n2", "n1", "mine", "theirs"]);
  });
  it("keeps another record's change, and a setting changed meanwhile", () => {
    const w = start(), next = { ...w, sets: [set("a", "Mine"), w.sets[1]], preferences: { ...w.preferences, goal: 7 } };
    const now = { ...w, sets: [w.sets[0], set("b", "Theirs")], preferences: { ...w.preferences, theme: "dark" as const } }, got = saved(fence(w, next, now));
    expect(got.sets.map((s) => s.title)).toEqual(["Mine", "Theirs"]);
    expect(got.preferences).toMatchObject({ goal: 7, theme: "dark" });
  });
  it.each([
    ["the same record changed on both sides", (w: Workspace) => ({ ...w, notes: [note("n1", "mine"), w.notes[1]] }), (w: Workspace) => ({ ...w, notes: [note("n1", "theirs"), w.notes[1]] })],
    ["a record deleted here and changed there", (w: Workspace) => ({ ...w, notes: [w.notes[1]] }), (w: Workspace) => ({ ...w, notes: [note("n1", "theirs"), w.notes[1]] })],
    ["a record changed here and deleted there", (w: Workspace) => ({ ...w, notes: [note("n1", "mine"), w.notes[1]] }), (w: Workspace) => ({ ...w, notes: [w.notes[1]] })],
    ["two different records added under one ID", (w: Workspace) => ({ ...w, notes: [...w.notes, note("x", "mine")] }), (w: Workspace) => ({ ...w, notes: [...w.notes, note("x", "theirs")] })],
    ["two different new orders", (w: Workspace) => ({ ...w, folders: [2, 0, 1].map((i) => w.folders[i]) }), (w: Workspace) => ({ ...w, folders: [1, 0, 2].map((i) => w.folders[i]) })],
    ["the same setting changed twice", (w: Workspace) => ({ ...w, preferences: { ...w.preferences, goal: 7 } }), (w: Workspace) => ({ ...w, preferences: { ...w.preferences, goal: 8 } })],
    ["a record deleted here that something new uses", (w: Workspace) => ({ ...w, sets: [w.sets[1]] }), (w: Workspace) => ({ ...w, notes: [...w.notes, note("x", "see #set=a")] })],
    ["a new record that uses something deleted there", (w: Workspace) => ({ ...w, notes: [...w.notes, note("x", "see #set=a")] }), (w: Workspace) => ({ ...w, sets: [w.sets[1]] })],
  ])("is refused for %s, and says which", (_, mine, theirs) => {
    const w = start(), r = fence(w, mine(w), theirs(w));
    expect(r).toHaveProperty("refused");
  });
  it("names the record in the refusal", () => {
    const w = start(), r = fence(w, { ...w, sets: [set("a", "Mine"), w.sets[1]] }, { ...w, sets: [set("a", "Biology"), w.sets[1]] });
    expect(r).toMatchObject({ refused: expect.stringContaining("Biology") });
  });
  it("refuses a card or question that both sides brought in, because a backup couldn't be restored", () => {
    const w = start(), twin = (id: string) => ({ ...set(id), cards: [{ ...newCard(), id: "same" }] }), draft = (id: string) => ({ id, collectionId: id, updated: 1, body: JSON.stringify({ items: [{ id: "q" }] }) });
    expect(fence(w, { ...w, sets: [...w.sets, twin("x")] }, { ...w, sets: [...w.sets, twin("y")] })).toHaveProperty("refused");
    expect(fence(w, { ...w, questionDrafts: [draft("x")] }, { ...w, questionDrafts: [draft("y")] })).toHaveProperty("refused");
  });
  it("doesn't mind a set that only moved to Recently deleted", () => {
    const w = start(), now = { ...w, sets: [w.sets[1]], trash: [{ id: "a", kind: "set" as const, item: w.sets[0], deletedAt: 1 }] };
    expect(saved(fence(w, { ...w, sets: [...w.sets, set("c")] }, now)).trash).toHaveLength(1);
  });
  it("accepts the same change made on both sides", () => {
    const w = start(), next = { ...w, notes: [w.notes[1]] }, now = { ...w, notes: [w.notes[1]], sets: [...w.sets, set("c")] };
    expect(ids(saved(fence(w, next, now)).notes)).toEqual(["n2"]);
  });
  it("treats a list with a repeated ID as one thing, so nothing in it is dropped", () => {
    const w = { ...start(), notes: [note("n1"), note("n1", "twin")] }, now = { ...w, sets: [...w.sets, set("c")] };
    expect(saved(fence(w, { ...w, sets: [set("a", "Mine"), w.sets[1]] }, now)).notes).toBe(w.notes);
    expect(fence(w, { ...w, notes: [...w.notes, note("x")] }, { ...w, notes: [...w.notes, note("y")] })).toHaveProperty("refused");
  });
  it("still works on a very large library", () => {
    const w = { ...start(), notes: Array.from({ length: 50_000 }, (_, i) => note("k" + i)) }, now = { ...w, notes: [...w.notes, note("theirs")] }, at = performance.now();
    expect(saved(fence(w, { ...w, notes: [...w.notes, note("mine")] }, now)).notes).toHaveLength(50_002);
    expect(performance.now() - at).toBeLessThan(1000);
  });
});

describe("Undo", () => {
  it("takes back its own change and leaves later work alone", () => {
    const before = start(), after = { ...before, sets: [set("a", "Edited"), before.sets[1]] }, now = { ...after, notes: [...after.notes, note("later")] }, back = takeBack(before, after, now)!;
    expect(back.sets).toEqual(before.sets); expect(ids(back.notes)).toEqual(["n1", "n2", "later"]);
  });
  it("is exact when nothing was saved since", () => { const before = start(), after = { ...before, notes: [] }; expect(takeBack(before, after, after)).toBe(before); });
  it("puts a deleted item back where it was", () => {
    const before = start(), after = { ...before, notes: [before.notes[1]] }, now = { ...after, notes: [...after.notes, note("later")] };
    expect(ids(takeBack(before, after, now)!.notes)).toEqual(["n1", "n2", "later"]);
  });
  it("puts back an order, with later items after it", () => {
    const before = start(), after = { ...before, notes: [before.notes[1], before.notes[0]] }, now = { ...after, notes: [...after.notes, note("later")] };
    expect(ids(takeBack(before, after, now)!.notes)).toEqual(["n1", "n2", "later"]);
  });
  it("leaves no empty list behind where there was none", () => {
    const before = start(), after = { ...before, trash: [{ id: "n1", kind: "note" as const, item: before.notes[0], deletedAt: 1 }], notes: [before.notes[1]] };
    expect("trash" in takeBack(before, after, { ...after, sets: [...after.sets, set("c")] })!).toBe(false);
  });
  it("does nothing when the same thing changed since, even if other parts of it didn't", () => {
    const before = start(), after = { ...before, sets: [set("a", "Edited"), before.sets[1]] }, now = { ...after, sets: [{ ...after.sets[0], description: "later" }, after.sets[1]] };
    expect(takeBack(before, after, now)).toBeUndefined();
  });
  it("does nothing when something newer uses what it would remove", () => {
    const before = start(), after = { ...before, sets: [...before.sets, set("new")] }, now = { ...after, notes: [...after.notes, note("later", "[x](#set=new)")] };
    expect(takeBack(before, after, now)).toBeUndefined();
    expect(takeBack(before, after, { ...after, notes: [...after.notes, note("later", "#set=newer")] })).toBeDefined();
  });
});

describe("quick edits that may share one Undo", () => {
  const w = start(), type = (from: Workspace, card: number, term: string): Workspace => ({ ...from, sets: [{ ...from.sets[0], updated: Math.random(), cards: from.sets[0].cards.map((c, i) => (i === card ? { ...c, term } : c)) }, from.sets[1]] });
  it("are the ones that touch the same card", () => {
    const a = type(w, 0, "x"), b = type(a, 0, "xy"), c = type(b, 1, "z");
    expect(places(w, a)).toBe(places(a, b)); expect(places(b, c)).not.toBe(places(a, b));
  });
  it("aren't a title and a theme", () => {
    const a = { ...w, sets: [{ ...w.sets[0], title: "x" }, w.sets[1]] }, b = { ...a, preferences: { ...a.preferences, theme: "dark" as const } };
    expect(places(w, a)).not.toBe(places(a, b));
  });
});
