// Pins today's per-format behavior so moving format logic into one registry
// cannot change how stored questions validate, grade or display.
import { describe, expect, it } from "vitest";
import {
  CHOICE_FORMATS,
  blankFor,
  gradeChoice,
  isClassification,
  isSequence,
  isTyped,
  ruleFor,
  validateItem,
  type ChoiceFormat,
  type ChoiceItem,
} from "./assessment";
import { responseComplete } from "./quiz-practice";
import { FORMAT_LABEL, FORMAT_MIX, NREMT_FORMATS } from "./emt";
import { displayOptions, keyLines, responseLines } from "./QuizRunner";
import { formatsWhere } from "./formats";

const source = { id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic passage." };
const o = (id: string, text = id.toUpperCase()) => ({ id, text, rationale: "Because " + id });
function item(format: ChoiceFormat, parts: Partial<ChoiceItem>): ChoiceItem {
  return {
    id: "q-" + format,
    revision: 1,
    prompt: "Synthetic " + format,
    format,
    rule: ruleFor(format),
    options: [],
    key: [],
    explanation: "",
    hints: [],
    source,
    ...parts,
  };
}
const items: Record<ChoiceFormat, ChoiceItem> = {
  "single-choice": item("single-choice", { options: [o("a"), o("b"), o("c"), o("d")], key: ["b"] }),
  "multiple-response": item("multiple-response", { options: ["a", "b", "c", "d", "e"].map((x) => o(x)), key: ["a", "c"] }),
  "category-sort": item("category-sort", { options: [o("hot"), o("cold")], rows: [o("t1", "Fire"), o("t2", "Ice")], key: ["t1=hot", "t2=cold"] }),
  "options-table": item("options-table", { options: [o("yes"), o("no")], rows: [o("r1"), o("r2")], key: ["r1=yes", "r2=no"] }),
  matching: item("matching", { options: [o("a"), o("b"), o("c")], rows: [o("r1"), o("r2")], key: ["r1=a", "r2=b"] }),
  "build-list": item("build-list", { options: [o("a"), o("b"), o("c")], key: ["b", "a"] }),
  ordering: item("ordering", { options: [o("a"), o("b"), o("c")], key: ["c", "a", "b"] }),
  "fill-blank": item("fill-blank", { options: [o("x", "Mitral valve"), o("y", "Bicuspid valve")], key: ["x", "y"] }),
  "exact-text": item("exact-text", { options: [o("x", "Hello\nWorld")], key: ["x"] }),
  cloze: item("cloze", { options: [o("x1", "Mitral"), o("x2", "Bicuspid"), o("y1", "2")], rows: [o("b1", "Valve name"), o("b2", "It has ___ cusps")], key: ["b1=x1", "b1=x2", "b2=y1"] }),
  "tiered-order": item("tiered-order", { options: [o("a"), o("b"), o("c")], key: ["a=1", "b=1", "c=2"] }),
  "answer-reason": item("answer-reason", { options: [o("a"), o("b")], rows: [o("r1"), o("r2")], key: ["b", "why=r1"] }),
  "short-answer": item("short-answer", { options: [o("p1"), o("p2")], key: ["p1", "p2"], explanation: "Synthetic model answer." }),
  "number-line": item("number-line", { options: [o("u", "mL")], key: ["5", "0.5", "0", "10", "0.5"] }),
  numeric: item("numeric", { options: [o("u", "mL")], key: ["12.5", "0.5"] }),
  hotspot: item("hotspot", {
    options: [o("target", "Top left")], key: ["0", "0", "25", "25"],
    image: { src: "data:image/png;base64,AA==", alt: "A square" },
  }),
  matrix: item("matrix", { options: [o("matrix")], key: ["2", "2", "1", "0", "-2", "3"] }),
  "plot-points": item("plot-points", { options: [o("plot")], key: ["1", "2", "-3", "4"] }),
  polynomial: item("polynomial", { options: [o("p", "x^2 - 1")], key: ["p"] }),
};
const right: Record<ChoiceFormat, string[]> = {
  "single-choice": ["b"],
  "multiple-response": ["c", "a"],
  "category-sort": ["t2=cold", "t1=hot"],
  "options-table": ["r2=no", "r1=yes"],
  matching: ["r2=b", "r1=a"],
  "build-list": ["b", "a"],
  ordering: ["c", "a", "b"],
  "fill-blank": ["  bicuspid   VALVE "],
  "exact-text": ["Hello\r\nWorld"],
  cloze: ["b2=2.0", "b1= bicuspid "],
  "tiered-order": ["b", "a", "c"],
  "answer-reason": ["b", "why=r1"],
  "short-answer": ["Typed text", "#marked", "p2", "p1"],
  "number-line": ["5.5"],
  numeric: ["12.9 mL"],
  hotspot: ["10", "25"],
  matrix: ["1.0", "0", "-2", "3"],
  "plot-points": ["-3", "4", "1", "2"],
  polynomial: ["(x+1)(x-1)"],
};
const wrong: Record<ChoiceFormat, string[]> = {
  "single-choice": ["a"],
  "multiple-response": ["a"],
  "category-sort": ["t1=cold", "t2=hot"],
  "options-table": ["r1=yes"],
  matching: ["r1=b", "r2=a"],
  "build-list": ["a", "b"],
  ordering: ["a", "b", "c"],
  "fill-blank": ["tricuspid"],
  "exact-text": ["hello\nworld"],
  cloze: ["b1=mitral", "b2=3"],
  "tiered-order": ["c", "a", "b"],
  "answer-reason": ["b", "why=r2"],
  "short-answer": ["Typed text", "#marked", "p1"],
  "number-line": ["6.5"],
  numeric: ["13.1"],
  hotspot: ["10", "26"],
  matrix: ["1", "0", "2", "3"],
  "plot-points": ["1", "2", "1", "2"],
  polynomial: ["x^2 + 1"],
};
const malformed: Record<ChoiceFormat, string[]> = {
  "single-choice": ["zz"],
  "multiple-response": ["a", "a"],
  "category-sort": ["t1=hot", "t1=cold"],
  "options-table": ["r9=yes"],
  matching: ["r1=a", "r1=b"],
  "build-list": ["zz"],
  ordering: ["a", "a"],
  "fill-blank": ["one", "two"],
  "exact-text": ["one", "two"],
  cloze: ["b9=x"],
  "tiered-order": ["a", "a"],
  "answer-reason": ["zz"],
  "short-answer": ["Typed text", "nope"],
  "number-line": ["1", "2"],
  numeric: ["1", "2"],
  hotspot: ["1", "2", "3"],
  matrix: ["1", "2", "3", "4", "5"],
  "plot-points": ["1", "2", "3", "4", "5"],
  polynomial: ["1", "2"],
};

describe("question formats (characterization)", () => {
  it("keeps the format list, order and stored rule IDs", () => {
    expect(CHOICE_FORMATS).toEqual([
      "single-choice", "multiple-response", "category-sort", "options-table", "matching",
      "build-list", "ordering", "fill-blank", "exact-text", "cloze", "tiered-order",
      "answer-reason", "short-answer", "number-line", "numeric", "hotspot", "matrix", "plot-points", "polynomial",
    ]);
    expect(Object.fromEntries(CHOICE_FORMATS.map((f) => [f, ruleFor(f)]))).toEqual({
      "single-choice": "exact-set-v1",
      "multiple-response": "exact-set-v1",
      "category-sort": "exact-table-v1",
      "options-table": "exact-table-v1",
      matching: "exact-table-v1",
      "build-list": "exact-sequence-v1",
      ordering: "exact-sequence-v1",
      "fill-blank": "accepted-text-v1",
      "exact-text": "exact-text-v1",
      cloze: "cloze-text-v1",
      "tiered-order": "tiered-sequence-v1",
      "answer-reason": "answer-reason-v1",
      "short-answer": "self-marked-rubric-v1",
      "number-line": "number-line-v1",
      numeric: "numeric-tolerance-v1",
      hotspot: "image-region-v1",
      matrix: "matrix-number-v1",
      "plot-points": "cartesian-points-v1",
      polynomial: "integer-polynomial-v1",
    });
  });

  it("keeps families, labels, training mix and NREMT formats", () => {
    expect(CHOICE_FORMATS.filter(isClassification)).toEqual(["category-sort", "options-table", "matching"]);
    expect(CHOICE_FORMATS.filter(isSequence)).toEqual(["build-list", "ordering", "tiered-order"]);
    expect(CHOICE_FORMATS.filter(isTyped)).toEqual(
      ["fill-blank", "exact-text", "cloze", "short-answer", "number-line", "numeric", "hotspot", "matrix", "plot-points", "polynomial"],
    );
    expect(FORMAT_LABEL).toEqual({
      "single-choice": "Multiple choice",
      "multiple-response": "Multiple response",
      "options-table": "Options table",
      matching: "Matching",
      "build-list": "Build list",
      ordering: "Ordering (all steps)",
      "category-sort": "Drag-and-drop categories",
      "fill-blank": "Fill in the blank",
      "exact-text": "Exact output / text",
      cloze: "Fill in several blanks",
      "tiered-order": "Ordering with ties",
      "answer-reason": "Answer, then reason",
      "short-answer": "Short answer (self-marked)",
      "number-line": "Number line",
      numeric: "Calculation with units",
      hotspot: "Image hotspot",
      matrix: "Numeric matrix",
      "plot-points": "Plot points on a graph",
      polynomial: "Polynomial expression",
    });
    expect(FORMAT_MIX).toEqual({
      "single-choice": 45, "multiple-response": 25, "options-table": 15, matching: 0, "build-list": 8,
      ordering: 0, "category-sort": 7, "fill-blank": 5, "exact-text": 5, numeric: 3,
      cloze: 0, "tiered-order": 0, "answer-reason": 0, "short-answer": 0, "number-line": 0, hotspot: 0,
      matrix: 0, "plot-points": 0, polynomial: 0,
    });
    expect(formatsWhere((s) => s.draftable)).toEqual(
      ["single-choice", "multiple-response", "category-sort", "options-table", "build-list", "exact-text"],
    );
    expect([...NREMT_FORMATS].sort()).toEqual(
      ["build-list", "category-sort", "multiple-response", "options-table", "single-choice"],
    );
  });

  for (const f of CHOICE_FORMATS) {
    describe(f, () => {
      const q = items[f];
      it("validates, grades and judges completeness as before", () => {
        expect(() => validateItem(q)).not.toThrow();
        expect(gradeChoice(q, right[f])).toBe(true);
        expect(gradeChoice(q, wrong[f])).toBe(false);
        expect(() => gradeChoice(q, malformed[f])).toThrow();
        expect(responseComplete(q, right[f])).toBe(true);
        expect(responseComplete(q, [])).toBe(false);
      });
      it("rejects a wrong grading rule", () => {
        const other = CHOICE_FORMATS.map(ruleFor).find((r) => r !== q.rule)!;
        expect(() => validateItem({ ...q, rule: other })).toThrow();
      });
      it("keeps blank shapes", () => {
        const b = blankFor(f, source);
        expect({
          rule: b.rule,
          options: b.options.length,
          rows: b.rows?.length,
          // Fresh IDs differ per run; name them by position.
          key: b.key.map((k) =>
            [...b.options.map((x, i) => [x.id, "o" + i]), ...(b.rows || []).map((x, i) => [x.id, "r" + i])]
              .reduce((t, [from, to]) => t.replace(from, to), k),
          ),
        }).toMatchSnapshot();
      });
      it("keeps response and key lines", () => {
        expect({
          key: keyLines(q),
          right: responseLines(q, right[f]),
          display: displayOptions(q).map((x) => x.id),
        }).toMatchSnapshot();
      });
    });
  }

  it("keeps shape-specific key errors", () => {
    const msg = (q: ChoiceItem) => {
      try { validateItem(q); return "ok"; } catch (e) { return (e as Error).message; }
    };
    expect({
      single: msg({ ...items["single-choice"], key: ["a", "b"] }),
      ordering: msg({ ...items.ordering, key: ["a", "b"] }),
      build: msg({ ...items["build-list"], key: ["a", "b", "c"] }),
      table: msg({ ...items["options-table"], key: ["r1=yes"] }),
      sortTooMany: msg({ ...items["category-sort"], options: "abcdefghi".split("").map((x) => o(x)), key: ["t1=a", "t2=b"] }),
      rowsOnChoice: msg({ ...items["single-choice"], rows: [o("r1"), o("r2")] }),
      numeric: msg({ ...items.numeric, key: ["12", "-1"] }),
      numericOptions: msg({ ...items.numeric, options: [] }),
      fill: msg({ ...items["fill-blank"], key: ["x"] }),
      typedNoOption: msg({ ...items["fill-blank"], options: [], key: [] }),
      choiceOneOption: msg({ ...items["single-choice"], options: [o("a")], key: ["a"] }),
    }).toMatchSnapshot();
  });

  it("keeps practice completeness rules that hide keys", () => {
    expect(responseComplete(items["multiple-response"], ["a"])).toBe(false);
    expect(responseComplete(items["multiple-response"], ["a", "b"])).toBe(true);
    expect(responseComplete(items.ordering, ["a", "b"])).toBe(false);
    expect(responseComplete(items["build-list"], ["a"])).toBe(true);
    expect(responseComplete(items["options-table"], ["r1=yes"])).toBe(false);
    expect(responseComplete(items["exact-text"], [""])).toBe(true);
    expect(responseComplete(items["fill-blank"], [" "])).toBe(false);
  });
});
