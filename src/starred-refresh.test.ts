import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { editCard } from "./card-demand";
import { createSession } from "./engine";
import { blank, defaults, type Card, type Workspace } from "./model";
import { addStarredSet, lessonMeanings, refreshStarredSet } from "./starred-cards";

const title = "Starred · L03 station";
const old = "yù dìng · to order food", fixed = "yù dìng · to book in advance";
const other = { term: "出发", definition: "chū fā · to set out" };
const start = (name = title): Workspace =>
  ({ ...blank(), sets: addStarredSet([], name, [{ term: "预订", definition: old }, other]).sets });
const define = (term: string) => term === "预订" ? fixed : term === "出发" ? other.definition : undefined;
const cards = (w: Workspace, name = title) => w.sets.find(set => set.title === name)!.cards;
const withCard = (w: Workspace, change: (card: Card) => Card[]): Workspace => ({
  ...w, sets: w.sets.map(set => ({ ...set, cards: set.cards.flatMap(card => card.term === "预订" ? change(card) : [card]) })),
});
// A card saved before the reader recorded what it wrote.
const older = ({ readerDefinition: _, ...card }: Card): Card[] => [card];

describe("a corrected lesson meaning", () => {
  it("replaces the reader's own definition and keeps the card and its review record", () => {
    const before = start();
    const card = cards(before)[0];
    const reviews = [{ cardId: card.id, revision: 1, streak: 2, interval: 3, due: 9, correct: 2, wrong: 0 }];
    const after = refreshStarredSet({ ...before, reviews } as Workspace, title, define);
    expect(cards(after)[0]).toMatchObject({ id: card.id, revision: 1, definition: fixed });
    expect(after.reviews).toEqual(reviews);
    expect(refreshStarredSet(after, title, define)).toBe(after);
  });

  it("never overwrites a definition edited by hand", () => {
    const mine = withCard(start(), card => [editCard(card, { definition: "my own wording" })]);
    expect(refreshStarredSet(mine, title, define)).toBe(mine);
    const restored = withCard(start(), card => [{ ...card, definition: "edited without a revision bump" }]);
    expect(refreshStarredSet(restored, title, define)).toBe(restored);
  });

  it("updates an older card only when nothing suggests it was touched", () => {
    const untouched = withCard(start(), older);
    expect(cards(refreshStarredSet(untouched, title, define))[0].definition).toBe(fixed);
    for (const change of [
      (card: Card) => older(editCard(card, { definition: "mine" })),
      // Edited and then put back still counts as edited: the revision moved.
      (card: Card) => older(editCard(editCard(card, { definition: "mine" }), { definition: old })),
      (card: Card) => older({ ...card, tags: "starred in reader hard" }),
      // Duplicate restarts a copy at revision 1, so two cards for a term are ambiguous.
      (card: Card) => [...older(card), ...older({ ...card, id: "copy" })],
    ]) {
      const w = withCard(start(), change);
      expect(refreshStarredSet(w, title, define)).toBe(w);
    }
  });

  it("only changes the lesson's own set and leaves words without a lesson meaning alone", () => {
    const two = { ...blank(), sets: [...start().sets, ...start("Starred · L04 market").sets] };
    const after = refreshStarredSet(two, title, define);
    expect(cards(after)[0].definition).toBe(fixed);
    expect(cards(after, "Starred · L04 market")[0].definition).toBe(old);
    expect(refreshStarredSet(two, title, () => undefined)).toBe(two);
  });

  it("corrects an unfinished session everywhere the old meaning was still to be shown", () => {
    const base = start();
    const session = createSession(base, [base.sets[0].id], "Write", { ...defaults, direction: "term" });
    const after = refreshStarredSet({ ...base, sessions: [session] }, title, define).sessions[0];
    const question = after.questions.find(q => q.card.term === "预订")!;
    expect(question).toMatchObject({ expected: fixed, card: { definition: fixed } });
    expect(JSON.stringify(after.questions)).not.toContain("to order food");

    const choice = { ...session, questions: session.questions.map(q => ({ ...q, choices: [old, other.definition] })) };
    const chosen = refreshStarredSet({ ...base, sessions: [choice] }, title, define).sessions[0];
    for (const q of chosen.questions) expect(q.choices).toEqual([fixed, other.definition]);
  });

  it("keeps an answered question as it was shown and leaves finished sessions alone", () => {
    const base = start();
    const session = createSession(base, [base.sets[0].id], "Write", { ...defaults, direction: "term" });
    const answered = session.questions.find(q => q.card.term === "预订")!;
    const open = { ...session, responses: { [answered.id]: "to order food" } };
    const done = { ...session, id: "done", done: true };
    const after = refreshStarredSet({ ...base, sessions: [open, done] }, title, define).sessions;
    const kept = after[0].questions.find(q => q.id === answered.id)!;
    expect(kept).toMatchObject({ expected: old, card: { definition: fixed } });
    expect(after[1]).toBe(done);
  });

  it("survives a backup and reopen", async () => {
    const saved = refreshStarredSet(start(), title, define);
    const { blob } = await exportBackup(saved, async () => undefined);
    const copy = (await readBackup(blob)).workspace;
    expect(cards(copy)[0]).toMatchObject({ definition: fixed, readerDefinition: fixed });
    expect(refreshStarredSet(copy, title, () => "newer")).not.toBe(copy);
  });

  it("takes meanings from the lesson only", () => {
    const text = "{{预订|yù dìng|to book in advance}}";
    const meaning = lessonMeanings([text]);
    expect(meaning("预订")).toBe(fixed);
    expect(meaning("出发")).toBeUndefined();
    const help = new Map([["预订", { reading: "", meaning: "reserve", examples: [] }]]);
    expect(lessonMeanings([text], help)("预订")).toBe("yù dìng · reserve");
  });

  it("gives no meaning where the files sharing a set disagree, so switching tabs changes nothing", () => {
    const passage = "{{预订|yù dìng|to book in advance}}", practice = "{{预订|yù dìng|to order food}}";
    expect(lessonMeanings([passage, practice])("预订")).toBeUndefined();
    expect(lessonMeanings([practice, passage])("预订")).toBeUndefined();
    expect(lessonMeanings([passage, passage, "预订"])("预订")).toBe(fixed);
    // The word list settles it for every file that reads it.
    const help = new Map([["预订", { reading: "yù dìng", meaning: "to book in advance", examples: [] }]]);
    expect(lessonMeanings([practice, passage], help)("预订")).toBe(fixed);
  });
});
