import { describe, expect, it } from "vitest";
import { sha256, type StoredBlob } from "../media";
import { changeBoard, changeCards, newBoard, validBoard, type Board } from "./model";
import { sampleBoards } from "./samples";
import { FolderSync, join, type Arrived, type Copy, type Seen, type SharedFolder } from "./sync";

const bytes = (b: ArrayBuffer | Uint8Array) => new Uint8Array(b as ArrayBuffer).slice();
/** A folder a service copies. `arrive` decides what the other computer can see so far. */
function folder() {
  const files = new Map<string, { data: Uint8Array; modified: number }>(), hidden = new Set<string>();
  let clock = 1;
  const get = (name: string) => { const f = files.get(name); if (!f || hidden.has(name)) throw new Error("No such file"); return f.data.slice().buffer as ArrayBuffer; };
  const it: SharedFolder = {
    get: async () => "/shared", choose: async () => "/shared", clear: async () => {},
    list: async () => [...files].flatMap(([name, f]): Copy[] => { const m = /^(.+)\/(.+)\.json$/.exec(name); return m && !hidden.has(name) ? [{ board: m[1], device: m[2], size: f.data.length, modified: f.modified }] : []; }),
    read: async (b, d) => get(`${b}/${d}.json`), write: async (b, d, x) => void files.set(`${b}/${d}.json`, { data: bytes(x), modified: clock++ }),
    picture: async (n) => get("files/" + n), putPicture: async (n, x) => void files.set("files/" + n, { data: bytes(x), modified: clock++ }),
  };
  return { it, files, hidden };
}
function computer(id: string, shared: SharedFolder, boards: Board[] = []) {
  const seen = new Map<string, Seen>(), blobs = new Map<string, StoredBlob>();
  const me: { id: string; boards: Board[]; blobs: typeof blobs; board: () => Board; edit: (card: string, text: string) => void; sync: FolderSync } = {
    id, boards, blobs,
    board: () => me.boards[0],
    edit: (card, text) => { me.boards = [changeCards(me.board(), [{ id: card, kind: "draft", set: { place: { x: 0, y: 0, w: 400, h: 0 }, text } }], id), ...me.boards.slice(1)]; },
    sync: new FolderSync(shared, id, {
      boards: () => me.boards, seen: (b) => seen.get(b) ?? {}, keepSeen: (b, s) => void seen.set(b, s),
      take: (all: Arrived[]) => { for (const a of all) { const mine = me.boards.find((b) => b.id === a.board.id), next = mine ? join({ board: mine, seen: seen.get(mine.id) ?? {} }, a, id) : a; seen.set(a.board.id, next.seen); me.boards = mine ? me.boards.map((b) => (b === mine ? next.board : b)) : [...me.boards, next.board]; } return me.boards; },
      picture: async (n) => blobs.get(n), putPictures: async (all) => { for (const [n, b] of all) blobs.set(n, b); },
    }),
  };
  return me;
}
const sorted = (b: Board) => ({ ...b, cards: [...b.cards].sort((x, y) => (x.id < y.id ? -1 : 1)) });
const settle = async (...all: ReturnType<typeof computer>[]) => { for (let i = 0; i < 4; i++) for (const c of all) await c.sync.pass(); };

