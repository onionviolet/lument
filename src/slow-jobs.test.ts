import { expect, it } from "vitest";
import { blank, newCard, newSet, type Workspace } from "./model";
import { noticeChange, slowJobsRunning, storeFor, type Place } from "./slow-jobs";

function desk() {
  let w: Workspace = { ...blank(), sets: [{ ...newSet("S"), id: "s", cards: [{ ...newCard(), id: "c" }] }] };
  const to = (next: Workspace) => { const before = w; w = next; noticeChange(before, next); };
  const card = () => w.sets[0]?.cards.find((c) => c.id === "c"), edit = (patch: object) => to({ ...w, sets: w.sets.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c, ...patch })) })) });
  const place: Place<any> = { name: "s/c/front", find: (x) => x.sets[0]?.cards.find((c) => c.id === "c"), part: (c) => c.termImage };
  const pick = (name: string) => { let ok!: () => void, no!: (e: Error) => void; const gate = new Promise<string>((a, b) => { ok = () => a(name); no = b; }); return { done: storeFor(place, () => gate, (ref) => edit({ termImage: ref })), finish: () => ok(), fail: () => no(new Error("full")) }; };
  return { get w() { return w; }, to, card, edit, pick };
}
it("lands, and leaves nothing running", async () => { const d = desk(), a = d.pick("A"); expect(slowJobsRunning()).toBe(true); a.finish(); expect(await a.done).toBe(true); expect(d.card()!.termImage).toBe("A"); expect(slowJobsRunning()).toBe(false); });
it("keeps the picture picked last, whichever is stored first", async () => { const d = desk(), a = d.pick("A"), b = d.pick("B"); b.finish(); await b.done; a.finish(); expect(await a.done).toBe(false); expect(d.card()!.termImage).toBe("B"); });
it("never brings back an earlier pick after the later one is undone", async () => { const d = desk(), a = d.pick("A"), b = d.pick("B"), before = d.w; b.finish(); await b.done; d.to(before); a.finish(); await a.done; expect(d.card()!.termImage).toBeUndefined(); });
it("never brings back an earlier pick when the later one fails", async () => { const d = desk(), a = d.pick("A"), b = d.pick("B"); b.fail(); await expect(b.done).rejects.toThrow("full"); a.finish(); expect(await a.done).toBe(false); });
it("says nothing when a pick that no longer counts fails", async () => { const d = desk(), a = d.pick("A"), b = d.pick("B"); b.finish(); await b.done; a.fail(); expect(await a.done).toBe(false); });
it("ends when the card is deleted, even if the delete is undone", async () => { const d = desk(), a = d.pick("A"), before = d.w; d.to({ ...d.w, sets: [] }); d.to(before); a.finish(); expect(await a.done).toBe(false); expect(d.card()!.termImage).toBeUndefined(); });
it("ends when the picture there is removed", async () => { const d = desk(); d.edit({ termImage: "old" }); const a = d.pick("A"); d.edit({ termImage: undefined }); a.finish(); expect(await a.done).toBe(false); });
it("isn't disturbed by an edit elsewhere on the card", async () => { const d = desk(), a = d.pick("A"); d.edit({ term: "typed meanwhile" }); a.finish(); await a.done; expect(d.card()).toMatchObject({ term: "typed meanwhile", termImage: "A" }); });
