import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { demo } from "./demo";
import { blank } from "./model";

// Each import after resetModules is a separate "tab" with its own db handle and
// generation counter, sharing one IndexedDB.
async function tab() {
  vi.resetModules();
  return import("./storage");
}
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
const titled = (title: string) => {
  const w = blank();
  w.notes = [];
  w.sets = [{ ...demo().sets[0], title }];
  return w;
};

describe("save/load generation guard (F32)", () => {
  it("refuses a save from a tab whose workspace is older than the stored one", async () => {
    const a = await tab();
    expect(await a.load()).toBeNull();
    await a.save(titled("A1"));
    const b = await tab();
    expect((await b.load())?.sets[0].title).toBe("A1");
    await b.save(titled("B1"));
    await expect(a.save(titled("A2"))).rejects.toThrow(/Another tab/);
    const c = await tab();
    expect((await c.load())?.sets[0].title).toBe("B1");
  });
  it("lets one tab save repeatedly", async () => {
    const a = await tab();
    await a.load();
    for (const t of ["1", "2", "3"]) await a.save(titled(t));
    expect((await (await tab()).load())?.sets[0].title).toBe("3");
  });
});

describe("fresh-profile seeding race (F33)", () => {
  it("reproduces the race with load-then-save", async () => {
    const a = await tab(),
      b = await tab();
    const [la, lb] = await Promise.all([a.load(), b.load()]);
    expect(la).toBeNull();
    expect(lb).toBeNull();
    await a.save(titled("A"));
    await expect(b.save(titled("B"))).rejects.toThrow(/Another tab/);
  });
  it("gives both tabs the winner's workspace", async () => {
    const a = await tab(),
      b = await tab();
    const [wa, wb] = await Promise.all([
      a.loadOrSeed(() => titled("seed A")),
      b.loadOrSeed(() => titled("seed B")),
    ]);
    expect(wa.sets[0].title).toBe(wb.sets[0].title);
    const stored = await (await tab()).load();
    expect(stored?.sets[0].title).toBe(wa.sets[0].title);
    // The loser can keep saving: its generation matches the winner's write.
    const loser = wa.sets[0].title === "seed A" ? b : a;
    await loser.save(titled("after race"));
    expect((await (await tab()).load())?.sets[0].title).toBe("after race");
  });
});
