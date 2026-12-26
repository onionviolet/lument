// What Lumen opens for every state an earlier version can leave the two storages in. It moves nothing and clears
// nothing, so opening never writes, and two copies that may each hold work are both kept.
import "fake-indexeddb/auto";
import { IDBDatabase as FakeDatabase, IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blank, type Note, type Workspace } from "./model";

const note = (id: string) => ({ id, title: "T", body: id, created: 1, updated: 1, authorship: "learner", reviewed: true }) as unknown as Note;
const lib = (...ids: string[]): Workspace => ({ ...blank(), notes: ids.map(note) });
const ids = (w: Workspace | null | undefined) => w?.notes.map((n) => n.id);
const fresh = async () => { vi.resetModules(); return import("./db"); };
const finished = (t: IDBTransaction) => new Promise((ok) => { t.oncomplete = ok; });
const olderDb = () => new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); r.onsuccess = () => ok(r.result); });
async function older(w: Workspace, generation: number, closed: boolean) {
  const d = await olderDb(), t = d.transaction("workspace", "readwrite"), s = t.objectStore("workspace"); s.put(w, "data"); s.put(closed ? -2 : generation, "generation"); if (closed) s.put("lumen-learning-v2", "movedTo"); await finished(t); d.close();
}
async function newer(w: Workspace, generation: number, moved: boolean) {
  const db = await fresh(); await db.loadOrSeed(() => w); const t = (await db.open()).transaction("meta", "readwrite"); t.objectStore("meta").put(generation, "generation"); if (moved) t.objectStore("meta").put({ from: 1, v1Generation: 3, at: 1, blobs: 0 }, "migration"); await finished(t); (await db.open()).close();
}
/** Everything in both storages. */
async function everything() {
  const out: unknown[] = [];
  for (const { name } of await indexedDB.databases()) { const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); }); for (const s of d.objectStoreNames) { const o = d.transaction(s).objectStore(s), read = (r: IDBRequest) => new Promise((ok) => { r.onsuccess = () => ok(r.result); }); out.push([name, s, await read(o.getAllKeys()), await read(d.transaction(s).objectStore(s).getAll())]); } d.close(); }
  return JSON.stringify(out);
}
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
afterEach(() => { vi.restoreAllMocks(); vi.doUnmock("./owner"); });

const rows: [string, () => Promise<unknown>, string[] | null | "two copies", "v1" | "v2"][] = [
  ["nothing yet", async () => {}, null, "v2"],
  ["a library made on the current storage", () => newer(lib("a", "b"), 9, false), ["a", "b"], "v2"],
  ["a library the last version moved, never saved to since", async () => { await newer(lib("a"), 1, true); await older(lib("a"), 3, true); }, ["a"], "v2"],
  ["a library the last version moved, used since", async () => { await newer(lib("a", "b"), 57, true); await older(lib("a"), 3, true); }, ["a", "b"], "v2"],
  ["a library that was never moved", () => older(lib("a"), 3, false), ["a"], "v1"],
  ["a cut-off move, with work since in the old storage", async () => { await newer(lib("a"), 1, true); await older(lib("a", "late"), 4, false); }, "two copies", "v2"],
  ["a cut-off move, with work since in the new storage", async () => { await newer(lib("a", "new"), 12, true); await older(lib("a"), 3, false); }, "two copies", "v2"],
  ["a cut-off move, with work since in both", async () => { await newer(lib("a", "new"), 12, true); await older(lib("a", "late"), 4, false); }, "two copies", "v2"],
  ["a closed old storage and an empty new one", () => older(lib("a"), 3, true), null, "v2"],
];
describe.each([false, true])("opening a library, reading only: %s", (reading) => {
  it.each(rows)("%s", async (_name, make, expected, mode) => {
    await make(); const owner = await import("./owner"); vi.doMock("./owner", () => ({ ...owner, readsOnly: () => reading }));
    const db = await fresh(); await db.open(); const before = await everything(), wrote: string[] = [], real = FakeDatabase.prototype.transaction;
    vi.spyOn(FakeDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, stores: any, how: any) { if (how === "readwrite") wrote.push(this.name); return real.call(this, stores, how); } as never);
    const copies = await db.twoCopies();
    if (expected === "two copies") { expect(copies).toBeDefined(); await expect(db.load()).rejects.toThrow(db.TWO_COPIES); await expect(db.loadOrSeed(blank)).rejects.toThrow(db.TWO_COPIES); }
    else { expect(copies).toBeUndefined(); const w = await db.load(); expect(w ? ids(w) : w).toEqual(expected); expect(db.storageMode()).toBe(mode); }
    vi.restoreAllMocks(); expect(wrote).toEqual([]); expect(await everything()).toBe(before);
    if (expected && expected !== "two copies" && !reading) { const w = (await db.load())!; await db.save({ ...w, notes: [...w.notes, note("next")] }); expect(ids(await (await fresh()).load())).toEqual([...expected, "next"]); }
  });
});
it("opens a move that was cut off at its very end, when both copies are the same, and closes the old one", async () => {
  await newer(lib("a"), 1, true); await older(lib("a"), 3, false); let db = await fresh();
  expect(await db.twoCopies()).toBeUndefined(); const w = (await db.load())!; expect(ids(w)).toEqual(["a"]); expect(db.storageMode()).toBe("v2"); await db.save({ ...w, notes: [...w.notes, note("b")] });
  db = await fresh(); expect(await db.twoCopies()).toBeUndefined(); expect(ids(await db.load())).toEqual(["a", "b"]);
  const all = JSON.parse(await everything()).find((x: unknown[]) => x[0] === "lumen-learning"); expect(JSON.stringify(all)).toContain('"body":"a"'); expect(all[2]).toContain("movedTo");
});
it("doesn't take copies for the same when a picture is missing, or in a window that only reads", async () => {
  const png = "data:image/png;base64,iVBORw0KGgo=", w = { ...lib("a"), sets: [{ id: "s", title: "S", description: "", cards: [{ id: "c", revision: 1, term: "t", definition: "d", alternatives: [], explanation: "", notes: "", tags: "", starred: false, authorship: "learner", termImage: png }], favorite: false, archived: false, updated: 1 }] } as unknown as Workspace;
  const { externalize } = await import("./media"), stored = await externalize(w); await newer(stored.workspace, 1, true); await older(w, 3, false);
  expect(await (await fresh()).twoCopies()).toBeDefined();
  const db = await fresh(); await db.putBlobs(stored.blobs); const owner = await import("./owner"); vi.doMock("./owner", () => ({ ...owner, readsOnly: () => true })); expect(await (await fresh()).twoCopies()).toBeDefined(); vi.doUnmock("./owner");
  expect(await (await fresh()).twoCopies()).toBeUndefined();
});
it("hands over both copies whole, each with its own work", async () => {
  await newer(lib("a", "new"), 12, true); await older(lib("a", "late"), 4, false);
  const c = (await (await fresh()).twoCopies())!; expect([ids(c.older), ids(c.newer)]).toEqual([["a", "late"], ["a", "new"]]);
});
it("opens a moved library when the old storage can't be read today, and leaves that storage alone", async () => {
  await newer(lib("a", "b"), 57, true); await older(lib("a"), 3, true); const real = FakeDatabase.prototype.transaction, db = await fresh();
  vi.spyOn(FakeDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, stores: any, how: any) { if (this.name === "lumen-learning") throw new Error("busy"); return real.call(this, stores, how); } as never);
  expect(await db.twoCopies()).toBeUndefined(); expect(ids(await db.load())).toEqual(["a", "b"]);
});
