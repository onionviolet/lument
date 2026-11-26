import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import QuizGraph, { compileGraphFunction, graphPath, sampleGraph, validGraphViewport, type GraphViewport } from "./QuizGraph";

const view: GraphViewport = { xMin: -1, xMax: 1, yMin: -10, yMax: 10 };

describe("bounded offline function plotting", () => {
  it("plots finite linear values and keeps a numerical result for each segment endpoint", () => {
    const result = sampleGraph((x) => 2 * x + 1, view);
    expect(result.segments).toHaveLength(128);
    expect(result.segments[0].a).toEqual({ x: -1, y: -1 });
    expect(result.segments.at(-1)!.b).toEqual({ x: 1, y: 3 });
    expect(result.evaluations).toBeLessThanOrEqual(4097);
  });

  it("leaves gaps at 1/x and at undefined midpoints even when both endpoints exist", () => {
    for (const pole of [0, 0.125, 0.137]) {
      const result = sampleGraph((x) => 1 / (x - pole), view, 8);
      expect(result.segments.length).toBeGreaterThan(0);
      expect(result.segments.some(({ a, b }) => a.x < pole && b.x > pole)).toBe(false);
      expect((graphPath(result.segments, (x) => x, (y) => y).match(/M/g) || []).length).toBeGreaterThanOrEqual(2);
      expect(result.evaluations).toBeLessThanOrEqual(4097);
    }
  });

  it("never connects across a domain gap and safely omits nonfinite or overflowing values", () => {
    const root = sampleGraph((x) => Math.sqrt(x), view);
    expect(root.segments.length).toBeGreaterThan(0);
    expect(root.segments.every(({ a, b }) => a.x >= 0 && b.x >= 0)).toBe(true);
    expect(sampleGraph(() => Infinity, view).segments).toEqual([]);
    const overflow = compileGraphFunction("exp(1000*x)").evaluate!;
    expect(() => sampleGraph((x) => overflow(x), view)).not.toThrow();
  });

  it("rejects invalid, empty and executable input without invoking arbitrary code", () => {
    expect(compileGraphFunction("")).toMatchObject({ empty: true, evaluate: undefined, error: undefined });
    expect(compileGraphFunction("sin(").error).toBeTruthy();
    expect(compileGraphFunction("globalThis.fetch('https://example.com')").error).toBeTruthy();
    expect(compileGraphFunction("x".repeat(257)).error).toBeTruthy();
  });

  it("rejects inverted, empty, excessive and nonfinite viewports and caps sampling work", () => {
    for (const invalid of [{ ...view, xMax: -2 }, { ...view, yMin: 10 }, { ...view, xMax: 1e7 }, { ...view, yMax: NaN }]) {
      expect(validGraphViewport(invalid)).toBe(false);
      expect(sampleGraph((x) => x, invalid)).toMatchObject({ segments: [], evaluations: 0 });
    }
    const result = sampleGraph((x) => Math.sin(100000 * x), view, 100000);
    expect(result.evaluations).toBeLessThanOrEqual(4097);
  });

  it("starts blank with named function and viewport fields and no stale plot or numerical rows", () => {
    const html = renderToStaticMarkup(<QuizGraph angle="deg" />);
    for (const label of ["Scratch graph", "Function 1", "Function 2", "x minimum", "y maximum"]) expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain("Trigonometry uses degrees");
    expect(html).toContain("Reset viewport");
    expect(html).toContain('placeholder="Example: x^2"');
    expect(html).toContain("Enter a valid function of x");
    expect(html).not.toContain('aria-label="Function graph"');
    expect(html).not.toContain("<tbody>");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("Infinity");
  });
  it("keeps adjacent plotted intervals connected so dashed curves do not restart at every sample", () => {
    const linear = sampleGraph((x) => x, view);
    const path = graphPath(linear.segments, (x) => x, (y) => y);
    expect(path.match(/M/g)).toHaveLength(1);
    expect(path.match(/L/g)).toHaveLength(128);
  });
});
