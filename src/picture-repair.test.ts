import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "./media";
import { blank, newCard, newSet, type Workspace } from "./model";
import { buildZip } from "./zip";

// Each case starts from a restart: a fresh copy of the module, which has read nothing yet.
let db: typeof import("./db");
const restart = async () => { vi.resetModules(); db = await import("./db"); return db.load(); };
beforeEach(async () => { globalThis.indexedDB = new IDBFactory(); await restart(); await db.save(blank()); broken = []; });
afterEach(() => { vi.restoreAllMocks(); expect(broken).toEqual([]); });
/** The rule, checked in every test here: the app never replaces or deletes anything in the picture store. Tests do, through `raw`. */
let broken: string[] = [], byTest = false;
for (const name of ["put", "delete", "clear"] as const) { const real = IDBObjectStore.prototype[name] as (...a: unknown[]) => IDBRequest;
  (IDBObjectStore.prototype as unknown as Record<string, unknown>)[name] = function (this: IDBObjectStore, ...a: unknown[]) { if (this.name === "blobs" && !byTest) broken.push(name); return real.apply(this, a); }; }
const raw = async <T>(run: (s: IDBObjectStore) => IDBRequest<T>) => {
  const d = await new Promise<IDBDatabase>(r => { const o = indexedDB.open("lumen-learning-v2"); o.onsuccess = () => r(o.result); });
  byTest = true; const q = run(d.transaction("blobs", "readwrite").objectStore("blobs")); byTest = false;
  return new Promise<T>((ok, no) => { q.onsuccess = () => { d.close(); ok(q.result); }; q.onerror = () => no(q.error); });
};
const png = (blob: Blob, size: number) => ({ blob, type: "image/png", size });
const good = (bytes: Uint8Array) => png(new Blob([bytes as Uint8Array<ArrayBuffer>]), bytes.length);
const put = (hash: string, b: unknown) => raw(s => s.put(b, hash));
const kept = async (hash: string) => { const r = await raw(s => s.get(hash)) as { blob: Blob } | undefined; return r && [...new Uint8Array(await r.blob.arrayBuffer())]; };
const shown = async (hash: string) => { const r = await db.getBlob(hash); return r && [...new Uint8Array(await r.blob.arrayBuffer())]; };
const A = new Uint8Array([1, 1, 1, 1]), B = new Uint8Array([2, 2, 2]);
const pair = async () => {
  const [a, b] = await Promise.all([A, B].map(sha256));
  const zip = await buildZip([{ name: "manifest.json", blob: new Blob([JSON.stringify({ media: [{ hash: a, type: "image/png", size: 4 }, { hash: b, type: "image/png", size: 3 }] })]) },
    { name: "media/" + a, blob: new Blob([A]) }, { name: "media/" + b, blob: new Blob([B]) }]);
  return { a, b, zip };
};
const using = (...hashes: string[]) => ({ ...blank(), sets: [{ ...newSet("Colours"), id: "s1", cards: hashes.map((h, i) => ({ ...newCard(), id: "c" + i, term: "t" + i, definition: "d", termImage: "lumen-blob:" + h })) }] }) as Workspace;
/** Writes of these files fail, as they do on a full disk. */
const refuse = (fails: (hash: string) => boolean) => { const real = IDBObjectStore.prototype.add, tried: string[] = [];
  vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, v, k) { if (this.name === "blobs") { tried.push(String(k)); if (fails(String(k))) { this.transaction.abort(); throw new DOMException("full", "QuotaExceededError"); } } return real.call(this, v, k); });
  return tried; };

/** Still there byte for byte, whatever was put in for the test. */
const untouched = async (hash: string, b: Blob) => expect(await kept(hash)).toEqual([...new Uint8Array(await b.arrayBuffer())]);

