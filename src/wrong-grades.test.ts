import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { answerRun, blankFor, checkPractice, gradeChoice, saveCollection, startRun, type ChoiceItem, type QuestionCollection } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { acceptedNow, attempt, grade, makeQuestion, matchAllowed, matchAttempt, matchedNow, numeric } from "./engine";
import { gradeCheck } from "./guide";
import { blank, defaults, newCard, type Card, type Session, type Source, type Workspace } from "./model";

// Each case is one an outside review reproduced: a grade that did not match what the learner said.
const number = (value: string, tolerance: string, more: Partial<ChoiceItem> = {}) => ({ ...blankFor("numeric", { id: "s", revision: "r", title: "Notes", excerpt: "The passage." }), id: "n", prompt: "How much?", explanation: "Because.",
  options: [{ id: "u", text: "m", rationale: "" }], key: [value, tolerance], ...more }) as ChoiceItem;
const says = (value: string, tolerance: string, answer: string) => {
  const inQuiz = gradeChoice(number(value, tolerance), [answer]), inGuide = gradeCheck({ kind: "numeric", answer: Number(value), tolerance: Number(tolerance), key: "computed" }, answer).correct;
  expect(inGuide, `${value} ± ${tolerance}: ${answer}`).toBe(inQuiz);
  return inQuiz;
};

describe("a number is right only within the tolerance its author gave", () => {
  it("takes no other number when the tolerance is zero, however large or small", () => {
    for (const [key, wrong] of [["1e-10", "0"], ["1e-10", "-1e-10"], ["1000000000", "1000000001"], ["1000000000", "1000000000.0000005"], ["1", "1.0000000001"], ["0", "1e-12"], ["-3", "3"]]) expect(says(key, "0", wrong), key + " / " + wrong).toBe(false);
    for (const [key, same] of [["1e-10", "0.0000000001"], ["1000000000", "1e9"], ["2.5", "2.50"], ["0", "-0"], [".5", "0.5"], ["1000000000", "1000000000 m"]]) expect(gradeChoice(number(key, "0"), [same]), key + " / " + same).toBe(true);
    expect(gradeChoice(number("9007199254740993", "0"), ["9007199254740992"])).toBe(false);
    for (const huge of ["1e309", "-1e309"]) for (const t of ["0", "0.5"]) expect(says("1", t, huge), huge).toBe(false);
  });
  it("keeps both ends of a tolerance, and nothing past them", () => {
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      const places = Math.floor(random() * 6), unit = 10 ** Math.floor(random() * 13 - 6), v = Math.round(random() * 1e4), t = 1 + Math.floor(random() * 50), at = (n: number) => `${n}e${Math.round(Math.log10(unit)) - places}`;
      for (const [n, right] of [[v - t, true], [v + t, true], [v, true], [v + t + 1, false], [v - t - 1, false]] as const) expect(says(at(v), at(t), at(n)), `${at(v)} ± ${at(t)}: ${at(n)}`).toBe(right);
    }
    expect(numeric("5e-16", "1e-16", 1e-17)).toBe(false);
    expect(numeric("1.2", "1.1", 0.1)).toBe(true);
  });
  it("takes the plain answer to a key a computer worked out, which carries its rounding", () => {
    for (const [key, right, wrong] of [[0.1 + 0.2, "0.3", "0.30000001"], [1.1 * 3, "3.3", "3.31"], [1 / 3, "0.33333333333333333", "0.3333"]] as const) {
      expect(says(String(key), "0", right), right).toBe(true);
      expect(says(String(key), "0", wrong), wrong).toBe(false);
    }
  });
  it("still takes the same amount in another unit", () => {
    const q = number("0.3", "0", { key: ["0.3", "0", "convert-v1"] });
    expect(gradeChoice(q, ["30 cm"])).toBe(true);
    expect(gradeChoice(q, ["300 mm"])).toBe(true);
    expect(gradeChoice(q, ["30.0000001 cm"])).toBe(false);
  });
  it("opens a backup whose answers were marked by the old rule, and marks no new one by it", async () => {
    const source = { id: "s", kind: "Notes", title: "Notes", location: "", author: "", missing: false, current: "r", revisions: [{ id: "r", text: "The passage.", original: "", name: "n.md", created: 0, modified: 0 }] } as unknown as Source;
    const set = { id: "c", title: "Quiz", updated: 1, items: [number("1000000000", "0", { meta: { status: "reviewed" } })] } as QuestionCollection;
    let w = saveCollection({ ...blank(), sources: [source] } as Workspace, set);
    w = startRun(w, w.questionCollections![0], "practice", w.questionCollections![0].items, 0, 5);
    const run = w.assessmentRuns![0].id, done = checkPractice(answerRun(w, run, "n", ["1000000001"], 6), run, "n", 6);
    expect(done.questionAttempts![0].correct).toBe(false);
    const old = { ...done, questionAttempts: done.questionAttempts!.map(a => ({ ...a, response: ["1000000001"], correct: true })) };
    expect((await readBackup((await exportBackup(old)).blob)).workspace.questionAttempts![0].correct).toBe(true);
    const far = { ...old, questionAttempts: old.questionAttempts.map(a => ({ ...a, correct: true, response: ["2000000000"] })), assessmentRuns: old.assessmentRuns!.map(r => ({ ...r, responses: { n: ["2000000000"] } })) };
    await expect(exportBackup(far).then(b => readBackup(b.blob))).rejects.toThrow();
  });
});

