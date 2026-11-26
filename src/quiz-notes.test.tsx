import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HIGHLIGHT_MAX, MARK_OFFSETS_MAX, MARK_STEM_MAX, type ItemMarkOffsets } from "./assessment";
import { markPassage, passageEntries, passageSelection, QuizMarkControls, SavedMarks, selectedPassageIn, unmarkPassage, validPassagePosition } from "./QuizNotes";

afterEach(() => vi.unstubAllGlobals());
const stem = "pulse then pulse";

describe("independent passage styles and exact positions", () => {
  it("keeps ordinary unique passages compact and bounds the selected quote", () => {
    const selection = passageSelection(stem, 0, 10)!;
    expect(selection).toEqual({ text: "pulse then", start: 0, stemLength: 16 });
    expect(markPassage("underlines", [], undefined, selection, stem)).toEqual({ underlines: ["pulse then"] });
    expect(passageSelection("a".repeat(600), 0, 600)?.text.length).toBe(HIGHLIGHT_MAX);
    expect(passageSelection(stem, -1, 3)).toBeUndefined();
    expect(passageSelection(stem, 3, 3)).toBeUndefined();
  });

  it("captures the selected repeated occurrence, including UTF-16 offsets", () => {
    const selection = passageSelection(stem, 11, 16)!;
    expect(markPassage("underlines", [], undefined, selection, stem)).toEqual({ underlines: ["pulse"],
      markOffsets: { stemLength: 16, underlines: [{ text: "pulse", start: 11 }] } });
    const unicode = "🩺 pulse pulse";
    expect(passageSelection(unicode, 9, 14)).toEqual({ text: "pulse", start: 9, stemLength: 14 });
  });

  it("preserves a legacy first occurrence while adding the second, without duplicates", () => {
    const second = passageSelection(stem, 11, 16)!;
    const patch = markPassage("highlights", ["pulse"], undefined, second, stem);
    expect(patch.markOffsets?.highlights).toEqual([{ text: "pulse", start: 0 }, { text: "pulse", start: 11 }]);
    const repeated = markPassage("highlights", patch.highlights!, patch.markOffsets, second, stem);
    expect(repeated).toEqual(patch);
  });

  it("removes one occurrence of one style and preserves the overlapping style", () => {
    const offsets: ItemMarkOffsets = { stemLength: 16, highlights: [{ text: "pulse", start: 11 }],
      underlines: [{ text: "pulse", start: 0 }, { text: "pulse", start: 11 }] };
    const before = structuredClone(offsets);
    const patch = unmarkPassage("underlines", ["pulse"], offsets, { text: "pulse", start: 0 });
    expect(patch.underlines).toEqual(["pulse"]);
    expect(patch.markOffsets?.underlines).toEqual([{ text: "pulse", start: 11 }]);
    expect(patch.markOffsets?.highlights).toEqual(offsets.highlights);
    expect(unmarkPassage("underlines", ["pulse"], patch.markOffsets, { text: "pulse", start: 11 }).underlines).toEqual([]);
    expect(offsets).toEqual(before);
  });

  it("keeps positioned entries explicit, even when their old position is invalid", () => {
    const offsets: ItemMarkOffsets = { stemLength: 16, underlines: [{ text: "pulse", start: 11 }] };
    expect(passageEntries(["pulse"], offsets.underlines)).toEqual([{ text: "pulse", start: 11 }]);
    expect(validPassagePosition(stem, offsets.underlines![0], offsets)).toBe(true);
    expect(validPassagePosition("pulse then other", offsets.underlines![0], offsets)).toBe(false);
    expect(validPassagePosition(stem, { text: "pulse", start: 1 }, offsets)).toBe(false);
    expect(validPassagePosition(stem, { text: "pulse", start: -1 }, offsets)).toBe(false);
    expect(passageEntries(["pulse"])).toEqual([{ text: "pulse" }]);
    expect(() => markPassage("underlines", ["pulse"], { ...offsets, stemLength: 17 }, passageSelection(stem, 0, 5)!, stem)).toThrow("no longer match");
  });

  it("enforces positioned mark budgets before changing saved data", () => {
    const many = Array.from({ length: MARK_OFFSETS_MAX + 1 }, () => "x").join(" ");
    const offsets = { stemLength: many.length, underlines: Array.from({ length: MARK_OFFSETS_MAX }, (_, i) => ({ text: "x", start: i * 2 })) };
    expect(() => markPassage("underlines", ["x"], offsets, passageSelection(many, many.length - 1, many.length)!, many)).toThrow("200");
    const huge = "pulse " + "x".repeat(MARK_STEM_MAX) + " pulse";
    expect(() => markPassage("highlights", [], undefined, passageSelection(huge, 0, 5)!, huge)).toThrow("too long");
  });

  it("always renders styled fallback passages and independently named removal controls", () => {
    const html = renderToStaticMarkup(<SavedMarks highlights={["pulse"]} underlines={["pulse"]}
      offsets={{ stemLength: 16, underlines: [{ text: "pulse", start: 0 }, { text: "pulse", start: 11 }] }} save={() => {}} />);
    expect(html).toContain("<mark>pulse</mark>");
    expect(html).toContain('<u class="quiz-underline">pulse</u>');
    expect(html).toContain('aria-label="Remove highlight: pulse"');
    expect(html).toContain('aria-label="Remove underline: pulse (position 1)"');
    expect(html).toContain('aria-label="Remove underline: pulse (position 12)"');
  });

  it("offers visible keyboard selection and both marking actions without CSS Highlights", () => {
    const html = renderToStaticMarkup(<QuizMarkControls owner="run:q" container={{ current: null }}
      highlights={[]} underlines={[]} save={() => {}} error={() => {}} />);
    expect(html).toContain("Select passage with keyboard");
    expect(html).toContain("Question text for marking");
    expect(html).toContain("readOnly");
    expect(html).toContain("Highlight selected text");
    expect(html).toContain("Underline selected text");
  });

  it("maps a clicked later occurrence across text nodes instead of searching the first match", () => {
    const nodes = [{ data: " pulse  then " }, { data: "pulse " }];
    const container = { contains: (node: unknown) => node === container };
    const starts = [0, nodes[0].data.length];
    const selectionStart = nodes[0].data.length, selectionEnd = selectionStart + 5;
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("document", { createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] || null }; } });
    vi.stubGlobal("window", { getSelection: () => ({ isCollapsed: false, rangeCount: 1,
      getRangeAt: () => ({ commonAncestorContainer: container, comparePoint: (node: typeof nodes[number], offset: number) => {
        const at = starts[nodes.indexOf(node)] + offset;
        return at < selectionStart ? -1 : at > selectionEnd ? 1 : 0;
      } }) }) });
    expect(selectedPassageIn(container as unknown as HTMLElement)).toEqual({ text: "pulse", start: 11, stemLength: 16 });
  });

  it("refuses a selection extending outside the actual stem", () => {
    vi.stubGlobal("window", { getSelection: () => ({ isCollapsed: false, rangeCount: 1,
      getRangeAt: () => ({ commonAncestorContainer: {} }) }) });
    expect(selectedPassageIn({ contains: () => false } as unknown as HTMLElement)).toBeUndefined();
  });
});
