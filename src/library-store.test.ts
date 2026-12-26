import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLibrary, NEWER_ELSEWHERE, STOPPED, type LibraryView } from "./library-store";
import { blank, newSet, type Note, type Workspace } from "./model";

const note = (id: string, body = id) => ({ id, title: id, body, updated: 1 }) as unknown as Note;
const add = (id: string) => (w: Workspace) => ({ ...w, notes: [...w.notes, note(id)] });
const retitle = (title: string) => (w: Workspace) => ({ ...w, sets: [{ ...w.sets[0], title }] });
const ids = (w: Workspace | null) => w?.notes.map((n) => n.id).join();
function open() {
  const disk: Workspace[] = [], said: string[] = []; let fault: Error | undefined, view!: LibraryView;
  const lib = createLibrary({ save: async (w) => { if (fault) throw fault; disk.push(w); }, show: (v) => { view = v; }, say: (m) => said.push(m), behind: (e) => (e as Error).message === "stale" });
  lib.start({ ...blank(), sets: [{ ...newSet("S"), id: "s" }] });
  return { lib, disk, said, get view() { return view; }, breaks: (e?: Error) => { fault = e; } };
}
const settle = async (ms = 300) => { await vi.advanceTimersByTimeAsync(ms); };
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

describe("the one place that saves", () => {
  it("writes quick changes together, and says Saved only once they're written", async () => {
    const t = open(); t.lib.change(add("a")); t.lib.change(add("b")); expect(t.view.status).toBe("Saving…"); expect(t.disk).toHaveLength(0);
    await settle(); expect(t.disk.map(ids)).toEqual(["a,b"]); expect(t.view.status).toBe("Saved on this device"); expect(t.lib.unsaved()).toBe(false);
  });
  it("writes slow work at once", async () => { const t = open(); t.lib.change(add("a"), { now: true }); await settle(0); expect(t.disk.map(ids)).toEqual(["a"]); });
  it("keeps everything through a full disk, in order, and saves by itself once there's room", async () => {
    const t = open(); t.breaks(new Error("no room")); t.lib.change(add("a")); await settle(); expect(t.view.status).toMatch(/^Not saved/); expect(t.view.storageError).toBe("no room"); expect(t.lib.unsaved()).toBe(true);
    t.lib.change(add("b")); const c = t.lib.change(add("c"), { undo: "separate" })!; await settle(); expect(t.lib.revert(c)).toBe("done"); await settle();
    t.breaks(); await settle(60_000); expect(t.disk.map(ids)).toEqual(["a,b"]); expect(t.view.status).toBe("Saved on this device"); expect(t.view.storageError).toBe("");
  });
  it("stops for good when another window saved newer work", async () => {
    const t = open(); t.breaks(new Error("stale")); t.lib.change(add("a")); await settle(); t.breaks(); const seen = t.view.w!; t.lib.change(add("b")); const went = t.lib.fromScreen(seen, add("c")(seen)).went; void t.lib.write(); await settle(200_000);
    expect(t.disk).toHaveLength(0); expect(t.view).toMatchObject({ stopped: true, storageError: NEWER_ELSEWHERE }); expect(ids(t.view.w)).toBe("a"); expect(went).toBe(false); expect(t.lib.unsaved()).toBe(true);
    // An edit it can't keep is refused out loud, never shown as if it went.
    expect(t.said).toEqual([STOPPED, STOPPED]);
  });
  it("puts words still being typed into the draft before it stops", async () => {
    const t = open(); vi.stubGlobal("document", { activeElement: { blur: () => t.lib.change(add("typed")) } });
    try { t.breaks(new Error("stale")); t.lib.change(add("a")); await settle(); expect(ids(t.view.w)).toBe("a,typed"); expect(t.said).toEqual([]); } finally { vi.unstubAllGlobals(); }
  });
  it("never saves after the library couldn't be read", async () => { const t = open(); t.lib.start(blank(), "broken"); t.lib.change(add("a")); await settle(100_000); expect(t.disk).toHaveLength(0); expect(t.view.storageError).toBe("broken"); });
  it("saves nothing and says why when an action no longer fits", () => { const t = open(), before = t.view.w; t.lib.act(() => { throw new Error("The note is gone."); }); expect(t.view.w).toBe(before); expect(t.said).toEqual(["The note is gone."]); });
  it("refuses an older screen's edit of something changed since, and names it", () => {
    const t = open(), seen = t.view.w!; t.lib.change(retitle("Newer")); t.lib.fromScreen(seen, retitle("Older")(seen)); expect(t.view.w!.sets[0].title).toBe("Newer"); expect(t.said[0]).toContain("“Newer”");
    t.lib.fromScreen(seen, add("kept")(seen)); expect(ids(t.view.w)).toBe("kept"); expect(t.view.w!.sets[0].title).toBe("Newer");
  });
});
describe("Undo", () => {
  it("joins typing, but not two different things typed quickly", () => {
    const t = open(), a = t.lib.change(retitle("x")), b = t.lib.change(retitle("xy")); expect(b).toBe(a);
    const c = t.lib.change((w) => ({ ...w, preferences: { ...w.preferences, goal: 9 } })); expect(c).not.toBe(a); t.lib.revert(c!); expect(t.view.w!.sets[0].title).toBe("xy");
  });
  it("never takes a note saved since with it", () => { const t = open(), a = t.lib.change(retitle("x"))!; t.lib.change(add("a"), { undo: "leave" }); expect(t.lib.revert(a)).toBe("done"); expect(ids(t.view.w)).toBe("a"); expect(t.view.w!.sets[0].title).toBe("S"); });
  it("does only its own step", () => { const t = open(), a = t.lib.change(retitle("x"), { undo: "separate" })!; t.lib.change(add("a"), { undo: "separate" }); expect(t.lib.revert(a)).toBe("gone"); expect(t.view.w!.sets[0].title).toBe("x"); });
  it("says when later work is in the way, and changes nothing", () => { const t = open(), a = t.lib.change(retitle("x"), { undo: "separate" })!; t.lib.change(retitle("y"), { undo: "leave" }); expect(t.lib.revert(a)).toBe("touched"); expect(t.view.w!.sets[0].title).toBe("y"); expect(t.view.undoId).toBeUndefined(); });
  it("ends when an answer is recorded", () => { const t = open(); t.lib.change(retitle("x")); t.lib.change(add("evidence"), { undo: "end" }); expect(t.view.undoId).toBeUndefined(); });
});
