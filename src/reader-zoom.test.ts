import { afterEach, describe, expect, it, vi } from "vitest";
import { nextZoom, zoomKey } from "./reader-zoom";
import { readPdfZoom, writePdfZoom } from "./pdf-resume";

const key = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) =>
  ({ key, metaKey: false, ctrlKey: false, altKey: false, ...mods });

describe("reader zoom", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps Command or Control with plus, minus and zero, and leaves plain keys alone", () => {
    expect(zoomKey(key("=", { metaKey: true }))).toBe(1);
    expect(zoomKey(key("+", { ctrlKey: true }))).toBe(1);
    expect(zoomKey(key("-", { metaKey: true }))).toBe(-1);
    expect(zoomKey(key("0", { metaKey: true }))).toBe(0);
    expect(zoomKey(key("="))).toBeUndefined();
    expect(zoomKey(key("=", { metaKey: true, altKey: true }))).toBeUndefined();
    expect(zoomKey(key("k", { metaKey: true }))).toBeUndefined();
  });

  it("steps through levels, stops at the ends and resets", () => {
    const levels = [1, 1.25, 1.5, 2];
    expect(nextZoom(levels, 1, 1, 1)).toBe(1.25);
    expect(nextZoom(levels, 1.3, 1, 1)).toBe(1.5);
    expect(nextZoom(levels, 1.3, -1, 1)).toBe(1.25);
    expect(nextZoom(levels, 2, 1, 1)).toBe(2);
    expect(nextZoom(levels, 1, -1, 1)).toBe(1);
    expect(nextZoom(levels, 2, 0, 1)).toBe(1);
  });

  it("remembers PDF zoom per saved file and ignores values out of range", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    expect(readPdfZoom("ref:a", 0.5, 3)).toBeUndefined();
    writePdfZoom("ref:a", "1.25");
    writePdfZoom("ref:b", "page-fit");
    writePdfZoom("ref:c", "9");
    expect(readPdfZoom("ref:a", 0.5, 3)).toBe("1.25");
    expect(readPdfZoom("ref:b", 0.5, 3)).toBe("page-fit");
    expect(readPdfZoom("ref:c", 0.5, 3)).toBeUndefined();
  });
});
