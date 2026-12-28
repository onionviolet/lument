import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideSheetProblems, importGuide } from "./guide";
import { checkFor, GUIDE_EXAMPLE, guideFromText, guideSummary } from "./guide-from-text";
import { blank } from "./model";
import { NOT_WRITTEN } from "./study-sheet";

const make = (text: string, name = "review.md") => { const s = guideFromText(text, { name }); expect(guideSheetProblems(s)).toEqual([]); return s; };

describe("a guide from an ordinary review sheet", () => {
  it("reads the shape it shows as an example", () => {
    const s = make(GUIDE_EXAMPLE), [a, b] = s.questions;
    expect([s.title, s.styles.map((x) => x.name), s.styles[0].lesson.idea]).toEqual(["Unit 4 review", ["Remainders"], "The remainder is what is left after dividing."]);
    expect(a.steps).toHaveLength(3); expect(a.check).toEqual({ kind: "numeric", answer: 4, key: "printed" });
    expect(b.collected).toBe(true); expect(b.check).toBeUndefined(); expect(b.steps).toEqual([]);
    expect(make("```markdown\n" + GUIDE_EXAMPLE + "\n```\n")).toEqual(s);
    expect(guideSummary(s)).toBe("2 questions, 1 with an answer to check, 1 with worked steps, 1 to hand in, left unsolved");
  });
  it("takes the answers printed at the end, adds none, and never solves what is handed in", () => {
    const s = make(readFileSync("studio/examples/number-theory-review.md", "utf8"));
    expect(s.questions.map((q) => q.id)).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9"]);
    expect(s.questions.filter((q) => q.check).map((q) => q.id)).toEqual(["Q2"]);
    expect(s.questions.filter((q) => q.collected).map((q) => q.id)).toEqual(["Q8"]);
    expect(s.questions[0].steps).toEqual([NOT_WRITTEN]);
  });
  it("reads plain text with Q numbers, options, a solution and an answer key", () => {
    const s = make("Biology quiz\n\nQ1. Which part makes ATP?\na) nucleus\nb) mitochondrion\nQ2) Why is the sky blue?\nSolution: Short waves scatter more.\nSo blue reaches the eye from everywhere.\n\nAnswer key\n1. b\n2. Because short wavelengths scatter far more strongly in air than long ones do.", "quiz.txt");
    const [a, b] = s.questions;
    expect(a.prompt).toBe("Which part makes ATP?\na) nucleus\nb) mitochondrion"); expect(a.check).toEqual({ kind: "text", accepted: ["b"], key: "printed" });
    expect(b.check).toBeUndefined(); expect(b.steps.at(-1)).toMatch(/^Answer: Because short/); expect(b.steps).toHaveLength(3);
  });
  it("reads questions written as headings, numbered steps, and choices in bullets", () => {
    const s = make("## 1. Remainders\n1. One?\nSolution:\n1. Start here.\n2. Then this.\n2. Which is prime?\n- 4\n- 5\n- 9\nAnswer: 5\n### 3. What is a set?\n### Question 4\nName one.\n## Answer Key\n## 3. a collection");
    expect(s.styles.map((x) => x.name)).toEqual(["1. Remainders"]); expect(s.questions.map((q) => q.id)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    expect(s.questions[0].steps).toEqual(["Start here.", "Then this."]); expect(s.questions[1].prompt).toBe("Which is prime?\n• 4\n• 5\n• 9"); expect(s.questions[1].check).toMatchObject({ answer: 5 });
    expect(s.questions[2].check).toMatchObject({ accepted: ["a collection"] }); expect(s.questions[3].prompt).toBe("Name one.");
  });
  it("tells a numbered part from a numbered question", () => {
    const parts = (t: string) => { const s = make(t); return [s.styles.map((x) => x.name), s.questions.map((q) => q.id)]; };
    expect(parts("# T\n## 1. Limits\n1. One\n2. Two\n## 2. Slopes\n3. Three")).toEqual([["1. Limits", "2. Slopes"], ["Q1", "Q2", "Q3"]]);
    expect(parts("# T\n## A\n1. One\n## 2. Name a prime\n3. Three")).toEqual([["A"], ["Q1", "Q2", "Q3"]]);
  });
  it("doesn't guess which question 1 an answer at the end belongs to", () => {
    const s = make("# T\n## A\n1. One?\n## B\n1. Two?\n## Answers\n1. 5");
    expect(s.questions.map((q) => [q.id, q.check])).toEqual([["Q1", undefined], ["Q1.2", undefined]]);
  });
  it("leaves numbers inside code and answers alone", () => {
    const s = make("1. What does this print?\n```\n1. not a question\n# not a heading\n```\nAnswer: 1. not a question");
    expect(s.questions).toHaveLength(1);
  });
  it("says what is missing when there are no questions", () => { expect(() => guideFromText("Just a paragraph about whales.", { name: "a.txt" })).toThrow(/No numbered questions found/); });
  it("knows what can be checked", () => {
    expect(checkFor("−1,250.5")).toMatchObject({ kind: "numeric", answer: -1250.5 }); expect(checkFor("x^2 - 3x - 10")).toMatchObject({ kind: "expression" });
    expect(checkFor("photosynthesis or light reaction")).toMatchObject({ accepted: ["photosynthesis or light reaction", "photosynthesis", "light reaction"] });
    expect(checkFor("It depends on how the word is used by the author in the second half")).toBeUndefined();
  });
  it("comes in as a new version when the same sheet is brought in again with changes", () => {
    const one = importGuide(blank(), make("# T\n1. One?")), two = importGuide(one.workspace, make("# T\n1. One?\n2. Two?"));
    expect([one.status, two.status, two.workspace.guides!.length]).toEqual(["added", "revised", 1]);
  });
});