describe("repairing a picture", () => {
  it("copies every file in the backup and leaves the old records as they are", async () => {
    const { a, b, zip } = await pair(), wrong = good(new Uint8Array([9, 9, 9, 9]));
    await put(a, wrong); await put(b, png(zip, 3)); // A has the right length and the wrong bytes.
    await restart(); await db.getBlob(b); await restart();
    expect([await shown(a), await shown(b)]).toEqual([[...A], [...B]]);
    await untouched(a, wrong.blob); await untouched(b, zip);
  });
  it("still shows a picture when a copy can't be saved, and tries again next time", async () => {
    const { a, b, zip } = await pair();
    await put(a, png(new Blob(["gone"]), 4)); await put(b, png(zip, 3)); await restart();
    refuse(h => h.includes(a)); expect(await shown(b)).toEqual([...B]); vi.restoreAllMocks();
    await restart(); await db.getBlob(b); expect([await shown(a), await shown(b)]).toEqual([[...A], [...B]]); await untouched(b, zip);
  });
  it("copies out a file the library doesn't use, so a later restore can", async () => {
    const { a, b, zip } = await pair(); await db.save(using(b)); await put(b, png(zip, 3)); await restart();
    await db.getBlob(b); await db.save(using(a, b)); await restart(); expect(await shown(a)).toEqual([...A]);
  });
  it("gives the right size every time for a file whose recorded size is missing", async () => {
    const a = await sha256(A); await put(a, { blob: new Blob([A]), type: "image/png" }); await restart();
    expect([(await db.getBlob(a))?.size, (await db.getBlob(a))?.size]).toEqual([4, 4]);
  });
});

/** Every write from the nth on fails, as when the disk fills or the app is closed there. */
const failFrom = (n: number, only = Infinity) => { const real = IDBObjectStore.prototype.add; let count = 0;
  vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, v, k) { if (this.name === "blobs" && ++count >= n && count < n + only) { this.transaction.abort(); throw new DOMException("full", "QuotaExceededError"); } return real.call(this, v, k); });
  return () => count; };
const C = new Uint8Array([3, 3, 3, 3, 3]);
/** Three pictures and two backups. Each backup is the only place one of them still is. */
const cases = { "two broken pictures from one backup": async () => { const { a, b, zip } = await pair(); return { all: [[a, A], [b, B]] as const, records: [[a, png(zip, 4)], [b, png(zip, 3)]] as const }; },
  "a wrong picture, and its backup in another record": async () => { const { a, b, zip } = await pair(); return { all: [[a, A], [b, B]] as const, records: [[a, good(new Uint8Array([9, 9, 9, 9]))], [b, png(zip, 3)]] as const }; },
  "two backups that each hold the last copy of something": async () => {
    const [a, b, c] = await Promise.all([A, B, C].map(sha256)), zip = (...m: [string, Uint8Array][]) => buildZip([{ name: "manifest.json", blob: new Blob(["{}"]) }, ...m.map(([h, u]) => ({ name: "media/" + h, blob: new Blob([u as Uint8Array<ArrayBuffer>]) }))]);
    return { all: [[a, A], [b, B], [c, C]] as const, records: [[a, png(await zip([a, A], [c, C]), 4)], [b, png(await zip([a, A], [b, B]), 3)], [c, good(new Uint8Array([8, 8, 8, 8, 8]))]] as const }; } };

