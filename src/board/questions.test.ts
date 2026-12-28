import { describe, expect, it } from "vitest";
import { statusOf } from "../assessment";
import { blank, type Workspace } from "../model";
import { exportBackup, readBackup } from "../backup";
import { sentenceAt } from "./anchor";
import { changeCards, newBoard, takeBackStep, type Board } from "./model";
import { answer, askedItem, checkedByLearner, collectionOf, hideWords, nameOf, rawExcerpt, round, sourceFor, standing, withQuestions } from "./questions";

const text = "小文八点就到了车站。\n\n火车**九点**{{才|cái|only then, later than expected}}开。";
/** Lumen itself accepts it: a complete backup of it opens again. */
const sound = async (w: Workspace) => expect((await readBackup((await exportBackup(w, async () => undefined)).blob)).workspace.boards).toEqual(w.boards);
const place = { x: 0, y: 0, w: 600, h: 0 };
const start = () => {
  const board = changeCards(newBoard("Trains", "maca"), [{ id: "read", kind: "reading", set: { place, title: "The train", text } }], "maca");
  return { board, w: { ...blank(), boards: [board] } as Workspace };
};
const put = (w: Workspace, board: Board) => withQuestions({ ...w, boards: [board] }, board);
const hidden = () => {
  const { board, w } = start(), card = board.cards[0], s = sentenceAt(text, 2), sentence = text.slice(s.start, s.end);
  const item = hideWords(sourceFor(w, board, card, rawExcerpt(text, sentence)!), sentence, { start: sentence.indexOf("就"), end: sentence.indexOf("就") + 1 });
  const next = changeCards(board, [{ id: "q", kind: "question", set: { place, from: [{ card: "read", quote: "就" }], by: "you", question: { item } } }], "maca");
  return { board, next, w: put(w, next), item };
};

describe("questions made on a board", () => {
  it("hides words without AI, keeps the question in Lumen and grades it there", async () => {
    const { next, w, item } = hidden();
    expect(item.prompt).toBe("小文八点____到了车站。");
    await sound(w);
    expect(w.questionCollections![0]).toMatchObject({ id: collectionOf(next.id), title: "Trains", items: [{ id: item.id }] });
    expect(w.sources[0].revisions[0]).toMatchObject({ id: nameOf(text), text });
    expect(standing(w, item)).toBe("new");
    const wrong = answer(w, next, item, ["才"]);
    expect(wrong.correct).toBe(false);
    expect(standing(wrong.w, item)).toBe("missed");
    expect(round(wrong.w, next).map((c) => c.id)).toEqual(["q"]);
    const right = answer(wrong.w, next, item, [" 就 "]);
    expect(right.correct).toBe(true);
    // The answer was just shown, so this doesn't count as known yet.
    expect(standing(right.w, item)).toBe("helped");
    expect(round(right.w, next)).toEqual([]);
    expect(standing(right.w, item, Date.now() + 86_400_001)).toBe("due");
    await sound(right.w);
  });
  it("counts a right first answer as known", async () => {
    const { next, w, item } = hidden();
    expect(standing(answer(w, next, item, ["就"]).w, item)).toBe("right");
  });
  it("takes the question out again on undo and keeps the answers given", async () => {
    const { board, next, w, item } = hidden(), done = answer(w, next, item, ["就"]).w;
    const undone = put(done, takeBackStep(next, { board: next.id, before: board, after: next, says: "" }, "maca"));
    expect(undone.questionCollections).toEqual([]);
    expect(undone.questionAttempts).toHaveLength(1);
    await sound(undone);
  });
  it("keeps an AI's question out of practice until the learner has checked it", async () => {
    const { board, w } = start(), excerpt = rawExcerpt(text, "火车九点才开。")!;
    expect(text).toContain(excerpt);
    const item = askedItem(sourceFor(w, board, board.cards[0], excerpt), { quote: "火车九点才开。", ask: "Was the train early or late?", options: ["Early", "Late", "On time"], answer: "Late", why: "才 marks later than expected." });
    expect(statusOf(item)).toBe("draft");
    const proposed = changeCards(board, [{ id: "q", kind: "question", set: { place, by: "claude", proposed: true, question: { item } } }], "maca");
    expect(put(w, proposed).questionCollections ?? []).toEqual([]);
    expect(() => answer(w, proposed, item, item.key)).toThrow(/Keep this question first/);
    const kept = changeCards(proposed, [{ id: "q", set: { proposed: undefined, question: { item: checkedByLearner(item) } } }], "maca");
    const after = put(w, kept);
    expect(after.questionCollections![0].items[0].meta).toMatchObject({ status: "reviewed", keyOrigin: "agent" });
    expect(answer(after, kept, item, item.key).correct).toBe(true);
    await sound(after);
  });
  it("brings the passage along on a device that only has the board, even when the card has changed since", async () => {
    const { next } = hidden(), there = put(blank(), next);
    expect(there.sources[0].revisions[0].text).toBe(text);
    const edited = changeCards(next, [{ id: "read", set: { text: "别的话。" } }], "maca"), fresh = put(blank(), edited);
    expect(fresh.sources[0].revisions[0].text).toBe("小文八点就到了车站。");
    await sound(fresh);
  });
  it("does nothing when nothing about the questions changed", async () => {
    const { next, w } = hidden();
    expect(withQuestions(w, next)).toBe(w);
  });
});
