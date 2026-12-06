import { describe, expect, it } from "vitest";
import { importPreviewNote } from "./imports";
import { modalFocusable, modalTabTarget } from "./ui-core";

describe("modalTabTarget", () => {
  const els = ["a", "b", "c"];
  it("wraps from the last control to the first and back", () => {
    expect(modalTabTarget(els, "c", false)).toBe("a");
    expect(modalTabTarget(els, "a", true)).toBe("c");
  });
  it("lets the browser move inside the dialog", () => {
    expect(modalTabTarget(els, "a", false)).toBeNull();
    expect(modalTabTarget(els, "b", true)).toBeNull();
  });
  it("pulls focus in when it sits on the dialog itself or outside", () => {
    expect(modalTabTarget(els, "dialog", false)).toBe("a");
    expect(modalTabTarget(els, "dialog", true)).toBe("c");
    expect(modalTabTarget(els, null, false)).toBe("a");
  });
  it("has nowhere to go with no controls", () => {
    expect(modalTabTarget([], "dialog", false)).toBeNull();
  });
  it("counts buttons, links, summaries and positive tabindex, not tabindex -1", () => {
    for (const part of ["button", "summary", "[href]", '[tabindex]:not([tabindex="-1"])']) {
      expect(modalFocusable).toContain(part);
    }
  });
});

describe("importPreviewNote", () => {
  it("is silent up to the cap and names the cap above it", () => {
    expect(importPreviewNote(50)).toBe("");
    expect(importPreviewNote(51)).toBe("Showing 50 of 51 cards. All 51 will be added.");
    expect(importPreviewNote(1200)).toContain("Showing 50 of 1200 cards");
  });
});