describe.each(Object.entries(cases))("%s", (_, make) => {
  const begin = async () => { const { all, records } = await make(); globalThis.indexedDB = new IDBFactory(); await restart(); await db.save(using(...all.map(([h]) => h))); for (const [h, r] of records) await put(h, r); await restart(); return all; };
  const whole = async (all: readonly (readonly [string, Uint8Array])[]) => { await restart(); for (const [h] of all) await db.getBlob(h); await restart(); for (const [h, u] of [...all].reverse()) expect(await shown(h)).toEqual([...u]); };
  it("loses nothing when the disk fills, or the app closes, at any write", async () => {
    for (const only of [Infinity, 1]) for (let n = 1; n < 40; n++) {
      const all = await begin(), count = failFrom(n, only);
      for (const [h] of all) await db.getBlob(h); // Shown or not, nothing may be lost.
      const wrote = count(); vi.restoreAllMocks(); await whole(all);
      if (wrote < n) break; expect(n).toBeLessThan(39);
    }
  }, 60_000);
  it("loses nothing when a restore stops at any write, and says it stopped", async () => {
    for (let n = 1; n < 40; n++) {
      const all = await begin(), count = failFrom(n), files = new Map(all.map(([h, u]) => [h, good(u)]));
      const said = await db.putBlobs(files).then(() => "stored", () => "failed"), wrote = count(); vi.restoreAllMocks();
      if (said === "stored") { await restart(); for (const [h, u] of all) expect(await shown(h)).toEqual([...u]); }
      await whole(all); if (wrote < n) { expect(said).toBe("stored"); break; } expect(n).toBeLessThan(39);
    }
  }, 60_000);
  it("loses nothing when storage keeps the wrong bytes once", async () => {
    for (let n = 1; n < 20; n++) {
      const all = await begin(), real = IDBObjectStore.prototype.add; let count = 0;
      vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, v, k) { return real.call(this, this.name === "blobs" && ++count === n ? { ...v, blob: new Blob(["torn"]) } : v, k); });
      for (const [h] of all) await db.getBlob(h); vi.restoreAllMocks(); await whole(all); if (count < n) break;
    }
  }, 60_000);
  it("loses nothing with two windows repairing and restoring at once", async () => {
    for (let turn = 0; turn < 6; turn++) {
      const all = await begin(), one = db; await restart(); const two = db, order = turn % 2 ? all : [...all].reverse();
      await Promise.all([...all.map(([h]) => one.getBlob(h)), ...order.map(([h]) => two.getBlob(h)), ...(turn > 2 ? [two.putBlobs(new Map(all.map(([h, u]) => [h, good(u)])))] : [])]);
      await whole(all);
    }
  }, 60_000);
});

describe("when only one record still holds the backup", () => {
  const C5 = new Uint8Array([5, 5, 5, 5, 5, 5]);
  const three = async () => { const [a, b, c] = await Promise.all([A, B, C5].map(sha256)); return { a, b, c, zip: await buildZip([{ name: "manifest.json", blob: new Blob(["{}"]) }, ...[[a, A], [b, B], [c, C5]].map(([h, u]) => ({ name: "media/" + h, blob: new Blob([u as Uint8Array<ArrayBuffer>]) }))]) }; };
  it("leaves it alone when it can't be read this time, even with a good copy of its own file waiting", async () => {
    const { a, b, zip } = await pair(); await db.save(using(a, b)); await put(a, good(new Uint8Array([9, 9, 9, 9]))); await put(b, png(zip, 3)); await put("good:" + b, good(B)); await restart();
    const read = Blob.prototype.arrayBuffer; let failed = false;
    vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (this: Blob) { if (!failed && this.size === zip.size) { failed = true; return Promise.reject(new DOMException("unreadable", "NotReadableError")); } return read.call(this); });
    expect(await shown(b)).toEqual([...B]); vi.restoreAllMocks(); void failed; await untouched(b, zip);
  });
  it("uses a copy that has no record beside it, and lists it once", async () => {
    const a = await sha256(A); await db.save(using(a)); await put("good:" + a, good(A)); await restart();
    expect((await db.listBlobs()).map(x => x.hash)).toEqual([a]); expect(await shown(a)).toEqual([...A]);
  });
  it.each(["wrong", "missing"])("keeps a third, %s file safe from two windows that each trust the other's record", async (how) => {
    for (let turn = 0; turn < 40; turn++) {
      globalThis.indexedDB = new IDBFactory(); await restart(); const { a, b, c, zip } = await three(); await db.save(using(a, b, c));
      await put(a, png(zip, 4)); await put(b, png(zip, 3)); if (how === "wrong") await put(c, good(new Uint8Array([7, 7, 7, 7, 7, 7])));
      await restart(); const one = db; await restart(); const two = db; let n = turn * 7 + 3; const some = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) % 4;
      const real = crypto.subtle.digest.bind(crypto.subtle);
      vi.spyOn(crypto.subtle, "digest").mockImplementation(async (x, d) => { await new Promise(r => setTimeout(r, some())); return real(x, d); });
      const put_ = IDBObjectStore.prototype.add; vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, v, k) { if (this.name === "blobs" && String(k).includes(c)) { this.transaction.abort(); throw new DOMException("full", "QuotaExceededError"); } return put_.call(this, v, k); });
      await Promise.all([one.getBlob(a), two.getBlob(b)]); vi.restoreAllMocks();
      await restart(); for (const h of [a, b, c]) await db.getBlob(h); await restart();
      expect([await shown(a), await shown(b), await shown(c)], "turn " + turn).toEqual([[...A], [...B], [...C5]]);
    }
  }, 60_000);
  it("says so once when a repair could not be saved", async () => {
    const { a, b, zip } = await pair(); await put(a, png(zip, 4)); await put(b, png(zip, 3)); await restart();
    const said = vi.fn(); db.onRepairUnsaved(said); refuse(() => true); await db.getBlob(a); await db.getBlob(b); expect(said).toHaveBeenCalledTimes(1);
  });
});

