import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "../backup";
import { demo, restoreDestination } from "../demo";
import { blank, type Workspace } from "../model";
import { paletteEntries } from "../palette-entries";
import { changeCards, mergeBoards, newBoard, takeBackStep, validBoard, withInk, type Board, type CardChange } from "./model";
import { withQuestions } from "./questions";
import { sampleBoards } from "./samples";
import { apart, boxOf, packed, pathOf, thin, touches } from "./strokes";
import { boardsInOrder } from "./Tiles";
import { withWords } from "./words";
import { merge } from "../storage";

const stroke = (id: string, on: string, x = 0): CardChange => ({ id, kind: "ink", set: { by: "you", place: { x, y: 0, w: 10, h: 4 }, from: [{ card: on }], ink: { points: [0, 0, 10, 4], color: "red", size: 2.6, at: [0, 0, 0] } } });
const sketch: CardChange = { id: "s", kind: "sketch", set: { by: "you", place: { x: 5, y: 5, w: 1, h: 0 } } };
const drawnOn = (b: Board, id: string) => (withInk(b).ink.get(id) ?? []).map((c) => c.id).sort();

describe("strokes", () => {
  it("keeps the ends and corners of a line and drops what lies between", () => {
    const flat = Array.from({ length: 50 }, (_, i) => [i, 0]).flat(), corner = [...flat, ...Array.from({ length: 50 }, (_, i) => [49, i + 1]).flat()];
    expect(thin(flat)).toEqual([0, 0, 49, 0]); expect(thin(corner)).toEqual([0, 0, 49, 0, 49, 50]); expect(thin([3, 4])).toEqual([3, 4]);
  });
  it("stays within half a point of the hand on a round line", () => {
    const ring = Array.from({ length: 200 }, (_, i) => [100 * Math.cos(i / 32), 100 * Math.sin(i / 32)]).flat(), few = thin(ring);
    expect(few.length).toBeLessThan(ring.length / 4);
    for (let i = 0; i < ring.length; i += 2) expect(touches(few, ring[i], ring[i + 1], 0.51)).toBe(true);
  });
  it("packs a stroke from its own corner, and a dot is still something", () => {
    expect(packed([10, 20, 30, 60])).toEqual({ x: 10, y: 20, w: 20, h: 40, points: [0, 0, 20, 40] });
    expect(packed([7, 7])).toEqual({ x: 7, y: 7, w: 1, h: 0, points: [0, 0] }); expect(pathOf([0, 0])).toBe("M0,0h0.01");
    expect(pathOf([0, 0, 5, 5, 10, 0])).toMatch(/^M0,0C.* 5,5C.* 10,0$/);
  });
  it("tells what the eraser touches", () => {
    expect(touches([0, 0, 100, 0], 50, 6, 7)).toBe(true); expect(touches([0, 0, 100, 0], 50, 9, 7)).toBe(false); expect(touches([0, 0, 100, 0], 112, 0, 7)).toBe(false);
    expect(apart(boxOf([0, 0, 10, 10]), boxOf([13, 14, 20, 20]))).toBe(5); expect(apart(boxOf([0, 0, 10, 10]), boxOf([5, 5, 6, 6]))).toBe(0);
  });
});

