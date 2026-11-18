import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Rich } from "./ui";
import { extractTerms, TermGlossary } from "./term-glossary";

describe("glossary terms in a reading", () => {
  const terms = extractTerms("## Albuterol\n\n**In one sentence:** Relaxes the small airways.", "EMT_Drug_Cards");
  const render = (text: string) => renderToStaticMarkup(
    <TermGlossary.Provider value={terms}><Rich readingTerms text={text} /></TermGlossary.Provider>,
  );

  it("marks whole-word uses in prose, at most twice", () => {
    const html = render("Give albuterol. Albuterol helps. Then albuterol again. Not salbuterols.");
    expect(html.match(/term-word/g)).toHaveLength(2);
    expect(html).toContain("Relaxes the small airways.");
  });

  it("leaves headings and bold text alone", () => {
    expect(render("## Albuterol\n\n**Albuterol** is bold.")).not.toContain("term-word");
  });
});