describe("restoring", () => {
  it("fails when the files can't be stored, instead of passing on a repair that didn't hold", async () => {
    const { a, b, zip } = await pair();
    await put(a, png(zip, 4)); await put(b, png(zip, 3)); await restart(); refuse(() => true);
    await expect(db.putBlobs(new Map([[a, good(A)], [b, good(B)]]))).rejects.toThrow(); vi.restoreAllMocks();
    await restart(); expect([await shown(a), await shown(b)]).toEqual([[...A], [...B]]); // What was there still is.
    await db.putBlobs(new Map([[a, good(A)], [b, good(B)]])); expect([await shown(a), await shown(b)]).toEqual([[...A], [...B]]);
  });
  // The three ways found on December 23, 2026 to lose the last good copy.
  type Old = { deleteBlobs?: (h: string[]) => Promise<unknown> };
  it("keeps a picture that is put back into use while unused files are cleared", async () => {
    const { a, b, zip } = await pair();
    for (let ms = 0; ms < 8; ms++) { globalThis.indexedDB = new IDBFactory(); await restart(); await db.save(blank()); await put(a, good(A)); await put(b, png(zip, 3)); await restart();
      const gone = (db as Old).deleteBlobs?.([a, b]).catch(() => 0); await new Promise(r => setTimeout(r, ms)); await db.save(using(a)); await gone; await restart(); expect(await shown(a), ms + " ms").toEqual([...A]); }
  });
  it("keeps pictures another window is restoring while unused files are cleared", async () => {
    const files = Array.from({ length: 42 }, (_, i) => new Uint8Array([i, 7, i, 9])), names = await Promise.all(files.map(u => sha256(u)));
    for (let ms = 0; ms < 24; ms++) { globalThis.indexedDB = new IDBFactory(); await restart(); await db.save(blank()); await restart(); const one = db; await restart(); const two = db;
      await one.putBlobs(new Map(names.map((h, i) => [h, good(files[i])]))); const save = one.save(using(...names)); await new Promise(r => setTimeout(r, ms / 2)); const gone = (two as Old).deleteBlobs?.([names[0]]).catch(() => 0);
      await save; await gone; await restart(); expect(await shown(names[0]), ms + "").toEqual([...files[0]]); }
  }, 60_000);
  it("keeps a picture that a newer backup lists as missing", async () => {
    const { a, b, zip } = await pair(); await db.save(using(b)); await put(b, png(zip, 3)); await restart();
    await db.putBlobs(new Map([[b, good(B)]])); await db.save(using(a, b)); await restart(); expect([await shown(a), await shown(b)]).toEqual([[...A], [...B]]);
  });
  it("stores a newly added picture whose old record is damaged", async () => {
    const a = await sha256(A), url = "data:image/png;base64," + btoa(String.fromCharCode(...A)); await put(a, png(new Blob(["gone"]), 4)); await restart();
    const w = using(a); w.sets[0].cards[0].termImage = url; await db.save(w); await restart(); expect(await shown(a)).toEqual([...A]);
  });
  it("doesn't save a card whose picture was stored wrong", async () => {
    const real = IDBObjectStore.prototype.add, w = using("x"); w.sets[0].cards[0].termImage = "data:image/png;base64," + btoa(String.fromCharCode(...A));
    vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, v, k) { return real.call(this, this.name === "blobs" ? { ...v, blob: new Blob(["torn"]) } : v, k); });
    await expect(db.save(w)).rejects.toThrow(/did not store completely/); vi.restoreAllMocks(); await db.save(w); await restart(); expect(await shown(await sha256(A))).toEqual([...A]);
  });
  it("adds a picture on a nearly full disk, where a restore would stop", async () => {
    vi.stubGlobal("window", { lumenDesktop: { freeSpace: async () => 100_000_000 } }); const w = using("x"); w.sets[0].cards[0].termImage = "data:image/png;base64," + btoa(String.fromCharCode(...A));
    try { await db.save(w); expect(await shown(await sha256(A))).toEqual([...A]); await expect(db.putBlobs(new Map([[await sha256(B), good(B)]]))).rejects.toThrow(/500 MB spare/); } finally { vi.unstubAllGlobals(); }
  });
  it("knows when another window has saved since", async () => {
    const a = await sha256(A); expect(await db.isLatest()).toBe(true); const old = db; await restart(); await db.save(using(a));
    expect([await old.isLatest(), await db.isLatest()]).toEqual([false, true]);
  });
  it("has no way to delete a stored file", () => { expect("deleteBlobs" in db).toBe(false); });
  it("stops before writing anything when the disk is nearly full, and says how much is needed", async () => {
    const { a, b, zip } = await pair(), said = vi.fn(); await put(b, png(zip, 3)); await restart(); db.onRepairUnsaved(said);
    vi.stubGlobal("window", { lumenDesktop: { freeSpace: async () => 100_000_000 } }); const writes = vi.spyOn(IDBObjectStore.prototype, "add");
    try {
      expect(await shown(b)).toEqual([...B]); expect(said).toHaveBeenCalledWith(expect.stringMatching(/95 MB free/));
      await expect(db.putBlobs(new Map([[a, good(A)]]))).rejects.toThrow(/95 MB free.*Nothing was stored/); expect(writes).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("saying what a backup left out", () => {
  it("includes a file that a later one repaired", async () => {
    const { a, b, zip } = await pair();
    await put(a, png(new Blob(["gone"]), 9)); await put(b, png(zip, 3)); await restart();
    const { exportBackup } = await import("./backup");
    const whole = await exportBackup(using(a, b)), part = await exportBackup(using(a, "0".repeat(64)));
    expect(whole.missing).toEqual([]); expect(whole.name).toMatch(/^lumen-backup-[\d-]{10}\.lumen\.zip$/);
    expect(part.name).toMatch(/^lumen-backup-[\d-]{10}-incomplete\.lumen\.zip$/); // Never offered as the name of a complete one.
  });
  it("repeats the warning when a failed desktop save falls back to a download", async () => {
    const { backupJob, downloadBackupInstead, downloadCompleteBackup } = await import("./backup-now");
    vi.stubGlobal("window", { lumenDesktop: { saveDownload: () => {} } }); vi.stubGlobal("document", { createElement: () => ({ click() {} }) });
    const lost = await sha256(A), deps = { exportBackup: (await import("./backup")).exportBackup, save: async () => { throw new Error("no room"); }, recordBackup: () => {}, confirmed: () => true, isLatest: async () => true };
    await downloadCompleteBackup(using(lost), deps); downloadBackupInstead();
    await vi.waitFor(() => expect(backupJob.getState()).toMatchObject({ phase: "done", message: expect.stringMatching(/1 file could not be included: the picture on card 1/) }));
    vi.unstubAllGlobals();
  });
  it("exports one set without a lost picture, as a file that opens", async () => {
    const { inlineMedia, readBackup, withoutLost } = await import("./backup"), { backup } = await import("./storage");
    const [a, lost] = await Promise.all([A, B].map(sha256)); await db.putBlobs(new Map([[a, good(A)]]));
    const w = using(a, lost); w.sources = [{ id: "r", title: "Notes", location: "", author: "", kind: "PDF", current: "v1", missing: false, revisions: [{ id: "v1", name: "n.pdf", created: 1, modified: 1, text: "Read me.", original: "lumen-blob:" + "0".repeat(64) }] }] as never;
    const file = withoutLost(await inlineMedia(w));
    expect(file.lost).toBe(2);
    const back = await readBackup(new Blob([JSON.stringify(backup(file.w))]));
    expect(back.workspace.sets[0].cards.map(c => !!c.termImage)).toEqual([true, false]);
  });
});
