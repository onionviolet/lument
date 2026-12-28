import { describe, expect, it } from "vitest";
import { findLike, quoteAt } from "./anchor";

const found = (text: string, q: Parameters<typeof findLike>[1]) => { const at = findLike(text, q); return at && text.slice(at.start, at.end); };

describe("the same words on a printed page and in the text taken from it", () => {
  const page = "The harbor refused to count the barrels care-\nfully, so a \ufb01rst copy was made.\nThe copy hung by the door. The copy was lost.", text = "The harbor refused to count the barrels carefully, so a first copy was made. The copy hung by the door. The copy was lost.";
  it("finds a phrase across a broken line and a joined letter, both ways", () => {
    const a = page.indexOf("barrels"), b = page.indexOf(" copy was made");
    expect(found(text, quoteAt(page, a, b))).toBe("barrels carefully, so a first");
    const c = text.indexOf("carefully"), d = text.indexOf(" copy was made");
    expect(found(page, quoteAt(text, c, d))).toBe("care-\nfully, so a \ufb01rst");
  });
  it("tells equal phrases apart by what stands around them", () => {
    const at = text.lastIndexOf("The copy"), q = quoteAt(text, at, at + 8), hit = findLike(page, q)!;
    expect(hit.start).toBe(page.lastIndexOf("The copy"));
  });
  it("finds one Chinese character among many, also written as a radical", () => {
    expect(findLike("他看\u2ec5了。\n我没看\u2ec5。", { quote: "见", before: "我没看", after: "。" })).toEqual({ start: 9, end: 10 });
  });
  it("says so when the words are not there", () => { expect(findLike(page, { quote: "forty barrels" })).toBeUndefined(); });
});
