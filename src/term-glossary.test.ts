import { describe, expect, it } from "vitest";
import { extractTerms, mergeTerms } from "./term-glossary";

describe("term glossary", () => {
  it("reads drug-card sections", () => {
    const terms = extractTerms([
      "# EMT Drug Cards", "## Albuterol", "**In one sentence:** Relaxes tight muscles around the small airways.",
      "**Route / how an EMT gives it:** Inhalation by nebulizer.", "## References", "Some list.",
    ].join("\n\n"), "EMT_Drug_Cards");
    expect(terms.get("albuterol")).toEqual({
      term: "Albuterol", summary: "Relaxes tight muscles around the small airways.",
      details: [{ label: "Route / how an EMT gives it", text: "Inhalation by nebulizer." }], source: "EMT Drug Cards",
    });
    expect(terms.has("references")).toBe(false);
  });

  it("reads definition quotes and skips rule labels and sentences", () => {
    const terms = extractTerms([
      "> **Word root.** **[write]** *In plain terms: the part that names the body thing.* The foundation of the term.",
      "> **Rule 1.** When a suffix begins with a consonant.",
      "> **Pump failure produces cardiogenic shock.**",
    ].join("\n>\n"), "ch05");
    expect(terms.get("word root")?.summary).toBe("the part that names the body thing.");
    expect(terms.get("word root")?.details).toEqual([{ label: "Definition", text: "The foundation of the term." }]);
    expect(terms.has("rule 1")).toBe(false);
    expect(terms.size).toBe(1);
    expect(terms.get("word root")?.local).toBe(false);
    expect(extractTerms("> **Chest.** Inspect and palpate.", "ch10").size).toBe(0);
    const chest = extractTerms("> **Fontanelle.** Soft spot.", "ch07");
    expect(mergeTerms(new Map(), [chest]).has("fontanelle")).toBe(false);
    expect(mergeTerms(chest, []).has("fontanelle")).toBe(true);
  });

  it("reads Terms rows with aliases and keeps the first source on merge", () => {
    const a = extractTerms("## Terms\n\n- Perfusion | blood flow through tissue | perfusing", "a");
    const b = extractTerms("## Terms\n\n- Perfusion | other meaning", "b");
    const merged = mergeTerms(a, [b]);
    expect(merged.get("perfusing")?.summary).toBe("blood flow through tissue");
    expect(merged.get("perfusion")?.source).toBe("a");
  });
});
