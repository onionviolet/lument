import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "./library-store";
import { blank, type Note, type Workspace } from "./model";
import { leave, onLeaving, type Leaving } from "./quit";
import { holdsQuit, slowJobsRunning } from "./slow-jobs";

const add = (id: string) => (w: Workspace) => ({ ...w, notes: [...w.notes, { id, title: id, body: id, updated: 1 } as unknown as Note] });
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
function open() {
  let fault: Error | undefined, writes = 0; const quit = vi.fn(), asked: Leaving[] = [], answers: ("stay" | "again" | "leave")[] = [];
  const lib = createLibrary({ save: async () => { writes++; if (fault) throw fault; }, show: () => {}, say: () => {}, behind: () => false }); lib.start(blank());
  onLeaving((first) => { if (first && lib.unsaved()) void lib.write(); const slow = slowJobsRunning(); return { clear: !lib.unsaved() && !slow, failed: lib.view().storageError, lost: lib.lost() }; });
  return { lib, quit, asked, answers, breaks: (e?: Error) => { fault = e; }, get writes() { return writes; }, go: () => leave(quit, async (at) => { asked.push(at); return answers.shift() ?? "stay"; }) };
}
describe("quitting", () => {
  it("quits at once when all is saved, and after the save when it isn't", async () => {
    const t = open(); await t.go(); expect(t.quit).toHaveBeenCalledTimes(1); t.lib.change(add("a")); void t.go(); await wait(200); expect(t.quit).toHaveBeenCalledTimes(2); expect([t.writes, t.asked]).toEqual([1, []]);
  });
  it("on a full disk asks once, says what would be lost, and lets someone leave", async () => {
    const t = open(); t.breaks(new Error("The disk is full.")); t.lib.change(add("Cells")); t.answers.push("stay"); void t.go(); await wait(3000);
    expect(t.quit).not.toHaveBeenCalled(); expect(t.asked).toEqual([{ clear: false, failed: "The disk is full.", lost: "“Cells”" }]); expect(t.writes, "no burst of tries").toBe(1); expect(t.lib.unsaved()).toBe(true);
    t.answers.push("leave"); void t.go(); await wait(3000); expect(t.quit).toHaveBeenCalledTimes(1);
  });
  it("tries again when asked, and quits if there's room by then", async () => {
    const t = open(); t.breaks(new Error("full")); t.lib.change(add("a")); t.answers.push("again"); void t.go(); await wait(400); t.breaks(); await wait(2000); expect(t.asked).toHaveLength(1); expect(t.quit).toHaveBeenCalledTimes(1); expect(t.lib.unsaved()).toBe(false);
  });
  it("waits for a capture that is still being prepared, and saves what it adds", async () => {
    const t = open(); void holdsQuit((async () => { await new Promise((ok) => setTimeout(ok, 1000)); t.lib.change(add("capture")); })()); void t.go(); await wait(900); expect(t.quit).not.toHaveBeenCalled(); await wait(1500); expect(t.quit).toHaveBeenCalledTimes(1); expect(t.lib.unsaved()).toBe(false); expect(t.lib.view().w!.notes).toHaveLength(1);
  });
  it("lets go again after work that fails", async () => { await holdsQuit(Promise.reject(new Error("x"))).catch(() => {}); await wait(1); expect(slowJobsRunning()).toBe(false); });
  it("names a few things and counts the rest", () => { const t = open(); for (const n of ["A", "B", "C", "D", "E"]) t.lib.change(add(n)); expect(t.lib.lost()).toBe("“A”, “B”, “C” and 2 more"); });
});

it("redraws the pages for a keystroke once, and once more when it is saved, not when the save starts", async () => {
  const shown: string[] = [], lib = createLibrary({ save: async () => {}, show: (v) => { shown.push(v.status); }, say: () => {}, behind: () => false }); lib.start(blank()); shown.length = 0;
  lib.change(add("a")); await wait(1000); expect(shown).toEqual(["Saving…", "Saved on this device"]); lib.change(add("b")); await wait(1000); expect(shown).toHaveLength(4); expect(lib.view().w!.notes).toHaveLength(2);
});
