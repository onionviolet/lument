import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Rich } from "./ui";

describe("formatted Chinese note reading", () => {
  it("keeps Markdown, math and links while adding optional pinyin only to prose", () => {
    const text = "# 银行\n\n你好，$x^2$ and [中文](https://example.com). `代码`";
    const plain = renderToStaticMarkup(<Rich text={text} />);
    const aided = renderToStaticMarkup(<Rich text={text} chineseReading />);
    expect(plain).not.toContain("chinese-word");
    expect(aided).toContain("<h1>");
    expect(aided).toContain("yín háng");
    expect(aided).toContain("data-pinyin=");
    expect(aided).toContain("katex");
    expect(aided).toContain('href="https://example.com"');
    expect(aided).toContain("<code>代码</code>");
  });
  it("displays annotated prose with help off and reveals only authored meanings with help on", () => {
    const text = "# {{银行|yín háng|bank (financial institution)}}\n\n未知词。";
    const plain = renderToStaticMarkup(<Rich text={text} />);
    expect(plain).toContain("<h1>银行</h1>");
    expect(plain).not.toContain("bank (financial institution)");
    expect(plain).not.toContain("{{");
    const aided = renderToStaticMarkup(<Rich text={text} chineseReading />);
    expect(aided).toContain('data-reading-source="annotation"');
    expect(aided).toContain("bank (financial institution)");
    expect(aided).toContain("Note annotation");
    expect(aided).toContain("Meaning unavailable; add a note annotation.");
    expect(aided).toContain('role="button"');
    expect(aided).toContain('aria-expanded="false"');
  });

  it("does not activate vocabulary inside links, inline code, code blocks or math", () => {
    const text = "[银行](https://example.com) `银行`\n\n```\n银行\n```\n\n$银行$";
    const aided = renderToStaticMarkup(<Rich text={text} chineseReading />);
    expect(aided).not.toContain("chinese-word");
    expect(aided).toContain("<code>银行</code>");
    expect(aided).toContain('href="https://example.com"');
  });
});