describe("a card's picture is part of what it asks", () => {
  const card = (id: string, term: string, definition: string, more: Partial<Card> = {}): Card => ({ ...newCard(), id, term, definition, ...more });
  const o = { ...defaults, direction: "term" as const, strict: true }, png = (n: string) => `data:image/png;base64,${n}`;
  const animals = [card("c", "Name this animal", "cat", { termImage: png("AAAA") }), card("d", "Name this animal", "dog", { termImage: png("BBBB") }), card("e", "Name this animal", "hound", { termImage: png("BBBB") })];
  const match = (cards: Card[]) => { const questions = cards.map(c => makeQuestion(c, cards, o, "matching")); return { id: "m", mode: "Match", questions, options: o, matched: [], matchOrder: questions.flatMap(q => [q.id + ":p", q.id + ":a"]) } as unknown as Session; };
  it("never takes the answer to another picture, and still takes a second name for the same one", () => {
    const [cat, dog] = animals.map(c => makeQuestion(c, animals, o, "typed"));
    expect(grade(cat, "dog", o)).toBe(false);
    expect(grade(cat, "cat", o)).toBe(true);
    expect(grade(dog, "hound", o)).toBe(true);
    const back = { ...o, direction: "definition" as const }, terms = [card("x", "left", "Which side?", { definitionImage: png("AAAA") }), card("y", "right", "Which side?", { definitionImage: png("BBBB") })];
    expect(grade(makeQuestion(terms[0], terms, back, "typed"), "right", back)).toBe(false);
  });
  it("puts right a session begun before this", () => {
    const old = { ...makeQuestion(animals[0], animals, o, "typed"), accepted: ["cat", "dog", "hound"] };
    expect(grade(acceptedNow(old, animals, o), "dog", o)).toBe(false);
    expect(acceptedNow(old, animals, o).accepted).toEqual(["cat"]);
    const words = makeQuestion(card("p", "bank", "river edge"), [card("q", "bank", "money house")], o, "typed");
    expect(acceptedNow(words, [], o)).toBe(words);
  });
  it("pairs a picture only with its own answer in Match", () => {
    const s = match(animals.slice(0, 2)), [cat, dog] = s.questions;
    expect(matchAllowed(s, cat.id + ":p", dog.id + ":a")).toBe(false);
    expect(matchAllowed(s, cat.id + ":p", cat.id + ":a")).toBe(true);
    const flags = match([card("f", "France", "flag", { definitionImage: png("AAAA") }), card("i", "Italy", "flag", { definitionImage: png("BBBB") })]);
    expect(matchAllowed(flags, flags.questions[0].id + ":p", flags.questions[1].id + ":a")).toBe(false);
  });
  it("lets a Match begun before this be finished: a wrong pair it took comes apart, a right one stays", () => {
    const s = match([animals[0], animals[1], card("w", "Name this animal", "cow", { termImage: png("CCCC") })]), [cat, dog, cow] = s.questions, tile = (q: { id: string }, side: string) => q.id + side;
    const old = { ...s, matched: [tile(cow, ":a"), tile(cow, ":p"), tile(cat, ":p"), tile(dog, ":a")] };
    expect(matchedNow(old).matched).toEqual([tile(cow, ":a"), tile(cow, ":p")]);
    expect(matchAllowed(matchedNow(old), tile(cat, ":p"), tile(cat, ":a"))).toBe(true);
    const fine = { ...s, matched: [tile(cow, ":p"), tile(cow, ":a")] }, over = { ...old, done: true };
    expect(matchedNow(fine)).toBe(fine);
    expect(matchedNow(over)).toBe(over); // A finished game is history.
  });
  it("records the answer that was picked, whichever tile came first", () => {
    const s = match([card("f", "France", "Paris"), card("i", "Italy", "Rome")]), [france, italy] = s.questions;
    for (const [a, b] of [[italy.id + ":a", france.id + ":p"], [france.id + ":p", italy.id + ":a"]]) expect(matchAttempt(s, a, b, 0)).toMatchObject({ cardId: "f", response: "Rome", expected: "Paris", correct: false });
    expect(matchAttempt(s, france.id + ":a", france.id + ":p", 0)).toMatchObject({ response: "Paris", correct: true });
    expect(attempt(france, "Rome", o).correct).toBe(false);
  });
});
