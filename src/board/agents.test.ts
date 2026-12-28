import { describe, expect, it } from "vitest";
import { allowed, readComments, readQuestions, request } from "./agents";

const text = "The door closes at nine. Late guests ring the bell twice.";
const wrap = (questions: unknown[]) => "Here you go:\n```json\n" + JSON.stringify({ questions }) + "\n```";

describe("what is sent", () => {
  it("holds the pointed card, the marked words and what was typed, and nothing else", () => {
    const { words, rules } = request("ask", [{ title: "House rules", quote: "ring the bell twice", text }], "Why twice?", "full");
    expect(words).toBe(`<card title="House rules">\n${text}\n</card>\nMarked words: “ring the bell twice”\n\nThe learner says: Why twice?`);
    expect(rules).not.toMatch(/feedback only/);
  });
  it("sends the part of a long card around the marked words", () => {
    const { words } = request("explain", [{ title: "Long", quote: "HERE", text: "a".repeat(20_000) + "HERE" + "b".repeat(20_000) }], "", "full");
    expect(words.length).toBeLessThan(6200);
    expect(words).toContain("aHEREb");
    expect(words).toContain(`part="yes"`);
  });
  it("offers no answers on a feedback board, and nothing with AI off", () => {
    expect(["hint", "explain", "test", "check", "ask", "comment"].filter((v) => allowed(v as never, "feedback"))).toEqual(["hint", "test", "check", "comment"]);
    expect(allowed("hint", "off")).toBe(false);
    expect(request("comment", [{ title: "Draft", text, mine: true }], "", "feedback").rules).toMatch(/feedback only/);
  });
});
describe("what comes back", () => {
  const good = { quote: "late guests ring the bell twice", ask: "What do late guests do?", options: ["Knock", "Ring twice", "Wait"], answer: "ring twice", why: "It says so." };
  it("keeps questions whose sentence is in the text, with the text's own wording", () => {
    const { questions, left } = readQuestions(wrap([good, { ...good, quote: "Early guests knock." }, { ...good, answer: "Shout" }, { ...good, options: ["A", "a"], answer: "A" }]), text);
    expect(left).toBe(3);
    expect(questions).toEqual([{ ...good, quote: "Late guests ring the bell twice", answer: "Ring twice" }]);
  });
  it("refuses a typed question that gives its answer away", () => {
    expect(readQuestions(wrap([{ quote: "The door closes at nine.", ask: "Does it close at nine?", answer: "nine" }]), text).questions).toEqual([]);
    expect(readQuestions(wrap([{ quote: "The door closes at nine.", ask: "When does it close?", answer: "nine" }]), text).questions).toHaveLength(1);
  });
  it("says so when the answer has another form", () => {
    expect(() => readQuestions("I can't do that.", text)).toThrow(/form Lumen can use/);
    expect(() => readComments("{not json}", text)).toThrow(/form Lumen can use/);
  });
  it("puts a comment on words that are in the draft", () => {
    expect(readComments(JSON.stringify({ comments: [{ quote: "at nine", comment: "Every day?" }, { quote: "at ten", comment: "?" }] }), text)).toEqual([{ quote: "at nine", comment: "Every day?" }]);
  });
});
