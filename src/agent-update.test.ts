import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type Workspace } from "./model";
import { handleRequest, type Receipt, type RequestContext } from "./agent-requests";

function fixture() {
  let state: Workspace = { ...blank(), sets: [{ ...newSet("Learner set"), id: "target", updated: 100,
    cards: [{ ...newCard(), id: "old", term: "Learner term", definition: "Learner definition" }] }] };
  const context: RequestContext = {
    sets: () => state.sets,
    mutate: async (fn) => { const next = fn(state.sets); state = { ...state, sets: next.sets }; return next.set; },
    saved: async (id, matches) => { const found = state.sets.find((s) => s.id === id); return found && matches(found) ? structuredClone(found) : undefined; },
    done: new Map<string, Receipt>(),
  };
  return { context, read: () => state, edit: (fn: (w: Workspace) => Workspace) => { state = fn(state); } };
}
const request = { version: 1, id: "append-1", kind: "update-set", setId: "target", cards: [{ term: "Agent term", definition: "Agent definition" }] };

describe("background agent set updates", () => {
  it("appends against latest unsaved edits, preserves old card identity/history, and acknowledges durable content", async () => {
    const f = fixture();
    const old = f.read().sets[0].cards[0];
    const history = f.read().reviews;
    f.edit((w) => ({ ...w, notes: [{ id: "learner-note", title: "Unsaved", body: "Keep my text", created: 1, updated: 2, authorship: "learner", reviewed: true }],
      sets: [{ ...w.sets[0], title: "Unsaved learner title", updated: 101, cards: [{ ...old, definition: "Unsaved learner edit" }] }] }));
    const learnerCard = f.read().sets[0].cards[0];
    const receipt = await handleRequest(request, f.context);
    expect(receipt).toMatchObject({ ok: true, kind: "set-updated", setId: "target", title: "Unsaved learner title", cardCount: 2, addedCardCount: 1 });
    expect(f.read().sets[0].cards[0]).toBe(learnerCard);
    expect(f.read().notes[0].body).toBe("Keep my text");
    expect(f.read().reviews).toBe(history);
    expect(f.read().sets[0].cards[1].id).toBe("agent:append-1:card:0");
    expect((await handleRequest(request, f.context))).toMatchObject({ ok: true, repeated: true });
    expect(f.read().sets[0].cards).toHaveLength(2);
  });

  it("recovers a completed append without a receipt map even with the original revision guard", async () => {
    const f = fixture();
    const guarded = { ...request, title: "New title", expectedUpdated: new Date(100).toISOString() };
    expect((await handleRequest(guarded, f.context)).ok).toBe(true);
    f.context.done.clear();
    expect(await handleRequest(guarded, f.context)).toMatchObject({ ok: true, kind: "set-updated", repeated: true });
    expect(f.read().sets[0].cards).toHaveLength(2);
    f.context.done.clear();
    expect((await handleRequest({ ...guarded, cards: [{ term: "Different", definition: "Payload" }] }, f.context)).ok).toBe(false);
    expect(f.read().sets[0].cards).toHaveLength(2);
  });

  it("checks targeted revision against the state at application rather than an older list", async () => {
    const f = fixture();
    const apply = f.context.mutate!;
    f.context.mutate = async (fn) => {
      f.edit((w) => ({ ...w, sets: [{ ...w.sets[0], updated: 101, description: "Concurrent learner draft" }] }));
      return apply(fn);
    };
    expect(await handleRequest({ ...request, expectedUpdated: new Date(100).toISOString() }, f.context)).toMatchObject({ ok: false, error: expect.stringContaining("changed since") });
    expect(f.read().sets[0].cards).toHaveLength(1);
    expect(f.read().sets[0].description).toBe("Concurrent learner draft");
  });

  it("refuses invalid batches, no-ops, missing targets and invalid revision guards without mutation", async () => {
    const f = fixture(), original = f.read();
    for (const patch of [ {}, { cards: [] }, { cards: [{ term: "No definition" }] }, { title: "Learner set" }, { expectedUpdated: "not-a-date", title: "Change" }, { cards: [{ term: "x", definition: "y", id: "overwrite" }] }, { extra: true, title: "Change" } ]) {
      expect((await handleRequest({ version: 1, id: "bad", kind: "update-set", setId: "target", ...patch }, f.context)).ok).toBe(false);
      expect(f.read()).toBe(original);
    }
    expect((await handleRequest({ ...request, setId: "missing" }, f.context)).ok).toBe(false);
    expect(f.context.done.size).toBe(0);
  });

  it("never confirms an update merely because the old set exists in storage", async () => {
    const f = fixture(), durable = structuredClone(f.read().sets[0]);
    f.context.saved = async () => durable;
    expect(await handleRequest(request, f.context)).toMatchObject({ ok: false, error: expect.stringContaining("confirmed in storage") });
    expect(f.context.done.size).toBe(0);
    // A retry while the appended cards are still in memory is safe as well.
    f.context.saved = async (id, matches) => { const stored = f.read().sets.find((s) => s.id === id); return stored && matches(stored) ? stored : undefined; };
    expect(await handleRequest(request, f.context)).toMatchObject({ ok: true, repeated: true });
    expect(f.read().sets[0].cards).toHaveLength(2);
  });

  it("uses stable creation IDs after an acknowledgement interruption and permits metadata-only updates", async () => {
    const f = fixture();
    const create = { version: 1, id: "create-1", kind: "create-set", set: { title: "Background set", cards: [{ term: "A", definition: "B" }] } };
    const first = await handleRequest(create, f.context);
    expect(first).toMatchObject({ ok: true, setId: "agent:create-1:set" });
    f.context.done.clear();
    expect(await handleRequest(create, f.context)).toMatchObject({ ok: true, repeated: true });
    expect(f.read().sets).toHaveLength(2);
    expect(await handleRequest({ version: 1, id: "rename", kind: "update-set", setId: "target", description: "Updated without replacing cards" }, f.context)).toMatchObject({ ok: true, kind: "set-updated", addedCardCount: 0, cardCount: 1 });
  });

  it("normalizes timezone-equivalent ISO revision guards before comparing them", async () => {
    const f = fixture();
    expect(await handleRequest({ ...request, expectedUpdated: "1969-12-31T18:00:00.100-06:00" }, f.context)).toMatchObject({ ok: true, kind: "set-updated" });
    const mismatch = fixture();
    expect(await handleRequest({ ...request, expectedUpdated: "1970-01-01T00:00:00.101Z" }, mismatch.context)).toMatchObject({ ok: false, error: expect.stringContaining("changed since") });
  });

  it("appends and retries a full 20,000-card batch without rescanning every existing card", async () => {
    const f = fixture();
    const original = Array.from({ length: 20_000 }, (_, i) => ({ ...newCard(), id: `existing-${i}`, term: `Old ${i}`, definition: `Original ${i}` }));
    f.edit((w) => ({ ...w, sets: [{ ...w.sets[0], cards: original }] }));
    const large = { ...request, id: "large-append", cards: Array.from({ length: 20_000 }, (_, i) => ({ term: `New ${i}`, definition: `Added ${i}` })) };
    expect(await handleRequest(large, f.context)).toMatchObject({ ok: true, cardCount: 40_000, addedCardCount: 20_000 });
    expect(f.read().sets[0].cards[0]).toBe(original[0]);
    expect(f.read().sets[0].cards[19_999]).toBe(original[19_999]);
    f.context.done.clear();
    expect(await handleRequest(large, f.context)).toMatchObject({ ok: true, repeated: true, cardCount: 40_000 });
  });
});
