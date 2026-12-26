import { beforeEach, expect, it, vi } from "vitest";

/** The browser's lock, for one name: held until its page goes away. */
function browser() {
  const queue: (() => void)[] = []; let holder: object | undefined;
  const page = () => { const me = {}; let mine: (() => void)[] = [];
    const locks = { request: (_: string, a: any, b?: any) => new Promise((ok, no) => { const run = b ?? a, start = () => { holder = me; Promise.resolve(run({})).then(ok); }, signal: AbortSignal | undefined = b ? a.signal : undefined;
      if (!holder) return start(); queue.push(start); mine.push(start); signal?.addEventListener("abort", () => { const i = queue.indexOf(start); if (i >= 0) { queue.splice(i, 1); no(new Error("aborted")); } }); }) } as unknown as LockManager;
    return { locks, close: () => { for (const q of mine) { const i = queue.indexOf(q); if (i >= 0) queue.splice(i, 1); } mine = []; if (holder === me) { holder = undefined; queue.shift()?.(); } } }; };
  return page;
}
const load = async () => { vi.resetModules(); return import("./owner"); };
beforeEach(() => vi.useRealTimers());
it("lets the first window save and the second only read", async () => {
  const page = browser(), a = page(), b = page(), A = await load(), B = await load();
  expect(await A.claimLibrary(a.locks, false, 20)).toBe("saves"); expect(await B.claimLibrary(b.locks, false, 20)).toBe("reads");
  expect([A.readsOnly(), B.readsOnly()]).toEqual([false, true]);
});
it("tells the second window when the first one closes, but keeps it reading until it starts again", async () => {
  const page = browser(), a = page(), b = page(), A = await load(), B = await load(); await A.claimLibrary(a.locks, false, 20); await B.claimLibrary(b.locks, false, 20);
  const told = vi.fn(); B.whenFree(told); expect(told).not.toHaveBeenCalled(); a.close(); expect(told).toHaveBeenCalledOnce(); expect(B.readsOnly()).toBe(true);
  const late = vi.fn(); B.whenFree(late); expect(late).toHaveBeenCalledOnce();
});
it("waits out a page that is still going away", async () => { const page = browser(), a = page(), b = page(), A = await load(), B = await load(); await A.claimLibrary(a.locks, false, 20); const asking = B.claimLibrary(b.locks, false, 500); setTimeout(a.close, 20); expect(await asking).toBe("saves"); });
it("reads only when a browser can't promise one window, but not in the desktop app", async () => { const A = await load(); expect(await A.claimLibrary(null, false)).toBe("reads"); const B = await load(); expect(await B.claimLibrary(null, true)).toBe("saves"); });
