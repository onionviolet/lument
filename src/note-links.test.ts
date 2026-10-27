import { describe, expect, it } from "vitest";
import type { Note } from "./model";
import {
  backlinks,
  HISTORY_LIMIT,
  protectCurrency,
  resolveWikilinks,
  tagsOf,
  withHistory,
} from "./note-links";

const note = (id: string, title: string, body = "", updated = 0): Note => ({
  id,
  title,
  body,
  created: 0,
  updated,
  authorship: "learner",
  reviewed: true,
});

describe("protectCurrency", () => {
  it("escapes prices but keeps math", () => {
    expect(protectCurrency("I paid $5 and then $10")).toBe(
      "I paid \\$5 and then \\$10",
    );
    expect(protectCurrency("solve $2x+1=3$ now")).toBe("solve $2x+1=3$ now");
    expect(protectCurrency("$ x $ and $5$")).toBe("$ x $ and $5$");
    expect(protectCurrency("a $5 fee and $y$")).toBe("a \\$5 fee and $y$");
  });
  it("leaves display math, code and escaped dollars alone", () => {
    expect(protectCurrency("$$x^2 + 5$$")).toBe("$$x^2 + 5$$");
    expect(protectCurrency("`cost $5` and ```\n$5\n```")).toBe(
      "`cost $5` and ```\n$5\n```",
    );
    expect(protectCurrency("\\$5 stays")).toBe("\\$5 stays");
  });
});

describe("wikilinks and tags", () => {
  const a = note("a", "Cardiac output");
  const b = note("b", "Shock", "See [[cardiac  OUTPUT]] and [[Nope]] #ems/shock");
  it("resolves case-insensitively and marks missing notes", () => {
    expect(resolveWikilinks(b.body, [a, b])).toBe(
      "See [cardiac  OUTPUT](#note=a) and Nope *(no note by that title)* #ems/shock",
    );
    expect(resolveWikilinks("[[Cardiac output|CO]]", [a])).toBe("[CO](#note=a)");
    expect(resolveWikilinks("`[[Cardiac output]]`", [a])).toBe(
      "`[[Cardiac output]]`",
    );
  });
  it("lists parent tags and ignores anchors and code", () => {
    expect(tagsOf("#ems/shock and (#math) and a#b and [x](#note=1) `#no`")).toEqual(
      ["ems", "ems/shock", "math"],
    );
  });
  it("finds backlinks", () => {
    expect(backlinks(a, [a, b]).map((n) => n.id)).toEqual(["b"]);
    expect(backlinks(b, [a, b])).toEqual([]);
  });
});

describe("withHistory", () => {
  it("snapshots the previous text at most once a minute", () => {
    const v1 = note("n", "T", "one", 1_000_000);
    const v2 = withHistory(v1, { ...v1, body: "two", updated: 1_000_500 });
    expect(v2.history).toEqual([{ at: 1_000_000, title: "T", body: "one" }]);
    const later = { ...v2, updated: 1_100_000 };
    const v3 = withHistory(later, { ...later, body: "three", updated: 1_100_100 });
    expect(v3.history?.map((h) => h.body)).toEqual(["one", "two"]);
    const v4 = withHistory(v3, { ...v3, body: "four", updated: 1_100_200 });
    expect(v4.history).toHaveLength(2);
  });
  it("caps the history and ignores unchanged bodies", () => {
    let n = note("n", "T", "0", 0);
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) {
      const t = i * 120_000;
      n = withHistory({ ...n, updated: t - 1 }, { ...n, body: String(i), updated: t });
    }
    expect(n.history).toHaveLength(HISTORY_LIMIT);
    const same = withHistory(n, { ...n, title: "Renamed" });
    expect(same.history).toBe(n.history);
  });
});
