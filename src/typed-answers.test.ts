import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { answerRun, blankFor, checkPractice, gradeChoice, saveCollection, startRun, type ChoiceFormat, type ChoiceItem, type QuestionCollection } from "./assessment";
import { exportBackup, readBackup } from "./backup";
import { grade, makeQuestion } from "./engine";
import { gradeCheck, gradeTable } from "./guide";
import { blank, defaults, newCard, type Source, type Workspace } from "./model";

const made = (format: ChoiceFormat, more: Partial<ChoiceItem>) => ({ ...blankFor(format, { id: "s", revision: "r", title: "Notes", excerpt: "The passage." }), id: "n", prompt: "Which ___?", explanation: "Because.", ...more }) as ChoiceItem;
const words = (text: string) => made("fill-blank", { options: [{ id: "a", text, rationale: "" }], key: ["a"] });
const blankOf = (text: string) => made("cloze", { rows: [{ id: "b", text: "It is ___", rationale: "" }], options: [{ id: "a", text, rationale: "" }], key: ["b=a"] });
const amount = (value: string, unit: string) => made("numeric", { options: [{ id: "u", text: unit, rationale: "" }], key: [value, "0"] });
/** The same answer in a quiz blank, a cloze, a guide check and a card, which must agree. */
const says = (key: string, typed: string) => {
  const o = { ...defaults, direction: "term" as const, strict: false }, card = { ...newCard(), id: "c", term: "Ask", definition: key };
  const all = [gradeChoice(words(key), [typed]), gradeChoice(blankOf(key), ["b=" + typed]), gradeCheck({ kind: "text", accepted: [key], key: "source" } as never, typed).correct, grade(makeQuestion(card, [card], o, "typed"), typed, o)];
  expect(new Set(all).size, `${key} / ${typed}: ${all}`).toBe(1);
  return all[0];
};

describe("a typed answer", () => {
  it("counts curly quotes and a long minus as the plain ones, both ways", () => {
    for (const [a, b] of [["Hooke's law", "Hooke’s law"], ["-5", "−5"], ["x = -2", "x = −2"], ["-5", "–5"], ["the \"golden\" rule", "the “golden” rule"], ["5 µg", "5 μg"], ["well-being", "well‑being"]]) {
      expect(says(a, b), b).toBe(true);
      expect(says(b, a), a).toBe(true);
    }
    for (const [a, b] of [["-5", "5"], ["Hooke's law", "Hookes law"], ["5", "−5"]]) expect(says(a, b), b).toBe(false);
  });
  it("reads a long minus in every kind of number", () => {
    expect(gradeChoice(amount("-5", "m"), ["−5"])).toBe(true);
    expect(gradeChoice(amount("-5", "m"), ["−5 m"])).toBe(true);
    expect(gradeChoice(amount("1e-3", "m"), ["1e−3"])).toBe(true);
    expect(gradeChoice({ ...amount("-0.3", "m"), key: ["-0.3", "0", "convert-v1"] }, ["−30 cm"])).toBe(true);
    expect(gradeChoice(made("matrix", { options: [{ id: "m", text: "Matrix", rationale: "" }], key: ["1", "2", "-1", "2"] }), ["−1", "2"])).toBe(true);
    expect(gradeChoice(made("plot-points", { options: [{ id: "m", text: "Grid", rationale: "" }], key: ["-1", "2"] }), ["−1", "2"])).toBe(true);
    expect(gradeTable({ head: ["x", "y"], rows: [["a", { ask: -4 }]] } as never, ["−4"]).correct).toBe(true);
  });
  it("keeps capitals where they make another unit", () => {
    for (const [key, wrong] of [["5 mM", "5 mm"], ["5 mm", "5 mM"], ["5 mM", "5 MM"], ["2 M", "2 m"], ["2 M NaCl", "2 m NaCl"], ["10^-3 M", "10^-3 m"], ["3 MW", "3 mW"], ["5 mg", "5 Mg"], ["2 nM", "2 nm"], ["4 mS", "4 ms"], ["6 Nm", "6 nm"], ["8 MB", "8 Mb"], ["mM", "mm"], ["10 µM", "10 µm"], ["3 mol/M", "3 mol/m"]]) expect(says(key, wrong), `${key} / ${wrong}`).toBe(false);
    expect(gradeChoice(amount("5", "mM"), ["5 mm"])).toBe(false);
    expect(gradeChoice(amount("5", "mM"), ["5 mM"])).toBe(true);
    expect(gradeChoice(amount("5", "mM"), ["5"])).toBe(true);
  });
  it("lets ordinary capitals go", () => {
    for (const [key, right] of [["5 mL", "5 ml"], ["5 mL", "5 ML"], ["5 mg", "5 MG"], ["12 mm", "12 MM"], ["24 h", "24 H"], ["30 s", "30 S"], ["6 pm", "6 PM"], ["6 PM", "6 pm"], ["90 kg", "90 KG"], ["100 MHz", "100 mhz"], ["5 kPa", "5 KPA"], ["64 KB", "64 kb"], ["$5M", "$5m"], ["120 mmHg", "120 MMHG"], ["Mitochondria", "mitochondria"], ["DNA", "dna"], ["Mm", "mm"], ["Room 5 Main", "room 5 main"]]) expect(says(key, right), `${key} / ${right}`).toBe(true);
    expect(gradeChoice(amount("5", "mL"), ["5 ml"])).toBe(true);
    expect(gradeChoice(amount("5", "mg"), ["5 MG"])).toBe(true);
  });
  it("leaves exact text exact", () => {
    const q = made("exact-text", { options: [{ id: "a", text: "it's -5", rationale: "" }], key: ["a"] });
    expect(gradeChoice(q, ["it’s −5"])).toBe(false);
    expect(gradeChoice(q, ["it's -5"])).toBe(true);
  });
  it("opens a backup marked by the rule before this one, right or wrong, and no other", async () => {
    const source = { id: "s", kind: "Notes", title: "Notes", location: "", author: "", missing: false, current: "r", revisions: [{ id: "r", text: "The passage.", original: "", name: "n.md", created: 0, modified: 0 }] } as unknown as Source;
    const saved = async (item: ChoiceItem, answer: string, mark: boolean) => {
      let w = saveCollection({ ...blank(), sources: [source] } as Workspace, { id: "c", title: "Quiz", updated: 1, items: [{ ...item, meta: { status: "reviewed" } }] } as QuestionCollection);
      w = startRun(w, w.questionCollections![0], "practice", w.questionCollections![0].items, 0, 5);
      const run = w.assessmentRuns![0].id, done = checkPractice(answerRun(w, run, "n", [answer], 6), run, "n", 6);
      const old = { ...done, questionAttempts: done.questionAttempts!.map(a => ({ ...a, response: [answer], correct: mark })) };
      return (await readBackup((await exportBackup(old)).blob)).workspace.questionAttempts![0].correct;
    };
    expect(await saved(words("5 mM"), "5 mm", true)).toBe(true);
    expect(await saved(words("Hooke's law"), "Hooke’s law", false)).toBe(false);
    expect(await saved(amount("-5", "m"), "−5", false)).toBe(false);
    await expect(saved(words("5 mM"), "6 mM", true)).rejects.toThrow();
    await expect(saved(words("Hooke's law"), "Hooke's law", false)).rejects.toThrow();
  });
});
