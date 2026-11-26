import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { demo } from "./demo";
import { newCard, type Workspace } from "./model";
import { isRef, refHash } from "./media";
import { answerRun, newItem, setRunProgress, startRun, submitRun, validateAssessmentWorkspace } from "./assessment";

// Each import after resetModules is a separate tab sharing one IndexedDB.
async function tab() {
  vi.resetModules();
  return import("./db");
}
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
const png = (n: number) =>
  "data:image/png;base64," +
  btoa(
    String.fromCharCode(...Array.from({ length: n }, (_, i) => (i * 7) & 255)),
  );
const pdf = "data:application/pdf;base64," + btoa("%PDF-1.4 synthetic bytes");
function quizWorkspace() {
  const w = demo();
  const q = {
    ...newItem({ id: "fixture-source", revision: "r1", title: "Synthetic colors", excerpt: "Red is warm." }),
    prompt: "Which color is warm?",
    options: [{ id: "red", text: "Red", rationale: "Warm." }, { id: "blue", text: "Blue", rationale: "Cool." }],
    key: ["red"],
  };
  const c = { id: "fixture-quiz", title: "Synthetic quiz", items: [q], updated: 100 };
  const state = startRun({ ...w, questionCollections: [c] }, c, "test", [q], 1, 100);
  return { state, run: state.assessmentRuns![0], q };
}
function v1Workspace(): Workspace {
  const w = demo();
  const card = {
    ...newCard(),
    term: "pictured",
    definition: "x",
    definitionImage: png(300),
  };
  w.sets[0] = { ...w.sets[0], cards: [...w.sets[0].cards, card] };
  const r = w.sources[0].revisions[0];
  w.sources[0] = {
    ...w.sources[0],
    revisions: [
      { ...r, id: "rev-pdf", original: pdf },
      ...w.sources[0].revisions,
    ],
  };
  return w;
}
function idb<T>(r: IDBRequest<T>) {
  return new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function v1(): Promise<IDBDatabase> {
  const r = indexedDB.open("lumen-learning", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("workspace");
  return idb(r);
}
async function seedV1(w: Workspace, generation = 5) {
  const d = await v1();
  const tx = d.transaction("workspace", "readwrite");
  tx.objectStore("workspace").put(w, "data");
  tx.objectStore("workspace").put(generation, "generation");
  await new Promise((ok) => (tx.oncomplete = ok));
  d.close();
}
async function readV1() {
  const d = await v1();
  const s = d.transaction("workspace").objectStore("workspace");
  const [data, generation, movedTo] = await Promise.all([
    idb(s.get("data")),
    idb(s.get("generation")),
    idb(s.get("movedTo")),
  ]);
  d.close();
  return { data, generation, movedTo };
}

describe("quiz persistence across interrupted and repeated saves", () => {
  it("serializes overlapping snapshots so returning to a saved response persists", async () => {
    const a = await tab();
    await a.load();
    const { state, run, q } = quizWorkspace();
    await a.save(state);
    const answered = answerRun(state, run.id, q.id, ["red"], 101);
    // Both calls begin before either has completed. The second restores the
    // original run object, which equals the old diff base until the first commits.
    await Promise.all([a.save(answered), a.save(state)]);
    expect((await (await tab()).load())!.assessmentRuns![0].responses).toEqual({});
  });

  it("keeps the last complete run on abort, then retries and resumes without duplicate grading", async () => {
    const a = await tab();
    await a.load();
    const { state, run, q } = quizWorkspace();
    const partial = setRunProgress(answerRun(state, run.id, q.id, ["red"], 101), run.id, { position: 0, flags: [q.id] });
    await a.save(partial);
    const submitted = submitRun(partial, run.id, 102);
    const put = IDBObjectStore.prototype.put;
    let aborted = false;
    const fault = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
      const result = put.call(this, value, key);
      if (!aborted && this.name === "history" && String(key).startsWith("qattempt:")) {
        aborted = true;
        const transaction = this.transaction;
        queueMicrotask(() => transaction.abort());
      }
      return result;
    });
    try {
      await expect(a.save(submitted)).rejects.toThrow(/abort/i);
    } finally {
      fault.mockRestore();
    }
    expect(aborted).toBe(true);
    const restarted = await tab();
    const restored = (await restarted.load())!;
    expect(restored.assessmentRuns).toEqual(partial.assessmentRuns);
    expect(restored.questionAttempts || []).toEqual([]);
    validateAssessmentWorkspace(restored);

    // The failed writer can retry too: an aborted transaction did not advance
    // its generation or diff base. A repeated submit remains the same result.
    await a.save(submitted);
    const resumed = (await restarted.load())!;
    expect(submitRun(resumed, run.id, 103)).toBe(resumed);
    await restarted.save(resumed);
    const final = (await (await tab()).load())!;
    expect(final.assessmentRuns![0]).toMatchObject({ submitted: 102, score: 1, denominator: 1, flags: [q.id], position: 0 });
    expect(final.questionAttempts).toHaveLength(1);
    validateAssessmentWorkspace(final);
  });
});

