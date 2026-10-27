import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RichInline } from "./ui";

const html = (text: string) => renderToStaticMarkup(<RichInline text={text} />);

describe("RichInline", () => {
  it("renders math inside an answer choice without a paragraph", () => {
    const out = html("Rate is $\\frac{1}{2}x^2$ per minute");
    expect(out).toContain("katex");
    expect(out).not.toContain("<p>");
  });
  it("keeps prices as text and drops images", () => {
    const out = html("Costs $5 and $10 ![x](http://example.com/a.png)");
    expect(out).not.toContain("katex");
    expect(out).not.toContain("<img");
    expect(out).toContain("$5 and $10");
  });
});
