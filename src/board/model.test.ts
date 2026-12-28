import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportBackup, readBackup } from "../backup";
import { load, save } from "../db";
import { mediaRefs } from "../media";
import { blank } from "../model";
import { merge } from "../storage";
import { findLoosely, findQuote, quoteAt, sentenceAt } from "./anchor";
import { cardsOf, changeBoard, changeCards, mergeBoards, newBoard, takeBackStep, validBoard, type Board, type CardChange } from "./model";
import { beside, freePlace, pushDown } from "./place";

const place = { x: 0, y: 0, w: 200, h: 100 };
const note = (id: string, text: string): CardChange => ({ id, kind: "note", set: { place, text, by: "you" } });
const noMedia = async () => undefined;
const byId = (b: Board) => JSON.stringify([b.title, b.ai, b.gone, [...b.cards].sort((x, y) => (x.id < y.id ? -1 : 1)).map((c) => Object.fromEntries(Object.entries(c).sort(([p], [q]) => (p < q ? -1 : 1))))], (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : 1))) : v);

describe("two devices changing one board", () => {
  const start = changeCards(newBoard("Shared", "maca"), [note("a", "first"), note("b", "second")], "maca");
  it("keeps a move made on one and words written on the other", () => {
    const mac = changeCards(start, [{ id: "a", set: { place: { ...place, x: 500 } } }], "maca");
    const pc = changeCards(start, [{ id: "a", set: { text: "first, longer" } }], "pcpc");
    const both = mergeBoards(mac, pc);
    expect(both.cards.find((c) => c.id === "a")).toMatchObject({ place: { x: 500 }, text: "first, longer" });
  });
  it("lets the later of two edits to the same words win on both, and a later edit bring a deleted card back only where it was deleted earlier", () => {
    const mac = changeCards(start, [{ id: "a", set: { text: "mac" } }], "maca");
    const pc = changeCards(start, [{ id: "a", set: { text: "pc" } }, { id: "b", set: { gone: true } }], "pcpc");
    expect(cardsOf(mergeBoards(mac, pc)).map((c) => c.text)).toEqual(["pc"]);
    expect(cardsOf(mergeBoards(pc, mac)).map((c) => c.text)).toEqual(["pc"]);
  });
  it("comes out the same in any order, however often it is merged (200 random runs)", () => {
    let seed = 7;
    const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 200; run++) {
      const devices = ["maca", "pcpc", "airr"], boards = devices.map(() => start);
      for (let step = 0; step < 12; step++) {
        const d = r(3), id = ["a", "b", "c", "d"][r(4)];
        const set = [{ text: "t" + r(99) }, { place: { ...place, x: r(900) } }, { gone: r(2) === 0 }, { title: r(2) ? "x" : undefined }][r(4)];
        boards[d] = r(9) === 0 ? changeBoard(boards[d], { title: "T" + r(50) }, devices[d]) : changeCards(boards[d], [{ id, kind: "note", set: { place, ...set } }], devices[d]);
        if (r(5) === 0) boards[r(3)] = mergeBoards(boards[r(3)], boards[d]);
      }
      const [x, y, z] = boards, one = byId(mergeBoards(mergeBoards(x, y), z));
      expect(byId(mergeBoards(z, mergeBoards(y, x)))).toBe(one);
      expect(byId(mergeBoards(mergeBoards(y, z), mergeBoards(x, z)))).toBe(one);
      const settled = mergeBoards(mergeBoards(x, y), z);
      expect(mergeBoards(settled, x)).toBe(settled);
    }
  });
});

describe("taking a step back", () => {
  it("undoes and redoes adding, changing and removing, and leaves later work alone", () => {
    const one = newBoard("B", "maca"), two = changeCards(one, [note("a", "x")], "maca");
    const undone = takeBackStep(two, { board: one.id, before: one, after: two, says: "" }, "maca");
    expect(cardsOf(undone)).toEqual([]);
    expect(cardsOf(takeBackStep(undone, { board: one.id, before: two, after: undone, says: "" }, "maca"))).toMatchObject([{ id: "a", text: "x" }]);
    const three = changeCards(two, [{ id: "a", set: { text: "y", place: { ...place, x: 9 } } }], "maca");
    const four = changeCards(three, [{ id: "a", set: { text: "z" } }], "maca");
    expect(takeBackStep(four, { board: one.id, before: two, after: three, says: "" }, "maca").cards[0]).toMatchObject({ text: "z", place: { x: 0 } });
  });
});

describe("taking several steps back", () => {
  it("walks back through edits of the same words, and forward again", () => {
    let now = changeCards(newBoard("B", "maca"), [note("a", "0")], "maca");
    const steps = ["1", "2", "3"].map((text) => { const before = now; now = changeCards(now, [{ id: "a", set: { text } }], "maca"); return { board: now.id, before, after: now, says: "" }; });
    const forward = [];
    for (const step of steps.reverse()) { const before = now; now = takeBackStep(now, step, "maca"); forward.push({ board: now.id, before, after: now, says: "" }); }
    expect(now.cards[0].text).toBe("0");
    for (const step of forward.reverse()) now = takeBackStep(now, step, "maca");
    expect(now.cards[0].text).toBe("3");
  });
});

