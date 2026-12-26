import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { blank, type Workspace } from "./model";
import { blankFor, type AssessmentRun, type ChoiceAttempt, type ChoiceItem } from "./assessment";
import { lastMiss } from "./last-miss";
import LastMiss from "./LastMiss";

const source = { id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic" };
const item: ChoiceItem = { ...blankFor("fill-blank", source), id: "q", prompt: "Synthetic vessel ___", options: [{ id: "a", text: "vein", rationale: "" }], key: ["a"] };
const attempt = (id: string, time: number, response: string[], correct = false, snapshot = item): ChoiceAttempt =>
  ({ id, runId: "run-" + id, collectionId: "c", snapshot, response, correct, time, assistance: "none", eventIds: [] });
const w = (attempts: ChoiceAttempt[], notes: Record<string, string> = {}): Workspace => ({
  ...blank(), questionAttempts: attempts,
  assessmentRuns: attempts.map((a) => ({ id: a.runId, items: [a.snapshot], responses: { [a.snapshot.id]: a.response }, ...(notes[a.id] ? { notes: { [a.snapshot.id]: notes[a.id] } } : {}) }) as unknown as AssessmentRun),
});

describe("what you answered and wrote when you last missed this question", () => {
  it("gives the last missed answer and its note", () => {
    expect(lastMiss(w([attempt("old", 1, ["artery"]), attempt("now", 2, ["aorta"])], { old: "all arteries carry oxygen" }), item, "now"))
      .toEqual({ time: 1, lines: ["artery"], note: { text: "all arteries carry oxygen", time: 1 } });
  });
  it("still finds the note when a later miss was left without one", () => {
    expect(lastMiss(w([attempt("first", 1, ["artery"]), attempt("second", 2, ["capillary"]), attempt("now", 3, ["aorta"])], { first: "my reason" }), item, "now"))
      .toEqual({ time: 2, lines: ["capillary"], note: { text: "my reason", time: 1 } });
  });
  it("shows nothing from the answer on screen or from later ones, whatever order they are stored in", () => {
    const all = w([attempt("later", 9, ["capillary"]), attempt("now", 2, ["aorta"])], { later: "later note", now: "this note" });
    expect(lastMiss(all, item, "now")).toBeUndefined();
    expect(lastMiss(all, item, undefined)).toBeUndefined();
    expect(lastMiss(w([attempt("before", 5, ["artery"]), attempt("now", 5, ["aorta"]), attempt("after", 5, ["capillary"])]), item, "now")).toMatchObject({ lines: ["artery"] });
  });
  it("shows after getting it right once, then stops while it stays right, and returns with the next miss", () => {
    const miss = attempt("miss", 1, ["artery"]), right = attempt("right", 2, ["vein"], true);
    expect(lastMiss(w([miss, right]), item, "right")).toMatchObject({ lines: ["artery"] });
    expect(lastMiss(w([miss, right, attempt("now", 3, ["vein"], true)], { miss: "why" }), item, "now")).toBeUndefined();
    expect(lastMiss(w([miss, right, attempt("now", 3, ["aorta"])], { miss: "why" }), item, "now")).toMatchObject({ lines: ["artery"], note: { text: "why" } });
  });
  it("never attaches an old reason to a question whose wording, choices or key were edited since", () => {
    const choice: ChoiceItem = { ...blankFor("single-choice", source), id: "q", prompt: "Synthetic?", key: ["a"], options: [{ id: "a", text: "vein", rationale: "" }, { id: "b", text: "artery", rationale: "" }] };
    const all = (edited: ChoiceItem) => lastMiss(w([attempt("old", 1, ["b"], false, choice), attempt("now", 2, ["b"], false, edited)], { old: "my reason" }), edited, "now");
    expect(all(choice)?.note?.text).toBe("my reason");
    for (const edited of [{ ...choice, prompt: "Changed?" }, { ...choice, key: ["b"] }, { ...choice, options: [choice.options[0], { ...choice.options[1], text: "capillary" }] }]) expect(all(edited)).toBeUndefined();
  });
  it("leaves out another question and another key, and shows a blank miss only when it has a note", () => {
    expect(lastMiss(w([attempt("x", 1, ["artery"], false, { ...item, id: "other" }), attempt("y", 2, ["artery"], false, { ...item, prompt: "Changed" }), attempt("now", 3, ["aorta"])]), item, "now")).toBeUndefined();
    const empty = attempt("empty", 1, []), now = attempt("now", 2, ["aorta"]);
    expect(lastMiss(w([empty, now]), item, "now")).toBeUndefined();
    expect(lastMiss(w([empty, now], { empty: "ran out of time" }), item, "now")).toEqual({ time: 1, lines: [], note: { text: "ran out of time", time: 1 } });
  });
  it("shows the words exactly as typed, and names a choice by its text", () => {
    const plain = renderToStaticMarkup(createElement(LastMiss, { w: w([attempt("old", Date.UTC(2026, 11, 20, 12), ["artery"]), attempt("bare", Date.UTC(2026, 11, 23, 12), ["capillary"]), attempt("now", Date.UTC(2026, 11, 25, 12), ["aorta"])], { old: "my reason" }), item, attemptId: "now" })).replace(/<[^>]+>/g, "");
    expect(plain).toBe("Last missed December 23, 2026: capillaryYour note from December 20, 2026: my reason");
    const html = renderToStaticMarkup(createElement(LastMiss, { w: w([attempt("old", 1, ["**art** <b>"]), attempt("now", 2, ["aorta"])], { old: "line one\n<i>line two</i>" }), item, attemptId: "now" }));
    expect(html).toContain("**art** &lt;b&gt;");
    expect(html).toContain("line one\n&lt;i&gt;line two&lt;/i&gt;");
    const choice: ChoiceItem = { ...item, ...blankFor("single-choice", source), id: "q", key: ["a"], options: [{ id: "a", text: "vein", rationale: "" }, { id: "b", text: "artery", rationale: "" }] };
    expect(lastMiss(w([attempt("old", 1, ["b"], false, choice), attempt("now", 2, ["b"], false, choice)]), choice, "now")).toMatchObject({ lines: ["artery"] });
  });
});
