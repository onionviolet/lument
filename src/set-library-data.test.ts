import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type SetData } from "./model";
import { copySet, filterSets, searchWorkspace } from "./set-library-data";

function set(title: string, patch: Partial<SetData> = {}, term = "term"): SetData {
  const s = newSet(title);
  return { ...s, cards: [{ ...newCard(), term, definition: "meaning" }], ...patch };
}

describe("set library data", () => {
  const w = {
    ...blank(),
    sets: [
      set("Bravo", { updated: 2, favorite: true }),
      set("Alpha", { updated: 3, folderId: "f1" }, "aspirin"),
      set("Charlie", { updated: 1, archived: true }),
    ],
  };

  it("filters by scope and sorts", () => {
    expect(filterSets(w, "all", "", "recent").map((s) => s.title)).toEqual(["Alpha", "Bravo"]);
    expect(filterSets(w, "all", "", "title").map((s) => s.title)).toEqual(["Alpha", "Bravo"]);
    expect(filterSets(w, "favorite", "", "recent").map((s) => s.title)).toEqual(["Bravo"]);
    expect(filterSets(w, "archived", "", "recent").map((s) => s.title)).toEqual(["Charlie"]);
    expect(filterSets(w, "f1", "", "recent").map((s) => s.title)).toEqual(["Alpha"]);
  });

  it("filters by card text, ignoring case", () => {
    expect(filterSets(w, "all", "ASPIRIN", "recent").map((s) => s.title)).toEqual(["Alpha"]);
  });

  it("searches sets including archived ones", () => {
    expect(searchWorkspace(w, "charlie").sets.map((s) => s.title)).toEqual(["Charlie"]);
    expect(searchWorkspace(w, "nothing here").sets).toEqual([]);
  });

  it("copies with fresh IDs and restarted revisions", () => {
    const original = { ...w.sets[0], demo: true, cards: [{ ...w.sets[0].cards[0], revision: 4 }] };
    const copy = copySet(original, 99);
    expect(copy.id).not.toBe(original.id);
    expect(copy.title).toBe("Bravo (copy)");
    expect(copy.cards[0].id).not.toBe(original.cards[0].id);
    expect(copy.cards[0].revision).toBe(1);
    expect(copy.updated).toBe(99);
    expect(copy.demo).toBe(false);
  });
});
