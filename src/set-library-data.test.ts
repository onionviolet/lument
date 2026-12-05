import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type SetData } from "./model";
import type { ChoiceItem, QuestionCollection } from "./assessment";
import type { StudyGuide } from "./guide";
import { SEARCH_GROUP_CAP, copySet, filterSets, searchWorkspace } from "./set-library-data";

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

  describe("question and guide matches", () => {
    const item = (id: string, prompt: string) => ({ id, prompt }) as ChoiceItem;
    const collection = (id: string, title: string, items: ChoiceItem[]): QuestionCollection => ({ id, title, items, updated: 1 });
    const guide = (id: string, title: string, prompts: [string, string][], extra: Partial<StudyGuide> = {}): StudyGuide =>
      ({
        id, title, revisions: [
          { id: "old", imported: 1, sheet: { questions: [{ id: "q0", prompt: "retired zebra prompt" }] } },
          { id: "new", imported: 2, sheet: { questions: prompts.map(([qid, prompt]) => ({ id: qid, prompt })) } },
        ],
        current: "new", created: 1, updated: 2, ...extra,
      }) as unknown as StudyGuide;
    const base = {
      ...w,
      questionCollections: [
        collection("c1", "Cardiology", [item("i1", "Which drug slows the heart rate?"), item("i2", "Name the <b>valve</b> between chambers.")]),
        collection("c2", "Renal", [item("i3", "Where is sodium reabsorbed?")]),
      ],
      guides: [guide("g1", "Midterm review", [["q1", "Factor $x^2 - 4$ completely."], ["q2", "Solve for y."]], { courseId: "k1" })],
    };

    it("finds question stems and names the collection and item", () => {
      const m = searchWorkspace(base, "HEART RATE").questions;
      expect(m.map((x) => [x.collection.id, x.itemId])).toEqual([["c1", "i1"]]);
      expect(m[0].snippet).toContain("heart rate");
      expect(searchWorkspace(base, "valve").questions[0].snippet).toBe("Name the valve between chambers.");
    });

    it("finds a guide by title and blocks by current revision text only", () => {
      const titleHit = searchWorkspace(base, "midterm").guides;
      expect(titleHit).toHaveLength(1);
      expect(titleHit[0].blockId).toBeUndefined();
      const block = searchWorkspace(base, "factor").guides;
      expect(block.map((x) => [x.guide.id, x.blockId])).toEqual([["g1", "q1"]]);
      expect(searchWorkspace(base, "zebra").guides).toEqual([]);
    });

    it("returns nothing for a query with no question or guide hit", () => {
      const m = searchWorkspace(base, "no such phrase");
      expect(m.questions).toEqual([]);
      expect(m.guides).toEqual([]);
      expect(m.more).toEqual({ questions: 0, guides: 0 });
    });

    it("handles a workspace with neither collections nor guides", () => {
      const m = searchWorkspace({ ...w, questionCollections: undefined, guides: undefined }, "term");
      expect(m.questions).toEqual([]);
      expect(m.guides).toEqual([]);
    });

    it("caps each group and counts the rest", () => {
      const many = Array.from({ length: SEARCH_GROUP_CAP + 7 }, (_, n) => item("i" + n, "common stem " + n));
      const m = searchWorkspace({ ...base, questionCollections: [collection("big", "Big", many)] }, "common stem");
      expect(m.questions).toHaveLength(SEARCH_GROUP_CAP);
      expect(m.more.questions).toBe(7);
    });
  });
});
