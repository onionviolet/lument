import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RichInline } from "./ui";
import Markdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { protectCurrency } from "./note-links";

const html = (text: string) => renderToStaticMarkup(<RichInline text={text} />);

describe("RichInline", () => {
  it("matches the reference renderer for ordinary choices and Markdown boundary cases", () => {
    for (const text of ["A", "23.5 cm", "30°C", "A: 50% of 24", "L’eau est chaude.", "¿Qué significa?", "中国",
      "Café con leche", "e\u0301", "1. Step", "2) Next", "123.", "100% + 2/3", " air ", "A  \nB",
      "line\tbreak", "**Bold**", "a_b", "a &amp; b", "100 < 200", "A — B", "---", "", "Price $2", "$x^2$"]) {
      const reference = renderToStaticMarkup(<Markdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}
        components={{ p: ({ children }) => <>{children}</>, img: () => null }}>{protectCurrency(text)}</Markdown>);
      expect(html(text), text).toBe(reference);
    }
  });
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
