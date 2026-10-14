import { describe, expect, it } from "vitest";
import { cardDemandChanged, editCard } from "./card-demand";
import { createSession, filtered } from "./engine";
import { blank, defaults, newCard, newSet, type Card } from "./model";

const card: Card = {
  ...newCard(),
  id: "synthetic-card",
  revision: 7,
  term: "Greeting",
  definition: "Hello",
  alternatives: ["Hi", "Welcome"],
  termImage: "data:image/png;base64,cHJvbXB0",
  definitionImage: "data:image/png;base64,YW5zd2Vy",
};

const metadataEdits: [keyof Card, Partial<Card>][] = [
  ["tags", { tags: "greetings" }],
  ["notes", { notes: "Practice later" }],
  ["explanation", { explanation: "A friendly greeting" }],
  ["starred", { starred: true }],
  ["sourceId", { sourceId: "synthetic-source" }],
  ["sourceRevision", { sourceRevision: "synthetic-revision" }],
  ["sourcePage", { sourcePage: 2 }],
  ["noteId", { noteId: "synthetic-note" }],
  ["artifactId", { artifactId: "synthetic-artifact" }],
  ["authorship", { authorship: "AI draft" }],
];

describe("card demand revisions", () => {
  it.each(metadataEdits)("preserves revision for %s edits", (_field, patch) => {
    expect(cardDemandChanged(card, { ...card, ...patch })).toBe(false);
    expect(editCard(card, patch)).toEqual({ ...card, ...patch });
  });

  it.each<[keyof Card, Partial<Card>]>([
    ["term", { term: "Farewell" }],
    ["definition", { definition: "Goodbye" }],
    ["alternatives", { alternatives: ["Hi", "Hey"] }],
    ["termImage", { termImage: "data:image/png;base64,bmV3" }],
    ["definitionImage", { definitionImage: "data:image/png;base64,bmV3" }],
    ["termImage", { termImage: undefined }],
    ["definitionImage", { definitionImage: undefined }],
  ])("bumps revision for %s demand edits", (_field, patch) => {
    expect(cardDemandChanged(card, { ...card, ...patch })).toBe(true);
    expect(editCard(card, patch)).toEqual({
      ...card,
      ...patch,
      revision: card.revision + 1,
    });
  });

  it("ignores unchanged values and alternative ordering or duplicates", () => {
    for (const patch of [
      {},
      { term: card.term, definition: card.definition },
      { alternatives: [...card.alternatives] },
      { alternatives: ["Welcome", "Hi", "Hi"] },
    ]) {
      expect(cardDemandChanged(card, { ...card, ...patch })).toBe(false);
      expect(editCard(card, patch).revision).toBe(card.revision);
    }
    const withoutImages = {
      ...card,
      termImage: undefined,
      definitionImage: undefined,
    };
    expect(
      cardDemandChanged(withoutImages, {
        ...withoutImages,
        termImage: "",
        definitionImage: "",
      }),
    ).toBe(false);
  });

  it("preserves exact answer text because strict grading can distinguish it", () => {
    expect(cardDemandChanged(card, { ...card, definition: "hello" })).toBe(
      true,
    );
    expect(
      cardDemandChanged(card, {
        ...card,
        alternatives: ["hi", "Welcome"],
      }),
    ).toBe(true);
  });

  it("bumps once for a mixed patch without mutating the original card", () => {
    const original = structuredClone(card);
    const updated = editCard(card, {
      term: "Farewell",
      definition: "Goodbye",
      notes: "Updated note",
    });
    expect(updated.revision).toBe(card.revision + 1);
    expect(card).toEqual(original);
  });

  it("keeps mastered schedules and open-session revisions for metadata edits", () => {
    const w = blank();
    const set = { ...newSet(), cards: [structuredClone(card)] };
    w.sets = [set];
    w.reviews = [
      {
        cardId: card.id,
        revision: card.revision,
        correct: 6,
        wrong: 0,
        known: 0,
        streak: 6,
        interval: 30,
        due: Date.now() + 30 * 86400000,
        last: Date.now(),
      },
    ];
    const session = createSession(w, [set.id], "Flashcards", defaults);
    const history = structuredClone(w.reviews);
    for (const [, patch] of metadataEdits) {
      set.cards[0] = editCard(set.cards[0], patch);
      expect(
        filtered(w, [set.id], { ...defaults, filter: "unmastered" }),
      ).toEqual([]);
      expect(set.cards[0].revision).toBe(session.questions[0].card.revision);
    }
    set.cards[0] = editCard(set.cards[0], { definition: "Goodbye" });
    expect(
      filtered(w, [set.id], { ...defaults, filter: "unmastered" }),
    ).toEqual(set.cards);
    expect(set.cards[0].revision).toBe(session.questions[0].card.revision + 1);
    expect(session.questions[0].expected).toBe("Hello");
    expect(w.reviews).toEqual(history);
  });
});
