import { describe, expect, it } from "vitest";
import type { Card, SetData } from "./model";
import { ankiExport, ankiFileName, mathToAnki } from "./anki-export";

const card = (over: Partial<Card> = {}): Card => ({
  id: "c1",
  revision: 1,
  term: "Front",
  definition: "Back",
  alternatives: [],
  explanation: "",
  notes: "",
  tags: "",
  starred: false,
  ...over,
});
const set = (cards: Card[], title = "Calc 1"): SetData => ({
  id: "s",
  title,
  description: "",
  cards,
  favorite: false,
  archived: false,
  updated: 1,
});

describe("Anki text export", () => {
  it("writes the documented header and one tab-separated row per card", () => {
    const out = ankiExport(set([card()]));
    const lines = out.text.trimEnd().split("\n");
    expect(lines.slice(0, 6)).toEqual([
      "#separator:Tab",
      "#html:true",
      "#guid column:1",
      "#notetype:Basic",
      "#deck:Calc 1",
      "#tags column:4",
    ]);
    expect(lines[6]).toBe('"c1"\t"Front"\t"Back"\t"lumen"');
    expect(out.exported).toBe(1);
  });

  it("uses the card ID as GUID: re-export is identical, and edits keep the GUID", () => {
    const a = ankiExport(set([card()])).text;
    expect(ankiExport(set([card()])).text).toBe(a);
    const edited = ankiExport(set([card({ definition: "Changed", revision: 2 })])).text;
    expect(edited.split("\n")[6].startsWith('"c1"\t')).toBe(true);
    expect(edited).not.toBe(a);
  });

  it("quotes quotes and turns line breaks and tabs into safe text", () => {
    const line = ankiExport(
      set([card({ term: 'Say "hi"\tthere', definition: "one\ntwo & <b>three</b>" })]),
    ).text.split("\n")[6];
    expect(line).toBe(
      '"c1"\t"Say ""hi"" there"\t"one<br>two &amp; &lt;b&gt;three&lt;/b&gt;"\t"lumen"',
    );
    expect(line.split("\t")).toHaveLength(4);
  });

  it("appends the explanation to the back and normalizes tags", () => {
    const line = ankiExport(
      set([card({ explanation: "Because.", tags: "Limits, Week 3;#bad" })]),
    ).text.split("\n")[6];
    expect(line).toContain('"Back<br><br>Because."');
    expect(line.endsWith('"lumen Limits Week 3 bad"')).toBe(true);
  });

  it("skips cards with images or empty sides and reports why", () => {
    const out = ankiExport(
      set([
        card({ id: "a" }),
        card({ id: "b", termImage: "lumen-blob:" + "0".repeat(64) }),
        card({ id: "c", definition: "see lumen-blob:" + "1".repeat(64) }),
        card({ id: "d", term: "  " }),
      ]),
    );
    expect(out.exported).toBe(1);
    expect(out.skipped).toEqual([
      { cardId: "b", reason: "has an image" },
      { cardId: "c", reason: "has an image" },
      { cardId: "d", reason: "empty front or back" },
    ]);
  });

  it("converts math delimiters but leaves prices alone", () => {
    expect(mathToAnki("area is $x^2$ and $$\\int_0^1 x\\,dx$$")).toBe(
      "area is \\(x^2\\) and \\[\\int_0^1 x\\,dx\\]",
    );
    expect(mathToAnki("It costs $5 and then $10")).toBe("It costs $5 and then $10");
    expect(mathToAnki("$2x+1$")).toBe("\\(2x+1\\)");
  });

  it("keeps a one-line deck name and a safe file name", () => {
    expect(ankiExport(set([card()], "Bio\tlab\n1")).text).toContain("#deck:Bio lab 1\n");
    expect(ankiFileName(set([], "MATH 1400: Exam 2/Review"))).toBe("MATH-1400-Exam-2Review.anki.txt");
  });
});
