import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { exportBackup, readBackup } from "./backup";
import { attempt, createSession, withSession } from "./engine";
import { blank, defaults, newCard, newSet, type Attempt, type Workspace } from "./model";
import { backup, setExport, validate } from "./storage";

const card = { ...newCard(), term: "greeting", definition: "hello" };
const first = { ...newSet("A"), cards: [card] };
const second = { ...newSet("B"), cards: [{ ...card, id: newCard().id }] };
const both = [first.id, second.id];

function study(w: Workspace, response: string, time: number, sets = [first.id], mode: "Flashcards" | "Write" = "Flashcards") {
  const s = createSession(w, sets, mode, defaults);
  const a = { ...attempt(s.questions[0], response, defaults), time };
  return withSession(w, { ...s, attempts: [a] });
}

function imported() {
  const mixed = study({ ...blank(), sets: [first, second] }, "known", 1, both);
  const w = validate(JSON.parse(JSON.stringify(backup(setExport(mixed, first)))));
  expect(w.sessions).toHaveLength(0);
  expect(w.reviews[0].known).toBe(1);
  return w;
}

function edit(w: Workspace, change: Partial<Attempt>, index = 0) {
  const s = w.sessions[index];
  return withSession(w, { ...s, attempts: [{ ...s.attempts[0], ...change }] });
}

describe("known credit after a correction", () => {
  it.each([["learning", "known", 2], ["known", "learning", 1]] as const)(
    "changes %s to %s without losing the imported count",
    (from, to, expected) => {
      const start = imported();
      const answered = study(start, from, 2);
      const corrected = edit(answered, { response: to });
      expect(corrected.reviews[0].known).toBe(expected);
      expect(corrected.reviews).toEqual(study(start, to, 2).reviews);
    },
  );

  it("keeps imported credit when a Write miss is marked correct", () => {
    const answered = study(imported(), "hullo", 2, [first.id], "Write");
    const corrected = edit(answered, { override: true });
    expect(corrected.reviews[0]).toMatchObject({ known: 1, correct: 1, wrong: 0 });
    expect(corrected.sessions[0].attempts[0]).toMatchObject({ correct: false, response: "hullo", override: true });
    expect(edit(corrected, { override: false }).reviews).toEqual(answered.reviews);
  });

  it("keeps checked totals too, even when the typed answer is the word known", () => {
    const w = study({ ...blank(), sets: [first, second] }, "hello", 1, both, "Write");
    const mixed = study(w, "miss", 2, both, "Write");
    const start = setExport(mixed, first);
    const answered = study(start, "known", 3, [first.id], "Write");
    const corrected = edit(answered, { override: true });
    expect(corrected.reviews[0]).toMatchObject({ known: 0, correct: 2, wrong: 1 });
    expect(edit(corrected, { override: false }).reviews).toEqual(answered.reviews);
  });

  it("can repeat and undo a correction without counting the same mark twice", () => {
    const start = study(imported(), "learning", 2);
    const once = edit(start, { response: "known" });
    const twice = edit(once, { response: "known" });
    expect(twice.reviews[0].known).toBe(2);
    expect(twice.reviews).toEqual(once.reviews);
    expect(withSession(twice, start.sessions[0]).reviews).toEqual(start.reviews);
  });

  it.each([true, false])("keeps later credit when editing an earlier answer (imported = %s)", (fromImport) => {
    const start = fromImport ? imported() : { ...blank(), sets: [first] };
    const later = study(study(start, "known", 2), "known", 3);
    const corrected = edit(later, { response: "learning" });
    expect(corrected.reviews[0].known).toBe(fromImport ? 2 : 1);
    expect(corrected.reviews).toEqual(study(study(start, "learning", 2), "known", 3).reviews);
  });

  it("keeps the imported count when the only local answer is removed", () => {
    const start = study(imported(), "known", 2);
    const removed = withSession(start, { ...start.sessions[0], attempts: [] });
    expect(removed.reviews[0].known).toBe(1);
  });

  it("can correct after reopening and reopen the corrected save", async () => {
    globalThis.indexedDB = new IDBFactory();
    vi.resetModules();
    const db = await import("./db");
    await db.load();
    await db.save(study(imported(), "learning", 2));
    vi.resetModules();
    const reopened = await import("./db");
    const corrected = edit((await reopened.load())!, { response: "known" });
    expect(corrected.reviews[0].known).toBe(2);
    await reopened.save(corrected);
    vi.resetModules();
    expect((await (await import("./db")).load())!.reviews).toEqual(corrected.reviews);
  });

  it("restores a partial history from a backup and corrects it once", async () => {
    const mixed = study(study({ ...blank(), sets: [first, second] }, "known", 1, both), "known", 2);
    const restored = (await readBackup((await exportBackup(setExport(mixed, first))).blob)).workspace;
    expect(restored.sessions).toHaveLength(1);
    expect(restored.reviews[0].known).toBe(2);
    const corrected = edit(restored, { response: "learning" });
    expect(corrected.reviews[0].known).toBe(1);
    expect((await readBackup((await exportBackup(corrected)).blob)).workspace.reviews).toEqual(corrected.reviews);
  });

  it("keeps identical cards in two sets separate when correcting a mixed session", () => {
    const start = study({ ...imported(), sets: [first, second] }, "known", 2, [second.id]);
    const mixed = createSession(start, both, "Flashcards", defaults);
    const attempts = mixed.questions.map((q) => attempt(q, "known", defaults));
    const answered = withSession(start, { ...mixed, attempts });
    const changed = [{ ...attempts[0], response: "learning" }, attempts[1]];
    const corrected = withSession(answered, { ...mixed, attempts: changed });
    expect(corrected.reviews).toContainEqual(expect.objectContaining({ cardId: card.id, known: 1 }));
    expect(corrected.reviews).toContainEqual(expect.objectContaining({ cardId: second.cards[0].id, known: 2 }));
  });

  it("counts one shared card revision once across two sets in memory", () => {
    // Backups require unique card IDs, but sessions can refer to the same card from different sets.
    const start = { ...imported(), sets: [first, { ...second, cards: [card] }] };
    const answered = study(study(start, "known", 2), "known", 3, [second.id]);
    const corrected = edit(answered, { response: "learning" });
    expect(corrected.reviews).toHaveLength(1);
    expect(corrected.reviews[0].known).toBe(2);
  });
});