describe("v1 to v2 migration", () => {
  it("moves media to blobs byte-exactly and leaves v1 data unchanged", async () => {
    const original = v1Workspace();
    await seedV1(original);
    const a = await tab();
    const w = (await a.load())!;
    const img = w.sets[0].cards.at(-1)!.definitionImage!;
    const orig = w.sources[0].revisions[0].original;
    expect(isRef(img) && isRef(orig)).toBe(true);
    const blob = (await a.getBlob(refHash(img)))!;
    const bytes = new Uint8Array(await blob.blob.arrayBuffer());
    expect(btoa(String.fromCharCode(...bytes))).toBe(png(300).split(",")[1]);
    expect(blob.type).toBe("image/png");
    expect((await a.getBlob(refHash(orig)))!.type).toBe("application/pdf");
    // Everything except media fields is identical.
    const { mapMedia } = await import("./media");
    const strip = (x: Workspace) =>
      a.stable(mapMedia(x, (v) => (v ? "media" : v)));
    expect(strip(w)).toBe(strip(original));
    const before = await readV1();
    expect(a.stable(before.data)).toBe(a.stable(original));
    expect(before.movedTo).toBe("lumen-learning-v2");
    expect(a.storageNotice()).toMatch(/upgraded/);
    // A second tab reads v2 without migrating again.
    const b = await tab();
    expect(b.stable(await b.load())).toBe(a.stable(w));
    expect(b.storageNotice()).toBe("");
  });
  it("makes an old-build tab's next v1 save abort", async () => {
    await seedV1(v1Workspace(), 5);
    await (await tab()).load();
    const { generation } = await readV1();
    // The old build compares its own generation (5) with the stored one before writing.
    expect(generation).not.toBe(5);
  });
  it("lets two tabs migrate at once and agree", async () => {
    await seedV1(v1Workspace());
    const a = await tab(),
      b = await tab();
    const [wa, wb] = await Promise.all([a.load(), b.load()]);
    expect(a.stable(wa)).toBe(b.stable(wb));
    expect(a.storageMode()).toBe("v2");
    expect(b.storageMode()).toBe("v2");
  });
  it("falls back to v1 storage when the upgrade cannot be stored", async () => {
    const w = v1Workspace();
    w.reviews = [w.reviews[0], w.reviews[0]].filter(Boolean);
    if (w.reviews.length < 2)
      w.reviews = [
        {
          cardId: "c",
          revision: 1,
          correct: 1,
          wrong: 0,
          known: 0,
          streak: 1,
          due: 1,
          last: 1,
          interval: 1,
        },
        {
          cardId: "c",
          revision: 1,
          correct: 1,
          wrong: 0,
          known: 0,
          streak: 1,
          due: 1,
          last: 1,
          interval: 1,
        },
      ];
    await seedV1(w, 3);
    const a = await tab();
    const loaded = await a.load();
    expect(a.storageMode()).toBe("v1");
    expect(a.storageNotice()).toMatch(/kept using the previous storage/);
    expect(loaded).toEqual(w);
    await a.save({ ...loaded!, sets: [] });
    expect(((await readV1()).data as Workspace).sets).toEqual([]);
  });
});

describe("v2 diff save", () => {
  it("writes only the changed record", async () => {
    const a = await tab();
    const w = await a.loadOrSeed(demo);
    const puts: string[] = [];
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v: unknown, k?: IDBValidKey) {
      puts.push(this.name + ":" + String(k).split(":")[0]);
      return put.call(this, v, k);
    };
    try {
      await a.save({
        ...w,
        sets: [{ ...w.sets[0], title: "renamed" }, ...w.sets.slice(1)],
      });
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    expect(puts.filter((p) => !p.startsWith("meta:")).sort()).toEqual([
      "objects:set",
    ]);
    expect((await (await tab()).load())!.sets[0].title).toBe("renamed");
  });
  it("round-trips order, deletions and optional fields", async () => {
    const a = await tab();
    const w = await a.loadOrSeed(demo);
    const next: Workspace = {
      ...w,
      sets: [...w.sets].reverse().slice(1),
      artifacts: undefined,
    };
    await a.save(next);
    const b = await tab();
    expect(b.stable(await b.load())).toBe(a.stable(next));
  });
  it("externalizes a data URL that reaches a save", async () => {
    const a = await tab();
    const w = await a.loadOrSeed(demo);
    const card = {
      ...newCard(),
      term: "t",
      definition: "d",
      termImage: png(50),
    };
    await a.save({ ...w, sets: [{ ...w.sets[0], cards: [card] }] });
    const stored = (await (await tab()).load())!;
    expect(isRef(stored.sets[0].cards[0].termImage)).toBe(true);
  });
});