describe("ink on a board", () => {
  const start = changeCards(newBoard("B", "mac00001"), [sketch, { id: "n", kind: "note", set: { by: "you", text: "Hi", place: { x: 0, y: 0, w: 200, h: 0 } } }], "mac00001");
  it("keeps every stroke when two computers draw on the same card before they meet", () => {
    const mac = changeCards(changeCards(start, [stroke("a", "n")], "mac00001"), [stroke("b", "s")], "mac00001"), pc = changeCards(start, [stroke("c", "n"), stroke("d", "s")], "pc000001");
    const one = mergeBoards(mac, pc), two = mergeBoards(pc, mac);
    expect(one).toEqual(two); expect(drawnOn(one, "n")).toEqual(["a", "c"]); expect(drawnOn(one, "s")).toEqual(["b", "d"]);
  });
  it("erases on one computer without bringing back or losing what the other drew", () => {
    const both = changeCards(start, [stroke("a", "s")], "mac00001"), mac = changeCards(both, [{ id: "a", set: { gone: true } }], "mac00001"), pc = changeCards(both, [stroke("b", "s", 40)], "pc000001");
    // With its last line erased the sketch isn't drawn, and a line from elsewhere brings it back.
    expect(withInk(mac).cards.map((c) => c.id)).toEqual(["n"]); expect(drawnOn(mergeBoards(mac, pc), "s")).toEqual(["b"]);
  });
  it("takes a new sketch and its first line back in one step, and takes erasing back", () => {
    const before = newBoard("B", "mac00001"), after = changeCards(before, [sketch, stroke("a", "s")], "mac00001"), back = takeBackStep(after, { board: before.id, before, after, says: "Draw" }, "mac00001");
    expect(withInk(back).cards).toEqual([]); expect(withInk(back).ink.size).toBe(0);
    const rubbed = changeCards(after, [{ id: "a", set: { gone: true } }], "mac00001"); expect(drawnOn(takeBackStep(rubbed, { board: before.id, before: after, after: rubbed, says: "Erase" }, "mac00001"), "s")).toEqual(["a"]);
  });
  it("hands on the same list while a card's ink stays the same", () => {
    const one = changeCards(start, [stroke("a", "n"), stroke("b", "s")], "mac00001"), was = withInk(one).ink, now = withInk(changeCards(one, [stroke("c", "s")], "mac00001"), was).ink;
    expect(now.get("n")).toBe(was.get("n")); expect(now.get("s")).not.toBe(was.get("s"));
  });
  it("accepts real ink from a backup and refuses broken ink", () => {
    const good = changeCards(start, [stroke("a", "n")], "mac00001"), bent = (set: object) => ({ ...good, cards: good.cards.map((c) => (c.id === "a" ? { ...c, ...set } : c)) }), ink = good.cards.find((c) => c.id === "a")!.ink!;
    expect(validBoard(JSON.parse(JSON.stringify(good)))).toBe(true);
    for (const bad of [{ points: [1, 2, 3] }, { points: [] }, { points: [1, NaN] }, { color: "url(#x)" }, { size: 0 }, { at: [0, 0] }]) expect(validBoard(bent({ ink: { ...ink, ...bad } }))).toBe(false);
    expect(validBoard(bent({ from: undefined }))).toBe(false);
  });
});

describe("boards on Today", () => {
  const w = { ...blank(), boards: sampleBoards() };
  it("puts the board last opened first, then the one changed last, and leaves out removed ones", () => {
    const [a, b, c] = w.boards, changedNow = changeCards(c, [{ id: "x", kind: "note", set: { by: "you", text: "", place: { x: 0, y: 0, w: 9, h: 0 } } }], "mac00001");
    expect(boardsInOrder({ ...w, boards: [a, b, changedNow] }, b.id).map((x) => x.id)).toEqual([b.id, c.id, a.id]);
    expect(boardsInOrder({ ...w, boards: [{ ...a, gone: true }, b] }, a.id).map((x) => x.id)).toEqual([b.id]);
  });
  it("finds a board by its name in the command search", () => {
    expect(paletteEntries(w, "river")).toContainEqual({ kind: "Board", id: "sample-application", label: "Application: river project" });
    expect(paletteEntries(w, "boards")[0]).toMatchObject({ kind: "Action", id: "boards" });
  });
});

describe("bringing an older library in", () => {
  it("adds what a backup from before boards holds, next to the boards and their ink", async () => {
    const boards = sampleBoards().map((b, i) => (i ? b : changeCards(b, [stroke("a", "train")], "mac00001"))), mine = boards.reduce<Workspace>((w, b) => withWords(withQuestions(w, b), b), { ...blank(), boards });
    const saved = await readBackup((await exportBackup(demo(), async () => undefined)).blob), old = saved.workspace, both = merge(restoreDestination(mine, old), old);
    expect(both.boards).toEqual(boards); expect(drawnOn(both.boards![0], "train")).toEqual(["a"]); expect(saved.version).toBeLessThan(13); expect(Math.min(old.sets.length, old.courses.length, old.sources.length)).toBeGreaterThan(0);
    for (const k of ["sets", "sources", "sessions", "notes", "courses"] as const) { expect(both[k]).toHaveLength(mine[k].length + old[k].length); for (const x of [...mine[k], ...old[k]]) expect(both[k]).toContainEqual(x); }
    // And the two of them survive a backup of their own.
    const back = await readBackup((await exportBackup(both, async () => undefined)).blob);
    expect(back.version).toBe(13); expect(back.workspace.boards).toEqual(boards); expect(back.workspace.sets).toHaveLength(both.sets.length);
  });
});
