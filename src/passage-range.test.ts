import { expect, it } from "vitest";
import { onlyPlace } from "./passage-range";

const found = (quote: string, pieces: string[], asWritten = false) => {
  const place = onlyPlace(quote, pieces, asWritten);
  if (!place) return undefined;
  const { start, end } = place;
  return pieces.map((text, i) => text.slice(i === start.piece ? start.offset : i < start.piece ? text.length : 0, i === end.piece ? end.offset : i > end.piece ? 0 : undefined)).join("|");
};

it("finds a passage across bold words, a link and a paragraph break", () => {
  expect(found("Turgor is **the push** on the [cell wall](https://example.com/a1).\n\nIt keeps a leaf firm.",
    ["Before. Turgor is ", "the push", " on the ", "cell wall", ".", "\n", "It keeps a leaf firm. After."]))
    .toBe("Turgor is |the push| on the |cell wall|.|\n|It keeps a leaf firm.");
});
it("finds a passage across a numbered list and in Chinese", () => {
  expect(found("1. Wash hands\n2. Put on gloves", ["Wash hands", "\n", "Put on gloves"])).toBe("Wash hands|\n|Put on gloves");
  expect(found("学而时习之，**不亦说乎**？", ["子曰：学而时习之，", "不亦说乎", "？"])).toBe("学而时习之，|不亦说乎|？");
  expect(found("学而时习之不**亦说乎**", ["子曰学而时习之不", "亦说乎有朋"])).toBe("学而时习之不|亦说乎");
});
it("finds a passage in the Chinese reading aid, which shows the text as written", () => {
  const quote = "[学而时习之](https://example.com/a1)，**不亦说乎**？", words = ["[", "学而", "时习之", "](https://example.com/a1)，**", "不亦说乎", "**", "？有朋"];
  expect(found(quote, words, true)).toBe("|学而|时习之|](https://example.com/a1)，**|不亦说乎|**|？");
  expect(found(quote, words)).toBeUndefined();
});
it("finds nothing when it can't be certain", () => {
  const twice = ["The heart has ", "four", " chambers. Later: the heart has four chambers."];
  expect(found("he heart has **four** chambers", twice)).toBeUndefined();
  expect(found("a passage **not** here", ["Something else entirely."])).toBeUndefined();
  expect(found("**art** has four", ["The he", "art has four", "teen parts"])).toBeUndefined();
  expect(found("**It** is", ["It is"])).toBeUndefined();
});
