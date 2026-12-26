import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { finishGuideImport } from "./guide";
import { createLibrary } from "./library-store";
import { blank, newSet, type Workspace } from "./model";
import type { StudySheet } from "./study-sheet";

const sheet: StudySheet = JSON.parse(readFileSync("studio/examples/counting-demo.sheet.json", "utf8"));
const earlier = { ...sheet, id: "earlier-guide", title: "Earlier guide" };

function library() {
  let disk = blank();
  const store = createLibrary({ save: async (w) => { disk = w; }, show: () => {}, say: () => {}, behind: () => false });
  store.start(disk);
  return { store, saved: () => disk };
}

function finish(store: ReturnType<typeof createLibrary>, incoming: StudySheet, seen: Workspace = store.view().w!) {
  return finishGuideImport((apply) => store.change(apply, { undo: "separate" }), seen, incoming, {}).text;
}

it("applies a pending same-guide reimport after Undo and keeps earlier work through both undos", async () => {
  const { store, saved } = library();
  store.change((w) => ({ ...w, sets: [newSet("Unrelated edit")] }));
  finish(store, earlier);
  finish(store, sheet);
  await store.write();

  const seen = store.view().w!;
  const finishPendingRead = () => finish(store, sheet, seen);
  expect(store.revert(store.view().undoId!)).toBe("done");
  expect(store.view().w?.guides?.map((guide) => guide.id)).toEqual([earlier.id]);

  expect(finishPendingRead()).toBe(`Imported "${sheet.title}".`);
  await store.write();
  expect(saved().guides?.map((guide) => guide.id)).toEqual([earlier.id, sheet.id]);
  expect(saved().sets.map((set) => set.title)).toEqual(["Unrelated edit"]);

  expect(store.revert(store.view().undoId!)).toBe("done");
  await store.write();
  expect(saved().guides?.map((guide) => guide.id)).toEqual([earlier.id]);
  expect(saved().sets.map((set) => set.title)).toEqual(["Unrelated edit"]);
});

it("reports an existing guide as a no-op and leaves its original Undo intact", async () => {
  const { store, saved } = library();
  expect(finish(store, sheet)).toBe(`Imported "${sheet.title}".`);
  const step = store.view().undoId;
  expect(finish(store, sheet)).toContain("Nothing was added.");
  expect(store.view().undoId).toBe(step);
  expect(store.revert(step!)).toBe("done");
  await store.write();
  expect(saved().guides ?? []).toEqual([]);
});

it("reports a refused import even when its prospective result was computed", () => {
  const { store } = library();
  expect(() => finishGuideImport((apply) => {
    apply(store.view().w!);
    return undefined;
  }, store.view().w!, sheet, {})).toThrow("Guide not imported.");
  expect(store.view().w?.guides ?? []).toEqual([]);
});

it("refuses a late revision when another revision became current during the read", async () => {
  const { store, saved } = library();
  finish(store, sheet);
  const seen = store.view().w!;
  finish(store, { ...sheet, title: "Newer revision" });
  expect(() => finish(store, { ...sheet, title: "Late revision" }, seen)).toThrow("changed while the file was being read");
  await store.write();
  expect(saved().guides?.[0].title).toBe("Newer revision");
});

it("finishes a second import of a newer version after Undo took the first one back", async () => {
  const { store, saved } = library(), newer = { ...sheet, title: "Newer version" };
  finish(store, sheet);
  finish(store, newer);
  const seen = store.view().w!;
  expect(store.revert(store.view().undoId!)).toBe("done");
  expect(store.view().w?.guides?.[0].title).toBe(sheet.title);

  finish(store, newer, seen);
  await store.write();
  expect(saved().guides?.[0].title).toBe("Newer version");
  expect(store.revert(store.view().undoId!)).toBe("done");
  expect(store.view().w?.guides?.[0].title).toBe(sheet.title);
});

it("says to pick the file again and adds neither guide nor review when it refuses", () => {
  const { store } = library(), review = { name: "review.md", text: "SYNTHETIC review" };
  finish(store, sheet);
  const seen = store.view().w!;
  finish(store, { ...sheet, title: "Newer version" });
  const before = store.view().w, late = () => finishGuideImport((apply) => store.change(apply, { undo: "separate" }), seen, { ...sheet, title: "Late" }, { review });
  expect(late).toThrow("pick the file again");
  expect(store.view().w).toBe(before);
});