describe("boards shared through a folder", () => {
  it("brings a board over, carries edits both ways and then goes quiet", async () => {
    const f = folder(), mac = computer("maccaaaa", f.it, [newBoard("Creek", "maccaaaa", "feedback", "creek")]), pc = computer("pccccccc", f.it);
    mac.edit("d", "One.");
    await settle(mac, pc);
    expect(pc.board().cards[0].text).toBe("One.");
    pc.edit("d", "One. Two.");
    await settle(mac, pc);
    expect(mac.board().cards.map((c) => c.text)).toEqual(["One. Two."]);
    expect(sorted(mac.board())).toEqual(sorted(pc.board()));
    expect([await mac.sync.pass(), await pc.sync.pass()]).toEqual([{ devices: 1, took: 0, wrote: 0 }, { devices: 1, took: 0, wrote: 0 }]);
    pc.boards = [changeBoard(pc.board(), { gone: true }, pc.id)];
    await settle(mac, pc);
    expect(mac.board().gone).toBe(true);
  });
  it.each([["mac", "pc"], ["pc", "mac"]])("keeps both texts when both wrote in one draft apart (%s first)", async (first) => {
    const f = folder(), mac = computer("maccaaaa", f.it, [newBoard("Creek", "maccaaaa", "feedback", "creek")]), pc = computer("pccccccc", f.it);
    mac.edit("d", "Start.");
    await settle(mac, pc);
    const order = first === "mac" ? [mac, pc] : [pc, mac];
    order[0].edit("d", "Start. From " + order[0].id); order[1].edit("d", "Start. From " + order[1].id);
    await settle(mac, pc);
    for (const c of [mac, pc]) expect(c.board().cards.map((x) => x.text).sort()).toEqual(["Start. From maccaaaa", "Start. From pccccccc"]);
    expect(sorted(mac.board())).toEqual(sorted(pc.board()));
    expect(validBoard(mac.board())).toBe(true);
  });
  it("keeps both texts even when each reads the other's file at the same moment", async () => {
    const f = folder(), mac = computer("maccaaaa", f.it, [newBoard("Creek", "maccaaaa", "feedback", "creek")]), pc = computer("pccccccc", f.it);
    mac.edit("d", "Start."); await settle(mac, pc);
    mac.edit("d", "Mac."); pc.edit("d", "PC.");
    for (let i = 0; i < 3; i++) await Promise.all([mac.sync.pass(), pc.sync.pass()]);
    for (const c of [mac, pc]) expect(c.board().cards.map((x) => x.text).sort()).toEqual(["Mac.", "PC."]);
  });
  it("waits for a picture before it takes the board", async () => {
    const f = folder(), mac = computer("maccaaaa", f.it, [newBoard("Page", "maccaaaa", "off", "page")]), pc = computer("pccccccc", f.it);
    const data = new Uint8Array([1, 2, 3]), name = await sha256(data);
    mac.blobs.set(name, { blob: new Blob([data], { type: "image/png" }), type: "image/png", size: 3 });
    mac.boards = [changeCards(mac.board(), [{ id: "p", kind: "picture", set: { place: { x: 0, y: 0, w: 200, h: 0 }, picture: { src: "lumen-blob:" + name, width: 1, height: 1, alt: "" } } }], mac.id)];
    await mac.sync.pass();
    f.hidden.add("files/" + name);
    expect((await pc.sync.pass()).problem).toMatch(/hasn't arrived/);
    expect(pc.boards).toEqual([]);
    f.hidden.clear();
    expect((await pc.sync.pass()).problem).toBeUndefined();
    expect(pc.blobs.get(name)?.type).toBe("image/png");
  });
  it("leaves a damaged or newer copy alone and says so", async () => {
    const f = folder(), pc = computer("pccccccc", f.it, [newBoard("Mine", "pccccccc", "off", "mine")]);
    f.files.set("mine/other123.json", { data: new TextEncoder().encode('{"lumen":"board","version":2,"board":{"id":"mine"}}'), modified: 1 });
    const pass = await pc.sync.pass();
    expect(pass.problem).toMatch(/newer Lumen/);
    expect(pass.wrote).toBe(1);
    expect(pc.board().title).toBe("Mine");
  });
  it("starts the sample boards the same everywhere, so a computer added later can't undo edits to them", () => {
    const a = sampleBoards(), b = sampleBoards();
    expect(a).toEqual(b);
    const edited = changeCards(a[2], [{ id: "draft", set: { text: "My own start." } }], "maccaaaa");
    const both = join({ board: b[2], seen: {} }, { board: edited, seen: {} }, "pccccccc").board;
    expect(both.cards.find((c) => c.id === "draft")!.text).toBe("My own start.");
    expect(both.cards.length).toBe(a[2].cards.length);
  });
});
