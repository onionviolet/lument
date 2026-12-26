// Marks that the version before December 23, 2026 accepts too, so going back to it stays possible after studying.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { answerRun, asTyped, blankFor, checkPractice, questionReview, saveCollection, startRun, submitRun, type QuestionCollection } from "./assessment";
import { answerReviewCsv } from "./answer-review-csv";
import { exportBackup, readBackup } from "./backup";
import { runLines } from "./emt";
import { blank, type Source, type Workspace } from "./model";
import { merge } from "./storage";
import { FORMATS, gaveBefore, keptAnswer } from "./formats";
import type { ChoiceItem } from "./assessment";
import { markedBefore } from "./typed-text";

const q = (format: string, key: string[], options: string[], rows?: unknown) => ({ id: "q", revision: 1, prompt: "p", format, options: options.map((text, i) => ({ id: "o" + i, text, rationale: "" })), key, rule: "r", explanation: "", hints: [], ...(rows ? { rows } : {}) }) as unknown as ChoiceItem;
const text = (key: string) => q("fill-blank", ["o0"], [key]);
const cases: [string, ChoiceItem, string[], boolean][] = [
  ["a curly quote", text("Hooke's law"), ["Hooke\u2019s law"], true],
  ["a plain quote where the key's is curly", text("Hooke\u2019s law"), ["hooke's  LAW"], true],
  ["a micro sign", text("5 \u03BCg"), ["5 \u00B5g"], true],
  ["capitals that make another unit", text("5 mM"), ["5 mm"], false],
  ["a long minus", q("numeric", ["-5", "0"], ["m"]), ["\u22125 m"], true],
  ["a unit spelled with the other micro", q("numeric", ["5", "0"], ["\u03BCg"]), ["5 \u00B5g"], true],
  ["a number in another unit", q("numeric", ["5", "0"], ["mM"]), ["5 mm"], false],
  ["a number just off", q("numeric", ["0.3", "0"], [""]), ["0.3000000001"], false],
];
it.each(cases)("stores %s so both versions agree", (_n, item, response, right) => {
  expect(FORMATS[item.format].grade(item, response)).toBe(right);
  const kept = keptAnswer(item, response, right); expect(FORMATS[item.format].grade(item, kept)).toBe(right);
  // The older version's own rules, without the leniency this version adds when it reads history.
  if (item.format !== "numeric") expect(markedBefore(() => FORMATS[item.format].grade(item, kept))).toBe(right); else expect(gaveBefore(item, kept, !right)).toBe(false);
});
it("leaves an answer alone when both versions already agree", () => { const r = ["Hooke's LAW "]; expect(keptAnswer(text("Hooke's law"), r, true)).toBe(r); const w = ["no"]; expect(keptAnswer(text("x"), w, false)).toBe(w); });

describe("the mark that isn't shown", () => {
  const source = { id: "s", kind: "Notes", title: "Notes", location: "", author: "", missing: false, current: "r", revisions: [{ id: "r", text: "The passage.", original: "", name: "n.md", created: 0, modified: 0 }] } as unknown as Source;
  const made = (format: "fill-blank" | "cloze", more: Partial<ChoiceItem>) => ({ ...blankFor(format, { id: "s", revision: "r", title: "Notes", excerpt: "The passage." }), id: "n", prompt: "Which ___?", explanation: "Because.", meta: { status: "reviewed" }, ...more }) as ChoiceItem;
  const unit = made("fill-blank", { options: [{ id: "a", text: "5 mM", rationale: "" }], key: ["a"] });
  const begin = (item: ChoiceItem, mode: "practice" | "test") => { const w = saveCollection({ ...blank(), sources: [source] } as Workspace, { id: "c", title: "Quiz", updated: 1, items: [item] } as QuestionCollection); return startRun(w, w.questionCollections![0], mode, w.questionCollections![0].items, 0, 5); };
  const marks = (x: unknown) => (JSON.stringify(x).match(/\u200B/g) ?? []).length;
  it("is added once, however often the answer is marked, backed up, restored and imported", async () => {
    let w = begin(unit, "practice"); const run = w.assessmentRuns![0].id; w = answerRun(w, run, "n", ["5 mm"], 6); w = checkPractice(w, run, "n", 6); w = checkPractice(w, run, "n", 7);
    expect(w.questionAttempts!.map((a) => a.response)).toEqual([["5 mm\u200B"], ["5 mm\u200B"]]); expect(marks(w.assessmentRuns), "never in the run").toBe(0);
    expect(keptAnswer(unit, w.questionAttempts![0].response, false)).toEqual(["5 mm\u200B"]);
    for (let i = 0; i < 3; i++) { const back = (await readBackup((await exportBackup(w)).blob)).workspace; expect(marks(back)).toBe(2); w = merge(blank(), back); expect(marks(w)).toBe(2); }
    expect(w.questionAttempts!.map((a) => asTyped(w.assessmentRuns!.find((r) => r.id === a.runId), a))).toEqual([["5 mm"], ["5 mm"]]);
  });
  it("goes on one blank only, and what was typed comes back exactly", () => {
    const two = made("cloze", { rows: [{ id: "b", text: "It is ___", rationale: "" }, { id: "c", text: "And ___", rationale: "" }], options: [{ id: "a", text: "Hooke's law", rationale: "" }, { id: "z", text: "5 mM", rationale: "" }], key: ["b=a", "c=z"] });
    for (const typed of [["b=Hooke\u2019s  LAW", "c=5 mm"], ["b=hooke\u2019s law", "c=5 mM"]]) { let w = begin(two, "test"); const run = w.assessmentRuns![0].id; w = submitRun(answerRun(w, run, "n", typed, 6), run, 7); const a = w.questionAttempts![0]; expect(marks(a)).toBeLessThanOrEqual(1); expect(asTyped(w.assessmentRuns![0], a)).toEqual(typed); }
  });
  it("changes no mark, schedule or review, and isn't in the answers people export", () => {
    let w = begin(unit, "test"); const run = w.assessmentRuns![0].id; w = submitRun(answerRun(w, run, "n", ["5 mm"], 6), run, 7); const a = w.questionAttempts![0]; expect(marks(a)).toBe(1); expect(FORMATS[unit.format].grade(a.snapshot, a.response)).toBe(FORMATS[unit.format].grade(a.snapshot, ["5 mm"]));
    const plain = { ...w, questionAttempts: [{ ...a, response: ["5 mm"] }] }; expect(questionReview(w, a.snapshot, 9)).toEqual(questionReview(plain, a.snapshot, 9)); expect(runLines(w, w.assessmentRuns![0])).toEqual(runLines(plain, plain.assessmentRuns![0]));
    const csv = answerReviewCsv(w.assessmentRuns![0], runLines(w, w.assessmentRuns![0]).map((line, index) => ({ line, index, response: asTyped(w.assessmentRuns![0], a) }) as never)); expect(csv).toContain("5 mm"); expect(marks(csv)).toBe(0);
  });
  it("leaves a written answer's own marking alone", () => { const own = { runId: "x", snapshot: { ...unit, id: "n" }, response: ["words", "marked", "1"], correct: true } as never; expect(asTyped({ responses: { n: ["words"] } } as never, own)).toEqual(["words", "marked", "1"]); expect(asTyped(undefined, own)).toEqual(["words", "marked", "1"]); });
});
