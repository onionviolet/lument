import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PreviewNote, previewNote } from "./preview-note";
import { ReadingTextPreview } from "./ReadingReview";

describe("previewNote", () => {
  it("says nothing when the whole text is shown", () => {
    expect(previewNote(5000, 5000)).toBe("");
    expect(previewNote(12, 5000)).toBe("");
    expect(previewNote(0, 0)).toBe("");
  });
  it("names the cut with thousands separators", () => {
    expect(previewNote(23410, 5000)).toBe("Showing the first 5,000 of 23,410 characters. The whole file is kept.");
    expect(previewNote(5001, 5000)).toBe("Showing the first 5,000 of 5,001 characters. The whole file is kept.");
    expect(previewNote(1401, 1400)).toBe("Showing the first 1,400 of 1,401 characters. The whole file is kept.");
    expect(previewNote(1234567, 1400)).toContain("of 1,234,567 characters");
  });
  it("ignores impossible counts", () => {
    expect(previewNote(Number.NaN, 10)).toBe("");
    expect(previewNote(10, -1)).toBe("");
  });
});

describe("PreviewNote", () => {
  it("renders a quiet paragraph only when cut", () => {
    expect(renderToStaticMarkup(<PreviewNote total={10} shown={10} />)).toBe("");
    const html = renderToStaticMarkup(<PreviewNote total={23410} shown={5000} />);
    expect(html).toContain('class="muted small preview-note"');
    expect(html).toContain("Showing the first 5,000 of 23,410 characters. The whole file is kept.");
  });
});

describe("ReadingTextPreview", () => {
  it("cuts at 1,400 and says so", () => {
    const html = renderToStaticMarkup(<ReadingTextPreview text={"a".repeat(3000)} />);
    expect(html).toContain("a".repeat(1400));
    expect(html).not.toContain("a".repeat(1401));
    expect(html).toContain("Showing the first 1,400 of 3,000 characters.");
  });
  it("adds no note to a short text", () => {
    const html = renderToStaticMarkup(<ReadingTextPreview text="short" />);
    expect(html).toContain("short");
    expect(html).not.toContain("Showing the first");
  });
});
