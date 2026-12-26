// Two faults Codex found on December 24, 2026 (round 13, F2 and F6).
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { blank, type Note, type Workspace } from "./model";
import { trashNotes } from "./trash";

const note = (id: unknown, body: string) => ({ id, title: "T", body, links: [], updated: 1 }) as unknown as Note;
const v1 = () => new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("lumen-learning", 1); r.onupgradeneeded = () => r.result.createObjectStore("workspace"); r.onsuccess = () => ok(r.result); });
async function oldSave(w: Workspace, generation: number) {
  const d = await v1(), tx = d.transaction("workspace", "readwrite"), s = tx.objectStore("workspace");
  s.put(w, "data"); s.put(generation, "generation"); await new Promise((ok) => { tx.oncomplete = ok; }); d.close();
}
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); vi.resetModules(); vi.restoreAllMocks(); });

describe("the older storage", () => {
  it("keeps two notes whose IDs would be stored under one name", async () => {
    const w = { ...blank(), notes: [note(undefined, "no ID"), note("undefined", "that word as its ID")] }; await oldSave(w, 1);
    const db = await import("./db"), got = await db.load(); expect(got!.notes.map((n) => n.body)).toEqual(["no ID", "that word as its ID"]);
    await db.save({ ...got!, notes: [...got!.notes, note("n3", "added")] });
    vi.resetModules(); const again = await (await import("./db")).load();
    expect(again!.notes.map((n) => n.body)).toEqual(["no ID", "that word as its ID", "added"]);
  });
});
describe("Recently deleted", () => {
  it("never loses an older item when a different one with its ID is deleted", () => {
    const w = { ...blank(), notes: [note("n1", "new")], trash: [{ id: "n1", kind: "note" as const, item: note("n1", "old"), deletedAt: 1 }] };
    let after: Workspace = w; try { after = trashNotes(w, ["n1"]); } catch { /* Refused is fine: nothing is lost. */ }
    expect(JSON.stringify(after)).toContain('"old"'); expect(JSON.stringify(after)).toContain('"new"');
  });
});
