// The editor, runner-key and draft-request parts of the format registry.
import { describe, expect, it } from "vitest";
import { CHOICE_FORMATS, blankFor, type ChoiceItem } from "./assessment";
import { FORMATS, displayOptions, draftFormats } from "./formats";

const source = { id: "s", revision: "r", title: "Synthetic", excerpt: "Synthetic passage." };
const o = (id: string) => ({ id, text: id.toUpperCase(), rationale: "" });
const withOptions = (format: ChoiceItem["format"], key: string[] = []): ChoiceItem => ({
  ...blankFor(format, source),
  options: ["a", "b", "c"].map(o),
  key,
});

describe("format registry: editor and runner parts", () => {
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
