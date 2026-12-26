import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { autoBackupMessage, backupMessage } from "./backup-now";
import { getBlob, load, putBlobs } from "./db";
import { sha256 } from "./media";
import { blank, newCard, newSet, type Workspace } from "./model";
import { buildZip } from "./zip";

const picture = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4, 5]), other = new Uint8Array([137, 80, 78, 71, 9, 9]);
const bytesOf = async (hash: string) => [...new Uint8Array(await (await getBlob(hash))!.blob.arrayBuffer())];
/** What the Mac's web view hands back after a restart: the size of the picture, the bytes of the backup it was cut from. */
const asSaved = (all: Blob, bytes: Uint8Array) => ({ blob: new Blob([all], { type: "image/png" }), type: "image/png", size: bytes.length });

describe("pictures restored from a backup", () => {
  it("stores a picture's own bytes, never a slice of the backup file", async () => {
    await load();
    const hash = await sha256(other), file = new Blob([new Uint8Array(40), other]), slice = file.slice(40);
    let read = 0; const lazy = new Proxy(slice, { get: (b, k) => { const v = Reflect.get(b, k, b); if (k === "arrayBuffer") read++; return typeof v === "function" ? v.bind(b) : v; } });
    await putBlobs(new Map([[hash, { blob: lazy, type: "image/png", size: other.length }]]));
    expect(read).toBe(1);
    expect(await bytesOf(hash)).toEqual([...other]);
  });
  it("gets a picture back out of a whole backup saved in its place", async () => {
    await load();
    const hash = await sha256(picture), backup = await buildZip([{ name: "manifest.json", blob: new Blob(["{}"]) }, { name: "media/" + hash, blob: new Blob([picture]) }]);
    const db = await new Promise<IDBDatabase>(r => { const o = indexedDB.open("lumen-learning-v2"); o.onsuccess = () => r(o.result); });
    const tx = db.transaction("blobs", "readwrite"); tx.objectStore("blobs").put(asSaved(backup, picture), hash);
    await new Promise(r => { tx.oncomplete = r; }); db.close();
    expect(await bytesOf(hash)).toEqual([...picture]);
    expect((await getBlob(hash))!.size).toBe(picture.length);
  });
  it("lets a good copy replace one that can't be repaired", async () => {
    const hash = await sha256(new Uint8Array([7, 7, 7])), db = await new Promise<IDBDatabase>(r => { const o = indexedDB.open("lumen-learning-v2"); o.onsuccess = () => r(o.result); });
    const tx = db.transaction("blobs", "readwrite"); tx.objectStore("blobs").put(asSaved(new Blob(["not a backup"]), new Uint8Array(3)), hash);
    await new Promise(r => { tx.oncomplete = r; }); db.close();
    await putBlobs(new Map([[hash, { blob: new Blob([new Uint8Array([7, 7, 7])]), type: "image/png", size: 3 }]]));
    expect(await bytesOf(hash)).toEqual([7, 7, 7]);
  });

  const store = async (records: [string, unknown][]) => {
    const db = await new Promise<IDBDatabase>(r => { const o = indexedDB.open("lumen-learning-v2"); o.onsuccess = () => r(o.result); });
    const tx = db.transaction("blobs", "readwrite"); for (const [hash, b] of records) tx.objectStore("blobs").put(b, hash);
    await new Promise(r => { tx.oncomplete = r; }); db.close();
  };
  const cards = (hashes: string[]) => ({ ...blank(), sets: [{ ...newSet("Colours"), id: "s1", cards: hashes.map((h, i) => ({ ...newCard(), term: "Which colour?", definition: "d" + i, termImage: "lumen-blob:" + h })) }] }) as Workspace;

  it("reads the backup once for a whole screen of pictures, and puts every one right", async () => {
    await load();
    const all = Array.from({ length: 50 }, (_, i) => new Uint8Array([200, i, 1])), hashes = await Promise.all(all.map(sha256));
    const backup = await buildZip([{ name: "manifest.json", blob: new Blob(["{}" + " ".repeat(90_000)]) }, ...all.map((b, i) => ({ name: "media/" + hashes[i], blob: new Blob([b]) }))]);
    await store(hashes.map((h, i) => [h, asSaved(backup, all[i])]));
    const read = vi.spyOn(Blob.prototype, "arrayBuffer"), whole = () => read.mock.contexts.filter(b => (b as Blob).size === backup.size).length;
    const got = await Promise.all(hashes.map(bytesOf)), times = whole(); read.mockRestore();
    expect(got).toEqual(all.map(b => [...b]));
    expect(times).toBeLessThan(3);
  });
  it("names what a backup could not include, and the backup still opens", async () => {
    await load();
    const good = new Uint8Array([1, 2, 3]), [kept, lost, changed] = await Promise.all([good, new Uint8Array([4, 4]), new Uint8Array([5, 5])].map(sha256));
    await store([[kept, { blob: new Blob([good]), type: "image/png", size: 3 }], [lost, asSaved(new Blob(["not a backup"]), new Uint8Array(2))], [changed, { blob: new Blob([new Uint8Array([9, 9])]), type: "image/png", size: 2 }]]);
    const w = cards([kept, lost, changed]), b = await exportBackup(w), back = await readBackup(b.blob);
    expect([...back.blobs.keys()]).toEqual([kept]);
    expect(back.missing).toEqual([lost, changed]);
    expect(await getBlob(lost)).toBeUndefined();
    expect(backupMessage(w, b.missing)).toBe("Backup downloaded, but 2 files could not be included: the picture on card 2, “Which colour?”, in “Colours” and the picture on card 3, “Which colour?”, in “Colours”. Everything else is in it.");
    expect(autoBackupMessage(w, b.missing, "/Backups")).toBe("Automatic backup saved to /Backups, but 2 files could not be included: the picture on card 2, “Which colour?”, in “Colours” and the picture on card 3, “Which colour?”, in “Colours”. Everything else is in it.");
    expect(backupMessage(w, [])).toBe("Backup downloaded with all media.");
    // A good copy, from any older backup, puts both back.
    await putBlobs(new Map([[lost, new Uint8Array([4, 4])], [changed, new Uint8Array([5, 5])]].map(([h, u]) => [h as string, { blob: new Blob([u as Uint8Array<ArrayBuffer>]), type: "image/png", size: 2 }])));
    expect((await exportBackup(w)).missing).toEqual([]);
  });
});
