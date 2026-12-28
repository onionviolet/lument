import { describe, expect, it } from "vitest";
import { joinPages, ownTitle, readingOf, readingText, JOINED } from "./pdf-text";
import { pageText } from "./document-contract";

const pages = (...texts: string[]) => texts.map((text, i) => ({ number: i + 1, text }));

describe("printed lines as paragraphs", () => {
  it("joins the lines of a paragraph and keeps paragraphs apart", () => {
    expect(joinPages(["The harbor board kept\ntwo ledgers all winter.\n\nNobody asked why."])).toEqual(["The harbor board kept two ledgers all winter.\n\nNobody asked why."]);
  });
  it("closes a word broken at the line's end and keeps a real hyphen", () => {
    expect(joinPages(["The harbor refused to count the barrels care-\nfully, so a read only copy was made. The read-\nonly copy hung beside the door."])[0])
      .toBe("The harbor refused to count the barrels carefully, so a read only copy was made. The read-only copy hung beside the door.");
    expect(joinPages(["A well-known clerk. The well-\nknown clerk left."])[0]).toBe("A well-known clerk. The well-known clerk left.");
  });
  it("joins Chinese lines without a space, and Chinese to English with one", () => {
    expect(joinPages(["他把两本账本都放在\n港口办公室里。\n\n这本书叫\nTwo Ledgers"])[0]).toBe("他把两本账本都放在港口办公室里。\n\n这本书叫 Two Ledgers");
  });
  it("writes a look-alike radical as the character it stands for", () => {
    expect(joinPages(["\u2f24家都看\u2ec5仓库是空的，\u2ed3\u2ed4开着。"])[0]).toBe("大家都看见仓库是空的，长门开着。");
  });
  it("leaves every row of a table on its line", () => {
    expect(joinPages(["Quay\tEarly\nNorth steps\t412\nTighten the\nbolts"])[0]).toBe("Quay\tEarly\nNorth steps\t412\nTighten the\nbolts");
  });
  it("never loses a letter", () => {
    const laid = "One sentence that is bro-\nken here.\n\nx -\ny is a differ-\nence\n\nA\tB";
    expect(joinPages([laid])[0].replace(/[\s-]/g, "")).toBe(laid.replace(/[\s-]/g, ""));
  });
});

describe("a PDF as one text to read", () => {
  const three = pages(
    "Two Ledgers\n\nJane Reed\n\nThe clerk who kept the second book was never\n\n¹ The ledger is in the harbor office.",
    "202\n\nJournal of Ports\n\nasked to explain the missing barrels.\n\nA Second Look\n\nThe board met again in May.",
    "203\n\nJournal of Ports\n\nNobody came.",
  );
  it("joins a sentence that runs over a page, past the footnote and the running head", () => {
    const text = readingText(three);
    expect(text).toContain("The clerk who kept the second book was never asked to explain the missing barrels.");
    expect(text).not.toContain("Journal of Ports");
    expect(text).toContain("¹ The ledger is in the harbor office.");
  });
  it("marks headings, the first one largest", () => {
    const text = readingText(three);
    expect(text.startsWith("# Two Ledgers\n\n")).toBe(true);
    expect(text).toContain("\n\n## A Second Look\n\n");
  });
  it("keeps signs that Markdown would swallow", () => {
    expect(readingText(pages("Press *any* key_to pay $5 or $6 for a [box] now.\n\n1. First of all, count the barrels."))).toBe("Press \\*any\\* key\\_to pay \\$5 or \\$6 for a \\[box\\] now.\n\n1\\. First of all, count the barrels.");
  });
  it("reads an older import as it was saved", () => {
    const old = { text: pageText(three), extraction: { adapter: "pdfjs" as const, version: "6.4.299", warnings: [], pages: three } };
    expect(readingOf(old)).toBe(old.text);
    expect(readingOf({ ...old, extraction: { ...old.extraction, version: "6.4.299" + JOINED } })).toBe(readingText(three));
  });
});

it("ignores names a program wrote into a file", () => {
  for (const name of ["about:blank", "Untitled", "Microsoft Word - essay3.docx", "PII: S0022-2836(05)80360-2", "paper.dvi", "12-34", "", undefined]) expect(ownTitle(name)).toBe("");
  expect(ownTitle("  Two   Ledgers ")).toBe("Two Ledgers");
  expect(ownTitle("论语选读")).toBe("论语选读");
});
