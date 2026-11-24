// The editor, runner-key and draft-request parts of the format registry.
import { describe, expect, it } from "vitest";
import { CHOICE_FORMATS, blankFor, demand, gradeChoice, validateItem, type ChoiceItem } from "./assessment";
import { FORMATS, UNIT_CONVERSION, displayOptions, draftFormats } from "./formats";
import { equivalentPolynomials, polynomialCoefficients } from "./polynomial";

const source = { id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic passage." };
const o = (id: string) => ({ id, text: id.toUpperCase(), rationale: "" });
const withOptions = (format: ChoiceItem["format"], key: string[] = []): ChoiceItem => ({
  ...blankFor(format, source),
  options: ["a", "b", "c"].map(o),
  key,
});

describe("format registry: editor and runner parts", () => {
  it("converts only configured compatible units and preserves legacy numeric grading", () => {
    const q: ChoiceItem = {
      ...blankFor("numeric", source),
      prompt: "Measure the length.",
      options: [{ ...o("m"), text: "m" }],
      key: ["1.5", "0.01", UNIT_CONVERSION],
    };
    expect(gradeChoice(q, ["150 cm"])).toBe(true);
    expect(gradeChoice(q, ["0.0015km"])).toBe(true);
    expect(gradeChoice(q, ["1.5"])).toBe(true);
    expect(gradeChoice(q, ["152 cm"])).toBe(false);
    expect(gradeChoice(q, ["1.5 kg"])).toBe(false);
    expect(gradeChoice(q, ["1.5 M"])).toBe(false);
    expect(gradeChoice({ ...q, key: ["1.5", "0.01"] }, ["150 cm"])).toBe(false);
    expect(() => validateItem({ ...q, options: [o("unknown")] })).toThrow();
  });

  it("preserves matrix cell positions and compares decimal entries exactly", () => {
    const q: ChoiceItem = {
      ...blankFor("matrix", source),
      prompt: "Fill the row vector.",
      key: ["1", "2", "0.01", "9007199254740993"],
    };
    expect(gradeChoice(q, ["1e-2", "9007199254740993.0"])).toBe(true);
    expect(gradeChoice(q, ["0.01", "9007199254740992"])).toBe(false);
    const reordered = { ...q, key: ["1", "2", "9007199254740993", "0.01"] };
    expect(demand(q)).not.toBe(demand(reordered));
  });

  it("checks polynomial equivalence with exact coefficients and rejects other syntax", () => {
    expect(equivalentPolynomials("-(x^2) + 4", "(2-x)(2+x)")).toBe(true);
    expect(equivalentPolynomials("9007199254740993x", "9007199254740992x")).toBe(false);
    for (const response of ["x/2", "x^-1", "x^9", "x^2 = 1", "1.2x", "x; alert(1)", "(".repeat(129)])
      expect(polynomialCoefficients(response)).toBeUndefined();
  });
  it("offers draft formats with the wording the request forms used", () => {
    expect(draftFormats()).toEqual([
      { value: "single-choice", label: "Single choice", nremt: true },
      { value: "multiple-response", label: "Multiple response", nremt: true },
      { value: "category-sort", label: "Drag-and-drop categories", nremt: true },
      { value: "options-table", label: "Options table", nremt: true },
      { value: "build-list", label: "Build list", nremt: true },
      { value: "exact-text", label: "Exact output / text", nremt: false },
    ]);
  });

  it("starts each format's key the way the editor did", () => {
    const options = [o("a"), o("b")];
    for (const f of CHOICE_FORMATS)
      expect(FORMATS[f].emptyKey(options), f).toEqual(
        f === "fill-blank" || f === "exact-text" ? ["a", "b"] : f === "numeric" ? ["", "0"] : [],
      );
  });

  it("gives table formats their editor nouns and every format one editor", () => {
    for (const f of CHOICE_FORMATS) {
      expect(!!FORMATS[f].nouns, f).toBe(FORMATS[f].editor === "table");
      expect(!!FORMATS[f].acceptedHint, f).toBe(FORMATS[f].editor === "accepted");
    }
    expect(FORMATS["category-sort"].maxOptions).toBe(8);
  });

  it("maps number keys to the next response", () => {
    const single = withOptions("single-choice");
    expect(FORMATS["single-choice"].pick(single, ["a"], 1)).toEqual(["b"]);
    expect(FORMATS["single-choice"].pick(single, [], 9)).toBeUndefined();
    const multi = withOptions("multiple-response");
    expect(FORMATS["multiple-response"].pick(multi, ["a"], 1)).toEqual(["a", "b"]);
    expect(FORMATS["multiple-response"].pick(multi, ["a", "b"], 0)).toEqual(["b"]);
    const list = withOptions("build-list");
    const shown = displayOptions(list).map((x) => x.id);
    expect(FORMATS["build-list"].pick(list, [shown[0]], 0)).toEqual([shown[0], shown[1]]);
    for (const f of ["category-sort", "options-table", "fill-blank", "exact-text", "numeric"] as const)
      expect(FORMATS[f].pick(withOptions(f), [], 0), f).toBeUndefined();
  });
  it("matching pairs each prompt with its own answer and shuffles the answers", () => {
    const rows = [o("r1"), o("r2")];
    const q: ChoiceItem = { ...withOptions("matching", ["r1=a", "r2=b"]), rows, rule: "exact-table-v1" };
    expect(() => FORMATS.matching.validateKey(q)).not.toThrow();
    expect(() => FORMATS.matching.validateKey({ ...q, key: ["r1=a", "r2=a"] })).toThrow(/different answer/);
    expect(FORMATS.matching.grade(q, ["r2=b", "r1=a"])).toBe(true);
    expect(FORMATS.matching.grade(q, ["r1=c", "r2=b"])).toBe(false);
    expect(FORMATS.matching.complete(q, ["r1=a"])).toBe(false);
    expect(FORMATS.matching.lines(q, q.key)).toEqual(["R1: A", "R2: B"]);
    // Stable across calls, and the same set of answers.
    expect(displayOptions(q)).toEqual(displayOptions(q));
    expect(displayOptions(q).map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
  });
});
