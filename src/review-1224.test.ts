// Faults found by reading the first cut of the saving place on December 24, 2026. Each failed before its fix.
import "fake-indexeddb/auto";
import { IDBDatabase as FakeDatabase, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveCollection, type QuestionCollection } from "./assessment";
import { pageText } from "./document-contract";
import { createLibrary, type LibraryView } from "./library-store";
import { saveNote } from "./library-actions";
import { applyAttempts } from "./engine";
import { merge } from "./storage";
import { blank, newCard, newSet, type Attempt, type Note, type Source, type Workspace } from "./model";
import { places } from "./saving";
import { storeFor, storing } from "./slow-jobs";
import { expireTrash, purgeTrash, trashNotes } from "./trash";

const note = (id: unknown, body: string) => ({ id, title: "T", body, created: 1, updated: 1, authorship: "learner", reviewed: true }) as unknown as Note;
const open = (w: Workspace, save: (w: Workspace) => Promise<void> = async () => {}) => {
  const said: string[] = []; let view!: LibraryView;
  const lib = createLibrary({ save, show: (v) => { view = v; }, say: (m) => said.push(m), behind: () => false }); lib.start(w);
  return { lib, said, get view() { return view; } };
};
const v1 = () => new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); r.onsuccess = () => ok(r.result); });
async function oldSave(w: Workspace, generation: number) {
  const d = await v1(), tx = d.transaction("workspace", "readwrite"), s = tx.objectStore("workspace");
  s.put(w, "data"); s.put(generation, "generation"); await new Promise((ok) => { tx.oncomplete = ok; }); d.close();
}
const fresh = async () => { vi.resetModules(); return import("./db"); };
const bodies = (w: Workspace | null) => w?.notes.map((n) => n.body);
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); vi.resetModules(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Saved is said only for what is on the disk now", () => {
  it("doesn't count an earlier save that matches the library again after an Undo", async () => {
    vi.useFakeTimers();
    const waiting: (() => void)[] = [], disk: string[] = [];
    const t = open({ ...blank(), sets: [{ ...newSet("S"), id: "s", cards: [{ ...newCard(), id: "c" }] }] }, (w) => new Promise((ok) => { waiting.push(() => { disk.push(`${w.sets[0].title}/${w.sets[0].cards.length}`); ok(); }); }));
    t.lib.change((w) => ({ ...w, sets: [{ ...w.sets[0], title: "New" }] })); await vi.advanceTimersByTimeAsync(300);
    const gone = t.lib.change((w) => ({ ...w, sets: [{ ...w.sets[0], cards: [] }] }), { undo: "separate" })!; await vi.advanceTimersByTimeAsync(300);
    t.lib.revert(gone);
    for (let i = 0; i < 6; i++) { waiting.shift()?.(); await vi.advanceTimersByTimeAsync(100); if (t.view.status.startsWith("Saved") || !t.lib.unsaved()) expect([disk.at(-1), waiting.length]).toEqual(["New/1", 0]); }
    await vi.advanceTimersByTimeAsync(1000); waiting.shift()?.(); await vi.advanceTimersByTimeAsync(10);
    expect(t.view.status).toBe("Saved on this device"); expect(disk.at(-1)).toBe("New/1");
  });
});
describe("items that share an ID", () => {
  const twins = () => ({ ...blank(), notes: [note("n", "one"), note("n", "two"), note("m", "three")] });
  it("never lets an edit or a delete of one take the other", () => {
    const t = open(twins()), n = t.view.w!.notes;
    t.lib.act(saveNote({ ...n[1], body: "two, edited" }, n[0])); t.lib.act((w) => trashNotes(w, ["n"])); t.lib.fromScreen(t.view.w!, { ...t.view.w!, notes: n.map((x) => (x.id === "n" ? { ...x, body: "z" } : x)) });
    expect(bodies(t.view.w)).toEqual(["one", "two", "three"]); expect(t.said).toHaveLength(3); expect(t.said[0]).toMatch(/share an ID/);
  });
  it("still lets everything else be edited, and the library be cleared", () => {
    const t = open(twins()); t.lib.act(saveNote({ ...t.view.w!.notes[2], body: "3" }, t.view.w!.notes[2])); expect(bodies(t.view.w)).toEqual(["one", "two", "3"]);
    t.lib.fromScreen(t.view.w!, blank()); expect(t.view.w!.notes).toHaveLength(0);
  });
  it("holds for cards in a set too", () => {
    const card = (term: string) => ({ ...newCard(), id: "c", term }), t = open({ ...blank(), sets: [{ ...newSet("S"), id: "s", cards: [card("a"), card("b")] }] });
    t.lib.change((w) => ({ ...w, sets: w.sets.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c, term: "x" })) })) }));
    expect(t.view.w!.sets[0].cards.map((c) => c.term)).toEqual(["a", "b"]);
    t.lib.change((w) => ({ ...w, sets: w.sets.map((s) => ({ ...s, title: "Renamed" })) })); expect(t.view.w!.sets[0].title).toBe("Renamed");
  });
});
describe("storage", () => {
  it.each([undefined, ""])("opens again after the only note, with no ID (%j), is deleted", async (id) => {
    await oldSave({ ...blank(), notes: [note(id, "x")] }, 1);
    let db = await fresh(); const w = (await db.load())!; await db.save({ ...w, notes: [] });
    db = await fresh(); expect(bodies(await db.load())).toEqual([]);
  });
  it("finds the library when another window finishes the upgrade between two looks", async () => {
    await oldSave({ ...blank(), notes: [note("a", "first")] }, 3); const other = await fresh(), db = await fresh(); let held = () => {}, hold = true; const go = new Promise<void>((ok) => { held = ok; }), opened = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, "open").mockImplementation((name, version) => { if (name !== "lumen-learning" || !hold) return opened(name, version); hold = false; const r = {} as IDBOpenDBRequest; void go.then(() => { const q = opened(name, version); q.onsuccess = () => { Object.defineProperty(r, "result", { value: q.result }); r.onsuccess?.({} as Event); }; }); return r; });
    const slow = db.load(); await vi.waitFor(() => expect(hold).toBe(false)); await other.load(); held(); expect(bodies(await slow)).toEqual(["first"]);
  });
  it("never stores two items under one name", async () => {
    const db = await fresh(), w = { ...blank(), notes: [note(undefined, "A")] }; await db.loadOrSeed(() => w);
    await expect(db.save({ ...w, notes: [...w.notes, note("undefined", "B")] })).rejects.toThrow();
    const t = open(w); t.lib.change((x) => ({ ...x, notes: [...x.notes, note("undefined", "B")] })); expect(bodies(t.view.w)).toEqual(["A"]); expect(t.said[0]).toMatch(/share an ID/);
  });
  it("on the old storage, a full disk isn't taken for another window's save", async () => {
    await oldSave({ ...blank(), notes: [note("n", "one"), note("n", "two")] }, 1);
    const db = await fresh(), w = (await db.load())!; expect(db.storageMode()).toBe("v1");
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore) { this.transaction.abort(); throw new DOMException("full", "QuotaExceededError"); });
    await expect(db.save(w)).rejects.not.toThrow(db.STALE); spy.mockRestore();
    await db.save({ ...w, notes: [...w.notes, note("m", "three")] }); await oldSave(w, 9); await expect(db.save(w)).rejects.toThrow(db.STALE);
  });
  it("never takes an old library that couldn't be opened for an empty one", async () => {
    await oldSave({ ...blank(), notes: [note("a", "first")] }, 1);
    let db = await fresh(); const real = indexedDB.open.bind(indexedDB);
    const spy = vi.spyOn(indexedDB, "open").mockImplementation((name, version) => { if (name !== "lumen-learning") return real(name, version); const r = {} as IDBOpenDBRequest; setTimeout(() => { Object.defineProperty(r, "error", { value: new DOMException("busy", "UnknownError") }); r.onerror?.({ preventDefault() {} } as Event); }); return r; });
    await expect(db.loadOrSeed(() => blank())).rejects.toThrow("busy"); spy.mockRestore();
    db = await fresh(); expect(bodies(await db.load())).toEqual(["first"]);
  });
});
describe("the second look", () => {
  it("keeps an entry in Recently deleted that has no date", () => {
    const e = { id: "n", kind: "note" as const, item: note("n", "undated") } as never; expect(expireTrash({ ...blank(), trash: [e] }, 1e13).trash).toHaveLength(1);
  });
  it("lets only the entry whose time is up leave Recently deleted", () => {
    const e = (deletedAt: number, body: string) => ({ id: "n", kind: "note" as const, item: note("n", body), deletedAt }), now = 40 * 86_400_000;
    expect(expireTrash({ ...blank(), trash: [e(0, "old"), e(now - 1, "fresh")] }, now).trash!.map((t) => t.item)).toEqual([note("n", "fresh")]);
  });
  it("doesn't take emptying Recently deleted for clearing the library", () => {
    const e = (body: string) => ({ id: "n", kind: "note" as const, item: note("n", body), deletedAt: 1 }), t = open({ ...blank(), trash: [e("a"), e("b")] });
    t.lib.change((w) => purgeTrash(w, ["n"])); expect(t.view.w!.trash).toHaveLength(2);
  });
  it("refuses a restore that would repeat a review, since nothing could be saved afterwards", () => {
    const r = (correct: number) => ({ cardId: "x", revision: 1, correct, wrong: 0, known: 1, streak: 1, due: 1, last: 1, interval: 1 }), t = open({ ...blank(), reviews: [r(1)] });
    t.lib.change((w) => ({ ...w, reviews: [...w.reviews, r(2)] })); expect(t.view.w!.reviews).toEqual([r(1)]);
  });
});
describe("smaller ways to lose work", () => {
  it("keeps both reviews of a card listed twice when another card is studied", () => {
    const r = (cardId: string, correct: number) => ({ cardId, revision: 1, correct, wrong: 0, known: 1, streak: 1, due: 1, last: 1, interval: 1 }), w = { ...blank(), reviews: [r("x", 1), r("x", 2), r("y", 3)] } as unknown as Workspace;
    const after = applyAttempts(w, [{ id: "a", cardId: "y", revision: 1, correct: true, time: 5 } as unknown as Attempt]).reviews;
    expect(after.map((x) => [x.cardId, x.correct])).toEqual([["x", 1], ["x", 2], ["y", 4]]);
  });
  it("refuses to join two backups that couldn't be backed up together", () => {
    const source = { id: "s", title: "S", location: "s.pdf", author: "", kind: "PDF", current: "r", missing: false, revisions: [{ id: "r", name: "s.pdf", text: pageText([{ number: 1, text: "a" }]), original: "x", modified: 1, created: 1, extraction: { adapter: "pdfjs", version: "1", warnings: [], pages: [{ number: 1, text: "a" }] } }] } as unknown as Source;
    const cites = (page: number) => ({ ...blank(), notes: [{ ...note("n", "x"), sourceId: "s", sourceRevision: "r", sourcePage: page }] as Note[] }), has = { ...blank(), sources: [source] };
    expect(merge(has, cites(1)).notes).toHaveLength(1); expect(() => merge(has, cites(3))).toThrow(/Nothing was changed/); expect(() => merge(cites(3), has)).toThrow(/Nothing was changed/);
  });
  it("gives two answers in one guide an Undo each", () => {
    const at = (widgets: object) => ({ ...blank(), guideProgress: [{ id: "g", widgets }] }) as unknown as Workspace, a = at({ q1: ["a"] }), b = at({ q1: ["a"], q2: ["b"] }), c = at({ q1: ["a"], q2: ["b"], q3: ["c"] });
    expect(places(a, b)).not.toBe(places(b, c));
  });
  it("knows which card or draft is still waiting for a picture", async () => {
    let finish!: (s: string) => void; const job = storeFor({ name: "card/s/c/termImage", find: () => ({}), part: () => 1 }, () => new Promise<string>((ok) => { finish = ok; }), () => {});
    expect(storing("card/s/c/")).toBe(true); expect(storing("card/s/d/")).toBe(false); finish("x"); await job; expect(storing("card/s/c/")).toBe(false);
  });
  it("refuses a note on a page its source doesn't have, which a backup couldn't bring back", () => {
    const source = { id: "s", title: "S", location: "s.pdf", author: "", kind: "PDF", current: "r", missing: false, revisions: [{ id: "r", name: "s.pdf", text: pageText([{ number: 1, text: "a" }]), original: "x", modified: 1, created: 1, extraction: { adapter: "pdfjs", version: "1", warnings: [], pages: [{ number: 1, text: "a" }] } }] } as unknown as Source;
    const w = { ...blank(), sources: [source] }, on = (sourcePage: number) => ({ ...note("n", "x"), sourceId: "s", sourceRevision: "r", sourcePage });
    expect(() => saveNote(on(3), undefined)(w)).toThrow(/page 3/); expect(saveNote(on(1), undefined)(w).notes).toHaveLength(1);
    // One that already has the fault can still be edited.
    expect(saveNote({ ...on(3), body: "y" }, on(3))({ ...w, notes: [on(3)] }).notes[0].body).toBe("y");
  });
  it("says so before an older draft replaces questions saved from another one", () => {
    const c = (updated: number, ...ids: string[]) => ({ id: "c", title: "C", updated, items: ids.map((id) => ({ id, revision: 1, prompt: id, format: "single-choice", options: [{ id: "a", text: "1", rationale: "" }, { id: "b", text: "2", rationale: "" }], key: ["a"], rule: "exact-set-v1", explanation: "", hints: [], source: { id: "", revision: "", title: "t", excerpt: "" }, meta: { status: "reviewed", keyOrigin: "learner" } })) }) as unknown as QuestionCollection;
    const w = { ...blank(), questionCollections: [c(5, "q1", "q2")] };
    expect(() => saveCollection(w, c(3, "q1"), "d")).toThrow(/another draft/); expect(() => saveCollection(w, c(0, "q1"), "d"), "one from a file has no time").toThrow(/another draft/); expect(() => saveCollection(w, c(9e15, "q1"), "d"), "or a later one").toThrow(/another draft/); expect(() => saveCollection(w, c(5, "q1"), "d")).not.toThrow(/another draft/);
    // Neither side of two files made by hand says when it was made.
    expect(() => saveCollection({ ...blank(), questionCollections: [c(0, "q1", "q2")] }, c(0, "q1"), "d")).toThrow(/another draft/);
  });
});
