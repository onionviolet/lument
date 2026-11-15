import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChineseReader, chineseSegments } from "./ChineseReader";

describe("Chinese reading aid", () => {
  it("preserves source text and provides contextual pinyin without modifying punctuation", () => {
    const source = "银行，\n小学生做生意。";
    const parts = chineseSegments(source);
    expect(parts.map((part) => part.text).join("")).toBe(source);
    expect(parts.find((part) => part.text === "银行")?.reading).toBe("yín háng");
    expect(parts.find((part) => part.text === "，")?.reading).toBe("");
  });

  it("makes Chinese words focusable and labels them with pronunciation", () => {
    const result = renderToStaticMarkup(<ChineseReader text="银行。" />);
    expect(result).toContain('tabindex="0"');
    expect(result).toContain('aria-label="银行: yín háng\nMeaning unavailable; add a note annotation.\nAutomatic pronunciation; check context"');
    expect(result).toContain("银行</span>。");
  });
  it("respects authored word boundaries, pronunciation and meanings", () => {
    const parts = chineseSegments("去{{重庆大学|Chóngqìng Dàxué|Chongqing University}}。 ");
    expect(parts.find((part) => part.source === "annotation")).toEqual({
      text: "重庆大学", reading: "Chóngqìng Dàxué", meaning: "Chongqing University", source: "annotation",
    });
    expect(parts.map((part) => part.text).join("")).toBe("去重庆大学。 ");
    expect(parts.find((part) => part.source === "automatic")?.meaning).toBeUndefined();
  });

  it("preserves incomplete annotations instead of silently deleting source text", () => {
    const source = "{{银行|yín háng|}} {{银行| |bank}}";
    expect(chineseSegments(source).map((part) => part.text).join("")).toBe(source);
  });
});

describe("sense ranking", () => {
  it("puts the reading used in the sentence first and surnames last", async () => {
    const { parseCedict, rankSenses, chineseSense } = await import("./chinese-dictionary");
    const dictionary = parseCedict([
      "行 行 [hang2] /row/profession/",
      "行 行 [xing2] /to walk/OK/",
      "都 都 [Du1] /surname Du/",
      "都 都 [dou1] /all; both/",
      "女 女 [nu:3] /female/",
      "不 不 [bu4] /no; not/",
    ].join("\n"));
    expect(rankSenses(dictionary.get("行")!, "xíng")[0]).toBe("[xing2] to walk; OK");
    expect(chineseSegments("都", dictionary)[0].meaning?.split("\n")[0]).toBe("[dou1] all; both");
    expect(chineseSense("[nu:3] female", "nǚ")).toEqual({ reading: "nǚ", text: "female", fit: 2 });
    // Tone sandhi changes the tone in context; the entry still belongs to this reading.
    expect(chineseSense("[bu4] no; not", "bú").fit).toBe(1);
    expect(chineseSense("[hang2] row", "xíng").fit).toBe(0);
    expect(chineseSense("my reviewed sense", "yín háng")).toEqual({ reading: "", text: "my reviewed sense", fit: 2 });
  });
});

describe("offline dictionary lookup", () => {
  it("loads both HTTP-decoded and raw gzip dictionary responses", async () => {
    const { readChineseDictionaryResponse } = await import("./chinese-dictionary");
    const source = "銀行 银行 [yin2 hang2] /bank/\r\n";
    const decoded = await readChineseDictionaryResponse(new Response(source, {
      headers: { "Content-Encoding": "gzip" },
    }));
    const compressed = new Blob([source]).stream().pipeThrough(new CompressionStream("gzip"));
    const raw = await readChineseDictionaryResponse(new Response(compressed));
    expect(raw.get("银行")).toEqual(["[yin2 hang2] bank"]);
    expect(decoded.get("银行")).toEqual(raw.get("银行"));
  });
  it("reads CRLF entries from the bundled dictionary format", async () => {
    const { parseCedict } = await import("./chinese-dictionary");
    const dictionary = parseCedict("# fixture\r\n銀行 银行 [yin2 hang2] /bank/financial institution/\r\n");
    expect(dictionary.get("银行")).toEqual(["[yin2 hang2] bank; financial institution"]);
    expect(dictionary.get("銀行")).toEqual(dictionary.get("银行"));
  });
  it("offers alternate senses for both scripts and keeps explicit annotations authoritative", async () => {
    const { parseCedict } = await import("./chinese-dictionary");
    const dictionary = parseCedict("# fixture\n銀行 银行 [yin2 hang2] /bank/financial institution/\n行 行 [xing2] /to walk/\n行 行 [hang2] /row/profession/");
    expect(chineseSegments("銀行", dictionary)[0].meaning).toContain("bank; financial institution");
    expect(chineseSegments("银行", dictionary)[0].source).toBe("dictionary");
    expect(dictionary.get("行")).toEqual(["[xing2] to walk", "[hang2] row; profession"]);
    expect(chineseSegments("{{银行|yín háng|my reviewed sense}}", dictionary)[0].meaning).toBe("my reviewed sense");
    expect(chineseSegments("龘", dictionary)[0].meaning).toBeUndefined();
  });
});
