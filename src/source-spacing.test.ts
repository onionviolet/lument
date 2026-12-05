import { describe, expect, it } from "vitest";
import { createSession, spreadBySource } from "./engine";
import { blank, defaults, newCard, newSet, type Card } from "./model";

const card = (id: string, sourceId?: string, noteId?: string): Card => ({ ...newCard(), id, term: "SYNTHETIC " + id, definition: "d" + id, sourceId, noteId });
const ids = (cards: Card[]) => cards.map((c) => c.id);

describe("same-source spacing in review", () => {
  it("keeps cards from one source apart when another card can go between", () => {
    expect(ids(spreadBySource([card("a1", "A"), card("a2", "A"), card("b1", "B"), card("b2", "B")]))).toEqual(["a1", "b1", "a2", "b2"]);
    expect(ids(spreadBySource([card("a1", "A"), card("a2", "A"), card("x"), card("n1", undefined, "N")]))).toEqual(["a1", "x", "a2", "n1"]);
  });
  it("keeps order when nothing needs spacing, and gives up gracefully when one source dominates", () => {
    expect(ids(spreadBySource([card("a1", "A"), card("b1", "B"), card("x"), card("y")]))).toEqual(["a1", "b1", "x", "y"]);
    expect(ids(spreadBySource([card("a1", "A"), card("a2", "A"), card("a3", "A"), card("b1", "B")]))).toEqual(["a1", "b1", "a2", "a3"]);
  });
  it("applies to Learn sessions without changing which cards are chosen; Write keeps set order", () => {
    const w = blank();
    const set = { ...newSet("SYNTHETIC"), cards: [card("a1", "A"), card("a2", "A"), card("a3", "A"), card("b1", "B"), card("b2", "B"), card("c1", "C")] };
    w.sets = [set];
    const learn = createSession(w, [set.id], "Learn", { ...defaults, count: 4 });
    expect(learn.questions.map((q) => q.card.id).sort()).toEqual(["a1", "a2", "a3", "b1"]);
    expect(learn.questions.map((q) => q.card.id)).toEqual(["a1", "b1", "a2", "a3"]);
    const write = createSession(w, [set.id], "Write", { ...defaults, count: 4 });
    expect(write.questions.map((q) => q.card.id)).toEqual(["a1", "a2", "a3", "b1"]);
  });
});