describe("boards in storage and backups", () => {
  const picture = "data:image/png;base64,iVBORw0KGgo=";
  const board = changeCards(newBoard("Reading", "maca", "feedback"), [note("n", "hello"), { id: "p", kind: "picture", set: { place, picture: { src: picture, width: 10, height: 10, alt: "A page" } } }], "maca");
  it("round-trips a board and its picture through a complete backup and the database", async () => {
    const { externalize } = await import("../media");
    const { workspace, blobs } = await externalize({ ...blank(), boards: [board] });
    expect(mediaRefs(workspace).size).toBe(1);
    const out = await exportBackup(workspace, async (hash) => blobs.get(hash));
    expect(out.missing).toEqual([]);
    const back = await readBackup(out.blob);
    expect(back.version).toBe(13);
    expect(back.workspace.boards).toEqual(workspace.boards);
    expect(back.blobs.size).toBe(1);
    await load();
    await save(workspace);
    expect((await load())?.boards).toEqual(workspace.boards);
    expect(merge(blank(), back.workspace).boards).toEqual(workspace.boards);
    expect(() => merge(workspace, back.workspace)).toThrow(/Board IDs overlap/);
  });
  it("leaves the envelope alone without boards, and refuses a board an older envelope claims to hold", async () => {
    expect((await readBackup((await exportBackup(blank(), noMedia)).blob)).version).toBe(2);
    expect((await readBackup((await exportBackup({ ...blank(), boards: [] }, noMedia)).blob)).version).toBe(2);
    const { buildZip } = await import("../zip");
    const forged = await buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ format: "lumen-backup", version: 12, media: [], missing: [], workspace: { ...blank(), boards: [newBoard("x", "maca")] } })]) }]);
    await expect(readBackup(forged)).rejects.toThrow(/not a valid Lumen v12/);
  });
  it("still opens the old backups", async () => {
    expect((await readBackup(new Blob([readFileSync("src/fixtures/old-v1-backup.json")]))).workspace.boards).toBeUndefined();
    expect((await readBackup(new Blob([readFileSync("src/fixtures/old-v2-backup.lumen.zip")]))).workspace.boards).toBeUndefined();
  });
  it("refuses a board with unknown fields, a bad stamp or a broken place", () => {
    expect(validBoard(board)).toBe(true);
    const bad = (change: (b: any) => void) => { const b = structuredClone(board) as any; change(b); return validBoard(b); };
    expect(bad((b) => { b.cards[0].script = "x"; })).toBe(false);
    expect(bad((b) => { b.cards[0].at.text = "yesterday"; })).toBe(false);
    expect(bad((b) => { b.cards[0].place.x = "1"; })).toBe(false);
    expect(bad((b) => { b.cards[0].by = "someone"; })).toBe(false);
    expect(bad((b) => { b.cards.push(b.cards[0]); })).toBe(false);
  });
});

describe("finding words again", () => {
  const text = "他八点就到了。我们八点才到。八点以后，门就关了。";
  it("tells two equal phrases apart by what stands around them", () => {
    const second = text.indexOf("八点", 5), q = quoteAt(text, second, second + 2);
    expect(findQuote("新的一句。" + text, q)?.start).toBe(second + 5);
    expect(findQuote(text, { quote: "九点" })).toBeUndefined();
  });
  it("finds a quote with other spacing or signs, and refuses to guess between two", () => {
    const page = "The door *closes* at nine,  sharp. The door opens at ten.";
    const at = findLoosely(page, "The door closes at nine, sharp.")!;
    expect(page.slice(at.start, at.end)).toBe("The door *closes* at nine,  sharp.");
    expect(findLoosely(page, "the door")).toBeUndefined();
    expect(findLoosely(text, "我们八点才到")).toMatchObject({ start: 7 });
  });
  it("takes the whole sentence around a word", () => {
    const s = sentenceAt(text, text.indexOf("才"));
    expect(text.slice(s.start, s.end)).toBe("我们八点才到。");
    const e = "It costs 3.5 dollars. She paid.", t = sentenceAt(e, 10);
    expect(e.slice(t.start, t.end)).toBe("It costs 3.5 dollars.");
  });
});

describe("room for a new card", () => {
  it("never covers another card", () => {
    const taken = [{ x: 0, y: 0, w: 600, h: 700 }];
    for (let i = 0; i < 25; i++) {
      const at = beside(taken[0], 40, { w: 300, h: 150 }, taken);
      for (const t of taken) expect(at.x < t.x + t.w && t.x < at.x + at.w && at.y < t.y + t.h && t.y < at.y + at.h).toBe(false);
      taken.push(at);
    }
    expect(pushDown(new Map([["a", { x: 0, y: 0, w: 100, h: 200 }], ["b", { x: 50, y: 120, w: 100, h: 50 }], ["c", { x: 60, y: 190, w: 100, h: 50 }], ["d", { x: 500, y: 120, w: 10, h: 10 }]]), "a", 100, 10)).toEqual(new Map([["b", 210], ["c", 270]]));
    expect(freePlace([], { x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });
});
