import { describe, expect, it } from "vitest";
import { blank, defaults, newCard, newSet, type Card, type Workspace } from "./model";
import { answerImage, createSession, filtered, grade, makeQuestion, matchAllowed, prompt, promptImage } from "./engine";
import { cardDemandChanged, editCard } from "./card-demand";
import { backup, validate } from "./storage";

const IMG = "data:image/png;base64,iVBORw0KGgo=";
const label = (term: string, x: number, y: number, definition = ""): Card => ({
  ...newCard(),
  term,
  definition,
  definitionImage: IMG,
  hotspot: { x, y },
});

function workspace(cards: Card[]): Workspace {
  return { ...blank(), sets: [{ ...newSet("Heart"), cards }] };
}

describe("diagram labels", () => {
  const labels = [label("Left atrium", 0.7, 0.3), label("Right atrium", 0.3, 0.3), label("Aorta", 0.5, 0.1)];
  const plain = { ...newCard(), term: "Systole", definition: "Contraction phase" };

  it("asks from the diagram and expects the label in either direction", () => {
    for (const direction of ["term", "definition"] as const) {
      const o = { ...defaults, direction };
      expect(prompt(labels[0], o)).toBe("");
      expect(promptImage(labels[0], o)).toBe(IMG);
      expect(answerImage(labels[0], o)).toBeUndefined();
      const q = makeQuestion(labels[0], labels, o, "typed");
      expect(q.expected).toBe("Left atrium");
      expect(grade(q, "left atrium", o)).toBe(true);
      expect(grade(q, "Aorta", o)).toBe(false);
    }
  });

  it("keeps choice questions for labels that share an empty hint", () => {
    const q = makeQuestion(labels[0], [...labels, plain], defaults, "choice");
    expect(q.kind).toBe("choice");
    expect(q.accepted).toEqual(["Left atrium"]);
    // Distractors are other labels, never answers from ordinary cards.
    expect(q.choices).not.toContain("Contraction phase");
    expect(q.choices).toContain("Left atrium");
  });

  it("includes labels without a hint in study, but not ordinary cards without a definition", () => {
    const empty = { ...newCard(), term: "Loose" };
    const w = workspace([...labels, empty]);
    expect(filtered(w, [w.sets[0].id], defaults).map((c) => c.term)).toEqual(["Left atrium", "Right atrium", "Aorta"]);
    expect(createSession(w, [w.sets[0].id], "Learn", defaults).questions).toHaveLength(3);
  });

  it("matches a marker only with its own label", () => {
    const w = workspace(labels);
    const s = createSession(w, [w.sets[0].id], "Match", defaults);
    const of = (term: string) => s.questions.find((q) => q.expected === term)!.id;
    expect(matchAllowed(s, of("Aorta") + ":p", of("Aorta") + ":a")).toBe(true);
    expect(matchAllowed(s, of("Aorta") + ":p", of("Left atrium") + ":a")).toBe(false);
  });

  it("starts a new review record when a marker moves", () => {
    expect(cardDemandChanged(labels[0], { ...labels[0], hotspot: { x: 0.71, y: 0.3 } })).toBe(true);
    expect(editCard(labels[0], { hotspot: { x: 0.1, y: 0.1 } }).revision).toBe(labels[0].revision + 1);
  });

  it("round-trips through a backup and rejects markers off the image", () => {
    const w = workspace(labels);
    expect(validate(backup(w))).toEqual(w);
    const off = workspace([label("Off", 1.2, 0.5)]);
    expect(() => validate(backup(off))).toThrow();
  });
});
